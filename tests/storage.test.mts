import assert from "node:assert/strict";
import { test } from "node:test";
import { blank } from "#web/character-client";
import {
  assignContainer,
  containerOptions,
  moveEquipment,
  removeContainer,
  removeInventoryItem,
} from "#web/character-inventory";
import type { Inputs } from "#web/character-model";
import { required } from "./support/helpers.mts";

function stored(): Inputs {
  const input = blank();
  input.play.containers = [
    { id: "pack", name: "Bag" },
    { id: "pouch", name: "Bag" },
  ];
  input.play.inventory = ["one", "two", "empty"].map((id, index) => ({
    id,
    name: "Same name",
    quantity: index === 2 ? 0 : 2,
    location: index === 1 ? "stored" : "carried",
    attuned: index === 1,
    acquisition: "Reward",
    notes: "Retain notes",
    grantId: "reward",
    containerId: "pack",
  }));
  input.play.quickUse = ["empty", "one"];
  return input;
}

void test("storage operations preserve exact instances, depleted contents and allocations", () => {
  const input = stored(),
    original = structuredClone(input);
  assert.equal(assignContainer(input, "missing", "pouch"), false);
  assert.equal(assignContainer(input, "one", "missing"), false);
  assert.deepEqual(input, original);
  assert.equal(assignContainer(input, "one", "pouch"), true);
  assert.deepEqual(input.play.inventory[0], {
    ...original.play.inventory[0],
    containerId: "pouch",
  });
  assert.equal(removeContainer(input, "pack"), true);
  for (const index of [1, 2]) {
    const expected = { ...required(original.play.inventory[index]) };
    delete expected.containerId;
    assert.deepEqual(input.play.inventory[index], expected);
  }
  assert.deepEqual(input.play.quickUse, original.play.quickUse);
  assert.equal(required(input.play.inventory[0]).containerId, "pouch");
  assert.equal(removeContainer(input, "pouch"), true);
  assert.equal(Object.hasOwn(input.play, "containers"), false);
  assert.equal(
    input.play.inventory.some((item) => Object.hasOwn(item, "containerId")),
    false,
  );
  assert.deepEqual(containerOptions(required(original.play.containers)), [
    { id: "pack", label: "Bag (1)" },
    { id: "pouch", label: "Bag (2)" },
  ]);
});

void test("equipment assignment releases membership only after eligibility and never recreates it", () => {
  const input = stored(),
    before = structuredClone(input.play.inventory);
  assert.equal(moveEquipment(input.play.inventory, "one", "equipped", {}), false);
  assert.deepEqual(input.play.inventory, before);
  assert.equal(
    moveEquipment(input.play.inventory, "one", "equipped", {
      one: { slot: "worn", canEquip: true },
    }),
    true,
  );
  assert.equal(Object.hasOwn(required(input.play.inventory[0]), "containerId"), false);
  assert.equal(assignContainer(input, "one", "pack"), false);
  assert.equal(moveEquipment(input.play.inventory, "one", "carried", {}), true);
  assert.equal(Object.hasOwn(required(input.play.inventory[0]), "containerId"), false);
  assert.equal(assignContainer(input, "one", "pouch"), true);
  removeInventoryItem(input, "one");
  assert.deepEqual(input.play.quickUse, ["empty"]);
  assert.deepEqual(input.play.containers, stored().play.containers);
});
