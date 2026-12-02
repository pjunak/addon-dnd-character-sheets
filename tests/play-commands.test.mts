import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  applyPlayCommand,
  blank,
  playCommands,
  type CharacterRequest,
} from "#web/character-client";
import type {
  Guidance,
  Inputs,
  Plan,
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
  const commands = required(playCommands(played, local));
  assert.deepEqual(commands, [
    { operation: "set-condition", key: "fatigue", level: 3 },
    { operation: "set-condition", key: "poisoned", level: 1 },
    { operation: "set-inspiration", enabled: true },
    { operation: "spend-resource", key: "second-wind", amount: -1 },
    { operation: "spend-resource", key: "action-surge", amount: 1 },
    { operation: "change-coins", coin: "gp", amount: -6 },
    { operation: "change-coins", coin: "sp", amount: 7 },
    { operation: "change-item-quantity", itemId: "arrows", amount: -3 },
  ]);
  // Made in order on the saved inputs, the commands give the edited ones.
  const made = structuredClone(played);
  for (const command of commands) applyPlayCommand(made, command);
  assert.deepEqual(playCommands(made, local), []);

  const ended = edited((input) => {
    input.play.conditions = [];
    input.play.inspiration = false;
  }, local);
  assert.deepEqual(playCommands(local, ended), [
    { operation: "set-condition", key: "fatigue", level: 0 },
    { operation: "set-condition", key: "poisoned", level: 0 },
    { operation: "set-inspiration", enabled: false },
  ]);
  // Absent and empty mean the same.
  assert.deepEqual(
    playCommands(
      blank(),
      edited((input) => {
        input.play.conditions = [];
        input.play.inspiration = false;
        input.play.currency.gp = 0;
      }),
    ),
    [],
  );
});

void test("an edit commands cannot express needs a document save", () => {
  const cases: ((input: Inputs) => void)[] = [
    (input) => (input.play.hp = 5),
    (input) => (input.build.baseScores["STR"] = 15),
    (input) => (required(input.play.inventory[0]).notes = "Fletched in Greywatch."),
    (input) => input.play.inventory.push({ ...required(input.play.inventory[0]), id: "bolts" }),
    (input) => (input.play.inventory = []),
    (input) => (input.play.quickUse = ["arrows"]),
    // A level or an amount being typed is not a value yet.
    (input) => (required(input.play.conditions?.[0]).level = 0),
    (input) => (input.play.currency.gp = 2.5),
    (input) => (input.play.currency["doubloon"] = 1),
    (input) => (input.play.resourceUses["second-wind"] = -1),
    (input) => (required(input.play.inventory[0]).quantity = -1),
  ];
  for (const [index, change] of cases.entries())
    assert.equal(playCommands(played, edited(change, played)), undefined, "case " + index);
  // Together with a command's edit it is still a document.
  assert.equal(
    playCommands(
      played,
      edited((input) => {
        input.play.currency.gp = 11;
        input.play.hp = 5;
      }, played),
    ),
    undefined,
  );
});

// --- the session

const rules = { engineId: "engine", engineVersion: "6.0.0", engineGeneration: "one", identity: {} };
function saved(inputs: Inputs, operationId = "earlier-operation"): State {
  return {
    schemaVersion: "6.2.0",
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

void test("a command names no revision, and the same value changed elsewhere stops the page", async (t) => {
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
  // The page takes what the others saved; its own gold waits. Their gold and
  // this page's are the same value, so the page asks before overwriting.
  assert.equal(session.state.blocked, true);
  assert.equal(saves().length, 1);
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

void test("without a saved sheet or under changed rules edits save the document", async (t) => {
  const { state: _sheet, evaluation: _rules, ...unsaved } = answer(blank(), 0);
  const none = await sheet(t, unsaved);
  none.edit((input) => {
    input.play.currency.gp = 5;
  });
  assert.equal((await none.next("save")).request.operation, "build");

  const changed = await sheet(t, answer(played, 3, { rulesChanged: true }));
  changed.edit((input) => {
    input.play.currency.gp = 5;
  });
  const save = await changed.next("save");
  assert.equal(save.request.operation, "build");
  assert.equal(save.request.expectedRevision, 3);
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
