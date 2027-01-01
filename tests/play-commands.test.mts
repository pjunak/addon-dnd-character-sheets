import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { blank, type CharacterRequest } from "#web/character-client";
import { applyPlayCommand, playEdits, sameCharacter } from "#web/character-commands";
import {
  assignContainer,
  pinQuickUse,
  removeContainer,
  removeInventoryItem,
  setCoinWeight,
  setItemQuantity,
} from "#web/character-inventory";
import type {
  Guidance,
  Item,
  Inputs,
  Plan,
  PlayCommand,
  Response,
  Result,
  Sheet,
  SpellOptions,
  State,
} from "#web/character-model";
import { CharacterSession } from "#web/character-session";
import { partial, required } from "./support/helpers.mts";

function edited(change: (input: Inputs) => void, from = blank()): Inputs {
  const inputs = structuredClone(from);
  change(inputs);
  return inputs;
}

/** A character with something of everything play commands change. */
const played = edited((input) => {
  input.play.conditions = [{ id: "fatigue", level: 2 }];
  input.play.currency = { gp: 10 };
  input.play.resourceUses = { "second-wind": 1 };
  input.play.inventory = [
    {
      id: "arrows",
      name: "Arrows",
      quantity: 20,
      location: "carried",
      attuned: false,
      acquisition: "",
      notes: "",
    },
  ];
});

/** The commands for an edit, which made on the saved inputs must give the edited ones. */
function commandsFor(base: Inputs, local: Inputs): PlayCommand[] {
  const { commands, held, build, complete } = playEdits(base, local);
  assert.deepEqual({ held, build, complete }, { held: [], build: false, complete: true });
  const made = structuredClone(base);
  for (const command of commands) applyPlayCommand(made, command);
  assert.ok(sameCharacter(made, local));
  return commands;
}

void test("an edit of authored play state becomes the commands that make it", () => {
  const local = edited((input) => {
    input.play.conditions = [
      { id: "fatigue", level: 3 },
      { id: "poisoned", level: 1 },
    ];
    input.play.inspiration = true;
    input.play.resourceUses["second-wind"] = 0;
    input.play.resourceUses["action-surge"] = 1;
    input.play.currency.gp = 4;
    input.play.currency.sp = 7;
    required(input.play.inventory[0]).quantity = 17;
    input.play.asOf = "2026-12-02T10:00:00Z";
  }, played);
  assert.deepEqual(commandsFor(played, local), [
    { operation: "change-item-quantity", itemId: "arrows", amount: -3 },
    { operation: "set-condition", key: "fatigue", level: 3 },
    { operation: "set-condition", key: "poisoned", level: 1 },
    { operation: "set-inspiration", enabled: true },
    { operation: "spend-resource", key: "second-wind", amount: -1 },
    { operation: "spend-resource", key: "action-surge", amount: 1 },
    { operation: "change-coins", coin: "gp", amount: -6 },
    { operation: "change-coins", coin: "sp", amount: 7 },
  ]);
  const ended = edited((input) => {
    input.play.conditions = [];
    input.play.inspiration = false;
  }, local);
  assert.deepEqual(commandsFor(local, ended), [
    { operation: "set-condition", key: "fatigue", level: 0 },
    { operation: "set-condition", key: "poisoned", level: 0 },
    { operation: "set-inspiration", enabled: false },
  ]);
  // Absent and empty mean the same.
  assert.deepEqual(
    commandsFor(
      blank(),
      edited((input) => {
        input.play.conditions = [];
        input.play.inspiration = false;
        input.play.currency.gp = 0;
        input.play.quickUse = [];
      }),
    ),
    [],
  );
});

void test("the inventory, its containers and pins change by commands", () => {
  const arrows = required(played.play.inventory[0]);
  const rope: Item = { ...arrows, id: "rope", name: "Rope", quantity: 1, containerId: "pack" };
  const packing = edited((input) => {
    input.play.containers = [{ id: "pack", name: "Backpack" }];
    input.play.inventory.push(rope);
    assignContainer(input, "arrows", "pack");
    required(input.play.inventory[0]).notes = "Fletched in Greywatch.";
    pinQuickUse(input, "rope", true);
    setCoinWeight(input, false);
  }, played);
  // A container comes before what goes into it, an item before its pin.
  assert.deepEqual(commandsFor(played, packing), [
    { operation: "put-container", container: { id: "pack", name: "Backpack" } },
    { operation: "add-item", item: rope },
    {
      operation: "edit-item",
      item: { ...arrows, containerId: "pack", notes: "Fletched in Greywatch." },
    },
    { operation: "set-quick-use", itemIds: ["rope"] },
    { operation: "set-coin-weight", enabled: false },
  ]);

  // The page's own helpers remove an item with its pin and a container with its contents left loose.
  const unpacking = edited((input) => {
    removeInventoryItem(input, "rope");
    removeContainer(input, "pack");
    setCoinWeight(input, true);
  }, packing);
  assert.deepEqual(commandsFor(packing, unpacking), [
    { operation: "remove-item", itemId: "rope" },
    { operation: "remove-container", key: "pack" },
    { operation: "set-coin-weight", enabled: true },
  ]);

  // An emptied entry leaves its place in one command.
  const worn = edited((input) => {
    Object.assign(required(input.play.inventory[0]), {
      location: "equipped",
      attuned: true,
      bodyPlacement: "back",
    });
  }, played);
  const spent = edited((input) => setItemQuantity(required(input.play.inventory[0]), 0), worn);
  assert.deepEqual(commandsFor(worn, spent), [
    { operation: "change-item-quantity", itemId: "arrows", amount: -20 },
  ]);
  // A renamed container is put again.
  const renamed = edited((input) => {
    required(input.play.containers?.[0]).name = "Old pack";
  }, packing);
  assert.deepEqual(commandsFor(packing, renamed), [
    { operation: "put-container", container: { id: "pack", name: "Old pack" } },
  ]);
});

void test("hit points and prepared spells are the rules' commands", () => {
  const start = edited((input) => {
    input.play.hp = 20;
    input.play.preparedSpells = { wizard: ["shield", "sleep"] };
  }, played);
  const local = edited((input) => {
    input.play.hp = 12;
    input.play.temporaryHp = 5;
    input.play.preparedSpells = { wizard: ["shield", "identify"] };
  }, start);
  assert.deepEqual(commandsFor(start, local), [
    { operation: "set-hp", amount: 12 },
    { operation: "set-temporary-hp", amount: 5 },
    {
      operation: "select-spell",
      classId: "wizard",
      ref: "sleep",
      selection: "preparedSpells",
      selected: false,
    },
    {
      operation: "select-spell",
      classId: "wizard",
      ref: "identify",
      selection: "preparedSpells",
      selected: true,
    },
  ]);
  // The order spells were prepared in is nothing an editor authors.
  const again = edited((input) => {
    input.play.preparedSpells = { wizard: ["sleep", "shield"] };
  }, start);
  assert.deepEqual(commandsFor(start, again), []);
});

void test("a value being typed is held back with its reason while the rest is saved", () => {
  const cases: [string, (input: Inputs) => void][] = [
    ["conditions", (input) => (required(input.play.conditions?.[0]).level = 0)],
    ["currency", (input) => (input.play.currency.gp = 2.5)],
    ["resources", (input) => (input.play.resourceUses["second-wind"] = -1)],
    ["inventory", (input) => (required(input.play.inventory[0]).quantity = 1.5)],
    ["hp", (input) => (input.play.hp = -1)],
    ["temporaryHp", (input) => (input.play.temporaryHp = 0.5)],
  ];
  for (const [target, change] of cases) {
    const local = edited((input) => {
      input.play.inspiration = true;
      change(input);
    }, played);
    const { commands, held, complete } = playEdits(played, local);
    assert.deepEqual(commands, [{ operation: "set-inspiration", enabled: true }], target);
    assert.deepEqual(
      held.map((value) => value.target),
      [target],
    );
    assert.ok(complete, target);
  }
});

void test("build edits are told apart, and what no command makes is never passed over", () => {
  const both = playEdits(
    played,
    edited((input) => {
      input.play.currency.gp = 11;
      input.build.baseScores["STR"] = 15;
    }, played),
  );
  assert.equal(both.build, true);
  assert.deepEqual(both.commands, [{ operation: "change-coins", coin: "gp", amount: 1 }]);
  // Removing an item takes its spell choices along; that is not a build edit.
  const ringed = edited((input) => {
    input.build.spells.grantChoices = { "item:arrows:spell": ["light"] };
  }, played);
  assert.deepEqual(
    commandsFor(
      ringed,
      edited((input) => removeInventoryItem(input, "arrows"), ringed),
    ),
    [{ operation: "remove-item", itemId: "arrows" }],
  );
  const others: ((input: Inputs) => void)[] = [
    (input) =>
      input.play.inventory.push({
        ...required(input.play.inventory[0]),
        id: "ring",
        grantId: "grant-ring",
      }),
    (input) => (required(input.play.inventory[0]).grantId = "grant-arrows"),
    (input) => (input.play.hands = { main: "arrows", off: "", grip: "one" }),
    (input) => (input.play.activeFeatures["rage"] = true),
    (input) => (input.play.currency["doubloon"] = 1),
  ];
  for (const [index, change] of others.entries())
    assert.equal(playEdits(played, edited(change, played)).complete, false, "case " + index);
});

// --- the session

const rules = { engineId: "engine", engineVersion: "6.0.0", engineGeneration: "one", identity: {} };
function saved(inputs: Inputs, operationId = "earlier-operation"): State {
  return {
    schemaVersion: "6.3.0",
    inputs: structuredClone(inputs),
    projection: { sheet: partial<Sheet>({}), explanations: {}, evidence: [], issues: [] },
    rules,
    operationId,
  };
}
function evaluation(inputs: Inputs): Result {
  return {
    contractVersion: "rules-character-response.v3",
    inputs: structuredClone(inputs),
    sheet: partial<Sheet>({}),
    guidance: partial<Guidance>({}),
    plan: partial<Plan>({}),
    spellOptions: partial<SpellOptions>({}),
    explanations: {},
    evidence: [],
    issues: [],
    ready: true,
  };
}
function answer(inputs: Inputs, revision: number, fields: Partial<Response> = {}): Response {
  return {
    contractVersion: "character-response.v3",
    status: "ready",
    message: "",
    key: "hero",
    revision,
    actorId: "player-one",
    role: "player",
    rulesChanged: false,
    state: saved(inputs),
    evaluation: evaluation(inputs),
    ...fields,
  };
}

interface Call {
  readonly method: string;
  readonly request: CharacterRequest;
  answer(response: Response): Promise<void>;
  fail(error: unknown): Promise<void>;
}
async function settle(): Promise<void> {
  for (let round = 0; round < 10; round++)
    await new Promise<void>((resolve) => setImmediate(resolve));
}

const mockedTimers = new WeakSet<TestContext>();

/** A receipt: the saved character without the rules' results. */
function receipt(inputs: Inputs, revision: number, operationId: string): Response {
  const { evaluation: _rules, ...rest } = answer(inputs, revision);
  return { ...rest, state: saved(inputs, operationId) };
}

/** A session on a saved character, whose worker answers only when the test says so. */
async function sheet(t: TestContext, loaded: Response = answer(played, 3)) {
  if (!mockedTimers.has(t)) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    mockedTimers.add(t);
  }
  const calls: Call[] = [],
    events: string[] = [];
  let typing = false;
  const session = new CharacterSession({
    call: (method, request) =>
      new Promise<Response>((resolve, reject) => {
        calls.push({
          method,
          request: structuredClone(request),
          answer: async (response) => {
            resolve(response);
            await settle();
          },
          fail: async (error) => {
            reject(error);
            await settle();
          },
        });
      }),
    signal: new AbortController().signal,
    view: {
      canEdit: () => true,
      typing: () => typing,
      render: () => events.push("render"),
      status: () => events.push("status"),
      publish: () => undefined,
      busy: () => () => undefined,
      focusStatus: () => undefined,
    },
  });
  const next = async (method: string): Promise<Call> => {
    await settle();
    const call = required(calls.at(-1), "Expected a request for " + method);
    assert.equal(call.method, method);
    return call;
  };
  const edit = (change: (input: Inputs) => void): void => {
    change(session.state.input);
    session.changed();
    t.mock.timers.tick(250);
  };
  session.connect(undefined);
  session.begin("hero");
  const reading = session.guard(async () => {
    await session.read();
  });
  await (await next("load")).answer(loaded);
  await reading;
  const saves = (): Call[] => calls.filter((call) => call.method === "save");
  return { session, events, next, edit, saves, type: (now: boolean) => (typing = now) };
}

void test("a command names no revision, and the page's own coins add to what others earned", async (t) => {
  const { session, next, edit, saves } = await sheet(t);
  edit((input) => {
    input.play.currency.gp = 15;
    input.play.inspiration = true;
  });
  const first = await next("save");
  // A command names no revision and carries no document.
  assert.deepEqual(first.request, {
    key: "hero",
    operation: "play",
    operationId: first.request.operationId,
    change: { operation: "set-inspiration", enabled: true },
  });
  // Meanwhile someone else earned the character gold and silver.
  const elsewhere = edited((input) => {
    input.play.inspiration = true;
    input.play.currency.gp = 60;
    input.play.currency.sp = 9;
  }, played);
  await first.answer(answer(elsewhere, 7));
  // The page takes what the others saved and its own 5 gold follow.
  assert.equal(session.state.input.play.currency.gp, 65);
  const own = await next("save");
  assert.deepEqual(own.request.change, { operation: "change-coins", coin: "gp", amount: 5 });
  assert.equal(saves().length, 2);
});

void test("a command's answer brings other sessions' changes and the page's unsent edits follow", async (t) => {
  const { session, next, edit, saves } = await sheet(t);
  edit((input) => {
    input.play.inspiration = true;
    input.play.currency.gp = 15;
  });
  const first = await next("save");
  assert.deepEqual(first.request.change, { operation: "set-inspiration", enabled: true });
  const elsewhere = edited((input) => {
    input.play.inspiration = true;
    input.play.currency.sp = 9;
  }, played);
  await first.answer(answer(elsewhere, 7));
  assert.deepEqual(session.state.input.play.currency, { gp: 15, sp: 9 });
  const second = await next("save");
  assert.notEqual(second.request.operationId, first.request.operationId);
  assert.deepEqual(second.request.change, { operation: "change-coins", coin: "gp", amount: 5 });
  assert.equal(second.request.expectedRevision, undefined);
  // The worker adds the amount to what is saved now, whoever changed it since.
  const stored = edited((input) => {
    input.play.currency.gp = 65;
  }, elsewhere);
  await second.answer(answer(stored, 9));
  assert.equal(session.state.dirty, false);
  assert.equal(session.state.message, "Saved");
  assert.equal(session.state.saved?.revision, 9);
  assert.deepEqual(session.state.input.play.currency, { gp: 65, sp: 9 });
  assert.equal(saves().length, 2);
});

void test("a command whose answer was lost is sent again on its revision", async (t) => {
  const { session, next, edit, saves } = await sheet(t);
  edit((input) => {
    input.play.currency.gp = 15;
  });
  const lost = await next("save");
  assert.equal(lost.request.expectedRevision, undefined);
  await lost.fail(new Error("The network connection was lost."));
  assert.equal(session.state.blocked, true);
  assert.equal(session.state.dirty, true);

  void session.retry();
  const again = await next("save");
  assert.deepEqual(again.request, { ...lost.request, expectedRevision: 3 });
  // The first one was saved: the worker answers with its receipt.
  const stored = edited((input) => {
    input.play.currency.gp = 15;
  }, played);
  await again.answer(receipt(stored, 4, required(lost.request.operationId)));
  assert.equal(session.state.dirty, false);
  assert.equal(session.state.message, "Saved");
  assert.equal(saves().length, 2);
});

void test("a command the rules refuse keeps the edit and says why", async (t) => {
  const { session, next, edit, saves } = await sheet(t);
  edit((input) => {
    input.play.resourceUses["second-wind"] = 4;
  });
  const refused = await next("save");
  assert.deepEqual(refused.request.change, {
    operation: "spend-resource",
    key: "second-wind",
    amount: 3,
  });
  await refused.answer(
    answer(played, 3, {
      status: "invalid",
      message: "Resolve the spent resource against its current capacity: second-wind",
    }),
  );
  assert.equal(session.state.blocked, true);
  assert.equal(session.state.dirty, true);
  assert.equal(
    session.state.message,
    "Resolve the spent resource against its current capacity: second-wind",
  );
  assert.equal(session.state.input.play.resourceUses["second-wind"], 4);
  // Corrected, the edit is saved as the command that remains.
  edit((input) => {
    input.play.resourceUses["second-wind"] = 2;
  });
  const corrected = await next("save");
  assert.deepEqual(corrected.request.change, {
    operation: "spend-resource",
    key: "second-wind",
    amount: 1,
  });
  const stored = edited((input) => {
    input.play.resourceUses["second-wind"] = 2;
  }, played);
  await corrected.answer(answer(stored, 4));
  assert.equal(session.state.message, "Saved");
  assert.equal(saves().length, 2);
});

void test("a field being typed in keeps its inputs while its commands are saved", async (t) => {
  const { session, events, next, edit, type } = await sheet(t);
  type(true);
  const page = session.state.input;
  edit((input) => {
    input.play.currency.gp = 1;
  });
  const first = await next("save");
  // The player types on while the first amount is saved.
  edit((input) => {
    input.play.currency.gp = 12;
  });
  events.length = 0;
  await first.answer(
    answer(
      edited((input) => {
        input.play.currency.gp = 1;
      }, played),
      4,
    ),
  );
  const second = await next("save");
  assert.deepEqual(second.request.change, { operation: "change-coins", coin: "gp", amount: 11 });
  await second.answer(
    answer(
      edited((input) => {
        input.play.currency.gp = 12;
      }, played),
      5,
    ),
  );
  assert.equal(session.state.input, page);
  assert.ok(!events.includes("render"));
  assert.equal(session.state.message, "Saved");
});

void test("a character without a sheet starts with a command, and changed rules hold every edit", async (t) => {
  const { state: _sheet, evaluation: _rules, ...unsaved } = answer(blank(), 7);
  const none = await sheet(t, unsaved);
  none.edit((input) => {
    input.play.currency.gp = 5;
  });
  // The removed sheet's revision says that starting it again is meant.
  const first = await none.next("save");
  assert.equal(first.request.operation, "play");
  assert.equal(first.request.expectedRevision, 7);

  const changed = await sheet(t, answer(played, 3, { rulesChanged: true }));
  changed.edit((input) => {
    input.play.currency.gp = 5;
  });
  const save = await changed.next("save");
  assert.equal(save.request.operation, "adopt-rules");
  assert.equal(save.request.adoptRules, undefined);
  assert.equal(save.request.expectedRevision, 3);
  assert.equal(save.request.inputs?.play.currency.gp, 5);
});

void test("play and build are saved apart, and a build save carries no play edits", async (t) => {
  const { session, next, edit, saves } = await sheet(t);
  edit((input) => {
    input.play.currency.gp = 11;
    input.build.species = "elf";
  });
  const coins = await next("save");
  assert.deepEqual(coins.request.change, { operation: "change-coins", coin: "gp", amount: 1 });
  assert.equal(coins.request.inputs, undefined);
  // The phone healed the character meanwhile.
  const healed = edited((input) => {
    input.play.currency.gp = 11;
    input.play.hp = 9;
  }, played);
  await coins.answer(answer(healed, 5));
  const build = await next("save");
  assert.equal(build.request.operation, "build");
  assert.equal(build.request.expectedRevision, 5);
  assert.equal(build.request.inputs?.build.species, "elf");
  await build.answer(
    answer(
      edited((input) => {
        input.build.species = "elf";
      }, healed),
      6,
    ),
  );
  assert.equal(saves().length, 2);
  assert.equal(session.state.message, "Saved");
  assert.equal(session.state.input.play.hp, 9);
});

void test("hit points only a new level allows are saved after the level", async (t) => {
  const { session, next, edit, saves } = await sheet(t);
  edit((input) => {
    input.play.hp = 30;
    input.build.levels.push({ id: "two", classId: "fighter" });
  });
  const early = await next("save");
  assert.equal(early.request.change?.operation, "set-hp");
  const reason = "Current HP cannot exceed the effective maximum (20).";
  await early.answer(answer(played, 3, { status: "invalid", message: reason }));
  const build = await next("save");
  assert.equal(build.request.operation, "build");
  assert.equal(build.request.inputs?.play.hp, played.play.hp);
  const levelled = edited((input) => {
    input.build.levels.push({ id: "two", classId: "fighter" });
  }, played);
  await build.answer(answer(levelled, 4));
  const late = await next("save");
  assert.deepEqual(late.request.change, { operation: "set-hp", amount: 30 });
  await late.answer(answer(session.state.input, 5));
  assert.equal(saves().length, 3);
  assert.equal(session.state.message, "Saved");
  assert.deepEqual(session.state.ruleNotes, []);
});

void test("a build the rules refuse stays on the page while play is saved", async (t) => {
  const { session, next, edit } = await sheet(t);
  edit((input) => {
    input.build.baseScores.STR = 99;
  });
  const message = "This change is outside the character rules.";
  await (await next("save")).answer(answer(played, 3, { status: "invalid", message }));
  assert.equal(session.state.blocked, true);
  edit((input) => {
    input.play.currency.gp = 12;
  });
  const coins = await next("save");
  assert.equal(coins.request.change?.operation, "change-coins");
  const richer = edited((input) => {
    input.play.currency.gp = 12;
  }, played);
  await coins.answer(answer(richer, 4));
  const build = await next("save");
  assert.equal(build.request.operation, "build");
  await build.answer(answer(richer, 4, { status: "invalid", message }));
  assert.equal(session.state.message, message);
  assert.equal(session.state.blocked, true);
  assert.equal(session.state.base.play.currency.gp, 12);
  assert.equal(session.state.input.build.baseScores.STR, 99);
});

void test("half a coin waits on the page with its reason", async (t) => {
  const { session, edit, saves, next } = await sheet(t);
  edit((input) => {
    input.play.currency.gp = 2.5;
  });
  await settle();
  assert.equal(saves().length, 0);
  assert.equal(session.state.blocked, true);
  assert.equal(session.state.message, "Enter a whole number of 0 or more.");
  assert.equal(required(session.state.ruleNotes[0]).target, "currency");
  edit((input) => {
    input.play.currency.gp = 2;
  });
  assert.deepEqual((await next("save")).request.change, {
    operation: "change-coins",
    coin: "gp",
    amount: -8,
  });
  assert.deepEqual(session.state.ruleNotes, []);
});

void test("an action is made on the character as it is now and sent again on its revision", async (t) => {
  const { session, next } = await sheet(t);
  const sending = session.send({
    ...session.request("play"),
    change: { operation: "rest", rest: "short" },
  });
  const lost = await next("save");
  assert.equal(lost.request.expectedRevision, undefined);
  await lost.fail(new Error("The network connection was lost."));
  assert.equal(await sending, false);
  const retrying = session.resend();
  const again = await next("save");
  assert.deepEqual(again.request, { ...lost.request, expectedRevision: 3 });
  await again.answer(answer(played, 4));
  assert.equal(await retrying, true);
});
