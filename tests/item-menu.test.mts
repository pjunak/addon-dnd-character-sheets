import assert from "node:assert/strict";
import { test } from "node:test";
import { blank } from "#web/character-client";
import { itemMenu } from "#web/character-item-menu";
import type { Item } from "#web/character-model";
import type { SheetView } from "#web/character-sheet";
import type { MenuItem } from "#web/sdk";

function setup(item: Partial<Item>, options: Partial<SheetView> = {}) {
  const entry: Item = {
      id: "cloak",
      name: "Cloak",
      quantity: 1,
      location: "carried",
      attuned: false,
      acquisition: "",
      notes: "",
      ...item,
    },
    calls: string[] = [],
    input = blank(),
    view = {
      locale: "en",
      input: {
        play: {
          ...input.play,
          inventory: [entry],
          containers: [{ id: "bag", name: "Bag" }],
        },
        build: input.build,
      },
      equipment: { cloak: { canEquip: true, slot: "worn", canAttune: true } },
      quickUse: {},
      editing: true,
      canPlay: true,
      canEditStorage: true,
      canEditQuickUse: true,
      change: () => calls.push("change"),
      refresh: () => calls.push("refresh"),
      ...options,
    } as unknown as SheetView,
    menu = itemMenu(view, entry, () => calls.push("open"));
  return { calls, entry, menu, view };
}
function pick(menu: readonly MenuItem[], ...path: readonly string[]): MenuItem {
  const [first, ...rest] = path,
    found = menu.find((row) => row.label === first);
  assert.ok(found, `${first} is offered`);
  return rest.length > 0 ? pick(found.children ?? [], ...rest) : found;
}

void test("the item menu moves, attunes, pins and removes the entry it opened on", () => {
  const { calls, entry, menu, view } = setup({});
  pick(menu, "Item details").run?.();
  assert.deepEqual(calls.splice(0), ["open"]);
  assert.equal(pick(menu, "Attuned").disabled, "Equip this item before attuning it.");
  pick(menu, "Container", "Bag").run?.();
  assert.equal(entry.containerId, "bag");
  pick(menu, "Location", "Equipped").run?.();
  assert.equal(entry.location, "equipped");
  assert.equal(entry.containerId, undefined);
  pick(menu, "Quick use").run?.();
  assert.deepEqual(view.input.play.quickUse, ["cloak"]);
  assert.deepEqual(calls.splice(0, 2), ["change", "refresh"]);
  pick(menu, "Delete").run?.();
  assert.equal(view.input.play.inventory.length, 0);
});

void test("a reader only opens the details, and an equipped item has no container", () => {
  assert.deepEqual(
    setup({}, { editing: false }).menu.map((row) => row.label),
    ["Item details"],
  );
  assert.ok(!setup({ location: "equipped" }).menu.some((row) => row.label === "Container"));
});
