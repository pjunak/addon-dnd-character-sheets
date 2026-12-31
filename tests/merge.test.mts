import assert from "node:assert/strict";
import { test } from "node:test";
import { blank } from "#web/character-client";
import { rebaseCharacter } from "#web/character-merge";
import type { Choice, Inputs, Item } from "#web/character-model";
import { required } from "./support/helpers.mts";

function edited(change: (input: Inputs) => void, from = blank()): Inputs {
  const inputs = structuredClone(from);
  change(inputs);
  return inputs;
}
const item = (id: string, fields: Partial<Item> = {}): Item => ({
  id,
  name: id,
  quantity: 1,
  location: "carried",
  attuned: false,
  acquisition: "",
  notes: "",
  ...fields,
});
/** The page's edits on what another editor saved, which must not conflict. */
function rebased(base: Inputs, local: Inputs, remote: Inputs): Inputs {
  const before = structuredClone({ base, local, remote });
  const { inputs, conflict } = rebaseCharacter(base, local, remote);
  assert.equal(conflict, false);
  assert.deepEqual({ base, local, remote }, before, "nothing given is changed");
  return inputs;
}

void test("play edits are made again on what another editor saved", () => {
  const base = edited((input) => {
    input.play.currency.gp = 10;
    input.play.hp = 20;
    input.play.conditions = [{ id: "fatigue", level: 1 }];
    input.play.containers = [{ id: "pack", name: "Pack" }];
    input.play.inventory = [item("rope", { quantity: 2 }), item("torch")];
  });
  const local = edited((input) => {
    input.play.currency.gp = 13;
    input.play.quickUse = ["torch"];
    required(input.play.inventory[0]).notes = "Fifty feet";
    input.play.inventory.push(item("lamp"));
  }, base);
  const remote = edited((input) => {
    input.play.currency.gp = 5;
    input.play.hp = 12;
    input.play.conditions = [{ id: "held", level: 1 }];
    required(input.play.inventory[0]).quantity = 9;
    input.play.inventory.push(item("shield"));
  }, base);
  const { play } = rebased(base, local, remote);
  // Both amounts count: 3 more coins on the 5 the other editor left.
  assert.equal(play.currency.gp, 8);
  assert.equal(play.hp, 12);
  assert.deepEqual(play.conditions, remote.play.conditions);
  assert.deepEqual(play.quickUse, ["torch"]);
  assert.deepEqual(
    play.inventory.map(({ id, quantity, notes }) => [id, quantity, notes]),
    [
      ["rope", 9, "Fifty feet"],
      ["torch", 1, ""],
      ["shield", 1, ""],
      ["lamp", 1, ""],
    ],
  );
});

void test("a value being typed stays on the page over newer saved values", () => {
  const base = edited((input) => {
    input.play.conditions = [{ id: "fatigue", level: 2 }];
  });
  const local = edited((input) => {
    input.play.currency.gp = 2.5;
    required(input.play.conditions)[0]!.level = 0;
  }, base);
  const remote = edited((input) => {
    input.play.currency.gp = 7;
    input.play.hp = 4;
  }, base);
  const { play } = rebased(base, local, remote);
  assert.equal(play.currency.gp, 2.5);
  assert.equal(play.conditions?.[0]?.level, 0);
  assert.equal(play.hp, 4);
});

void test("build edits merge value by value and the same value changed twice conflicts", () => {
  const base = edited((input) => {
    input.build.baseScores = { STR: 8, DEX: 8 };
    input.build.choices = [{ id: "origin", slot: 0, value: "a" }];
  });
  const local = edited((input) => {
    input.build.baseScores.STR = 15;
    input.build.choices.push({ id: "skill", slot: 0, value: "stealth" });
  }, base);
  // The worker writes keys in another order, which is not an edit.
  const remote = edited((input) => {
    input.build.baseScores.DEX = 14;
    input.build.choices = [
      { value: "a", slot: 0, id: "origin" } as Choice,
      { id: "skill", slot: 1, value: "history" },
    ];
  }, base);
  const { build } = rebased(base, local, remote);
  assert.deepEqual(build.baseScores, { STR: 15, DEX: 14 });
  assert.deepEqual(
    build.choices.map(({ id, slot, value }) => [id, slot, value]),
    [
      ["origin", 0, "a"],
      ["skill", 0, "stealth"],
      ["skill", 1, "history"],
    ],
  );

  const other = edited((input) => {
    input.build.baseScores.STR = 12;
    input.play.hp = 9;
  }, base);
  const { inputs, conflict } = rebaseCharacter(base, local, other);
  assert.equal(conflict, true);
  assert.equal(inputs.build.baseScores.STR, 15);
  // A conflict in the build does not hold play back.
  assert.equal(inputs.play.hp, 9);
  // The same change made twice is one change.
  assert.deepEqual(rebased(base, local, local), local);
});

void test("selections the worker withdrew stay withdrawn unless they were edited since", () => {
  const old: Choice = { id: "old-origin", slot: 0, value: "former-choice" },
    newer: Choice = { id: "new-origin", slot: 0, value: "new-choice" };
  const sent = edited((input) => {
    input.build.choices = [old];
    input.build.spells.cantrips = { mage: ["light"], cleric: ["guidance"] };
  });
  const saved = edited((input) => {
    input.build.choices = [];
    input.build.spells.cantrips = { cleric: ["guidance"] };
  }, sent);
  const more = edited((input) => {
    input.build.choices.push(newer);
  }, sent);
  const { build } = rebased(sent, more, saved);
  assert.deepEqual(build.choices, [newer]);
  assert.deepEqual(build.spells.cantrips, { cleric: ["guidance"] });
  const replaced = edited((input) => {
    input.build.choices = [{ ...old, value: "deliberate-replacement" }];
  }, sent);
  assert.deepEqual(rebaseCharacter(sent, replaced, saved).inputs.build.choices, [
    { ...old, value: "deliberate-replacement" },
  ]);
  const removed = edited((input) => {
    input.build.choices = [];
  }, sent);
  assert.deepEqual(rebased(sent, removed, sent).build.choices, []);
});

void test("grant changes held for changed rules keep their item links", () => {
  const base = edited((input) => {
    input.grants = [
      {
        id: "ring",
        name: "Ring",
        reason: "Quest",
        actorId: "dm",
        grantedAt: "2026-10-01T00:00:00Z",
        active: true,
        effectiveLevel: 1,
        condition: "always",
        effects: [],
        waivers: [],
      },
    ];
    input.play.inventory = [item("band", { grantId: "ring" })];
  });
  const revoked = edited((input) => {
    input.grants = [];
    delete required(input.play.inventory[0]).grantId;
  }, base);
  const remote = edited((input) => {
    input.play.currency.gp = 4;
  }, base);
  const { grants, play } = rebased(base, revoked, remote);
  assert.deepEqual(grants, []);
  assert.equal(Object.hasOwn(required(play.inventory[0]), "grantId"), false);
  assert.equal(play.currency.gp, 4);
  const amended = edited((input) => {
    required(input.grants[0]).reason = "Amended";
  }, base);
  assert.equal(rebaseCharacter(base, revoked, amended).conflict, true);
});
