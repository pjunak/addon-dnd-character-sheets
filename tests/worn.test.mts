import assert from "node:assert/strict";
import { test } from "node:test";
import { blank } from "#web/character-client";
import type { HandsGuidance, Item, Play } from "#web/character-model";
import {
  placeOptions,
  usesAttunement,
  wearOptions,
  wearTarget,
  wornRows,
} from "#web/character-worn";
import { required } from "./support/helpers.mts";

const item = (id: string, location = "carried", extra: Partial<Item> = {}): Item => ({
  id,
  name: id,
  location,
  quantity: 1,
  attuned: false,
  acquisition: "",
  notes: "",
  ...extra,
});

// What the Engine says of each item, and which of them a hand may take.
const guidance = {
  sword: { slot: "worn", canEquip: true, bodyPlacements: [], attuneReason: "not-required" },
  spear: { slot: "worn", canEquip: true, bodyPlacements: [], attuneReason: "not-required" },
  shield: { slot: "shield", canEquip: true, bodyPlacements: [], attuneReason: "not-required" },
  mail: { slot: "armor", canEquip: true, bodyPlacements: ["body"], attuneReason: "not-required" },
  leather: {
    slot: "armor",
    canEquip: true,
    bodyPlacements: ["body"],
    attuneReason: "not-required",
  },
  cloak: { slot: "worn", canEquip: true, canAttune: true, bodyPlacements: ["shoulders"] },
  ring: {
    slot: "worn",
    canEquip: true,
    bodyPlacements: ["other", "neck"],
    attuneReason: "capacity",
  },
  stone: { slot: "worn", canEquip: true, canAttune: true, bodyPlacements: [] },
  relic: { slot: "worn", canEquip: false, equipReason: "mechanics", bodyPlacements: ["head"] },
  rations: { slot: "worn", canEquip: true, bodyPlacements: [], attuneReason: "not-required" },
};
const hands: Partial<HandsGuidance> = {
  options: [
    { itemId: "sword", name: "sword", grips: [], canMain: true, canOff: true },
    { itemId: "spear", name: "spear", grips: [], canMain: true, canOff: false },
    { itemId: "shield", name: "shield", grips: [], canMain: true, canOff: true },
  ],
};

function play(inventory: Item[], held: Partial<NonNullable<Play["hands"]>> = {}): Play {
  const input = blank();
  input.play.inventory = inventory;
  input.play.hands = { main: "", off: "", grip: "one", ...held };
  return input.play;
}

const places = (state: Play): string[] =>
  wornRows(state, guidance).map((row) => row.place + ":" + (row.item?.id ?? ""));

void test("the worn list always has both hands and the armor and shows each item once", () => {
  assert.deepEqual(places(play([item("rations")])), ["main:", "off:", "armor:"]);
  const state = play(
    [
      item("sword", "equipped"),
      item("shield", "equipped"),
      item("mail", "equipped", { bodyPlacement: "body" }),
      item("cloak", "equipped", { bodyPlacement: "shoulders" }),
      item("ring", "equipped", { bodyPlacement: "neck" }),
      item("stone", "equipped"),
      item("spear", "equipped"),
      item("rations"),
    ],
    { main: "sword" },
  );
  // A shield or weapon outside the chosen hands still shows, after the body places.
  assert.deepEqual(places(state), [
    "main:sword",
    "off:",
    "armor:mail",
    "neck:ring",
    "shoulders:cloak",
    "shield:shield",
    "other:stone",
    "other:spear",
  ]);
});

void test("a hand names an item only while that item is equipped", () => {
  const state = play([item("sword"), item("shield", "equipped", { quantity: 0 })], {
    main: "sword",
    off: "shield",
  });
  assert.deepEqual(places(state), ["main:", "off:", "armor:"]);
});

void test("an item goes to a free hand it may use, a shield to the off hand first", () => {
  const empty = play([item("sword"), item("spear"), item("shield")]);
  const target = (state: Play, id: string): string | undefined =>
    wearTarget(required(state.inventory.find((entry) => entry.id === id)), state, guidance, hands)
      ?.place;
  assert.equal(target(empty, "sword"), "main");
  assert.equal(target(empty, "shield"), "off");
  const armed = play([item("sword", "equipped"), item("spear"), item("shield")], {
    main: "sword",
  });
  assert.equal(target(armed, "shield"), "off");
  // The spear cannot go to the off hand, so it would replace the sword.
  assert.equal(target(armed, "spear"), "main");
  const both = play([item("sword", "equipped"), item("shield", "equipped"), item("spear")], {
    main: "sword",
    off: "shield",
  });
  assert.equal(target(both, "spear"), "main");
  // With both hands on one weapon, nothing is offered the off hand.
  const two = play([item("spear", "equipped"), item("shield"), item("sword")], {
    main: "spear",
    grip: "two",
  });
  assert.equal(target(two, "shield"), "main");
  assert.deepEqual(placeOptions("off", two, guidance, hands), []);
  assert.deepEqual(
    placeOptions("main", two, guidance, hands).map((option) => option.item.id),
    ["shield", "sword"],
  );
  // The Engine keeps the shield that grip set aside out of both hands: it is
  // not offered, and an item it cannot equip is offered with the reason.
  const aside = {
    options: [{ itemId: "shield", name: "shield", grips: [], canMain: false, canOff: true }],
  };
  assert.equal(wearTarget(required(two.inventory[1]), two, guidance, aside), undefined);
  const blocked = wearTarget(
    required(two.inventory[1]),
    two,
    { shield: { slot: "shield", canEquip: false, equipReason: "mechanics" } },
    aside,
  );
  assert.deepEqual(
    [blocked?.place, blocked?.allowed, blocked?.reason],
    ["off", false, "mechanics"],
  );
});

void test("what is worn goes to its slot or first body place, and only what can be worn is offered", () => {
  const state = play([
    item("mail"),
    item("cloak"),
    item("ring"),
    item("stone"),
    item("relic"),
    item("rations"),
    item("leather", "equipped"),
    item("sword", "stored"),
  ]);
  // Without hand guidance, as for a viewer who cannot change hands, weapons are not offered.
  assert.deepEqual(
    wearOptions(state, guidance, {}).map(
      (option) => option.item.id + ">" + option.place + (option.allowed ? "" : "!"),
    ),
    ["mail>armor", "cloak>shoulders", "ring>other", "stone>other", "relic>head!"],
  );
  assert.equal(required(wearOptions(state, guidance, {}).at(-1)).reason, "mechanics");
  assert.deepEqual(
    wearOptions(state, guidance, hands).map((option) => option.item.id),
    ["mail", "cloak", "ring", "stone", "relic", "sword"],
  );
  assert.deepEqual(
    placeOptions("armor", state, guidance, hands).map((option) => option.item.id),
    ["mail"],
  );
  assert.deepEqual(
    placeOptions("neck", state, guidance, hands).map((option) => option.item.id),
    ["ring"],
  );
  assert.deepEqual(placeOptions("legs", state, guidance, hands), []);
});

void test("attunement shows for attuned items and those the rules could attune", () => {
  const shows = (id: string, attuned = false): boolean =>
    usesAttunement(item(id, "carried", { attuned }), guidance);
  assert.equal(shows("cloak"), true);
  assert.equal(shows("ring"), true);
  assert.equal(shows("sword"), false);
  assert.equal(shows("sword", true), true);
  // A custom item without mechanics, and any item without rules, shows none.
  assert.equal(usesAttunement(item("custom"), { custom: { attuneReason: "mechanics" } }), false);
  assert.equal(usesAttunement(item("unknown"), {}), false);
});
