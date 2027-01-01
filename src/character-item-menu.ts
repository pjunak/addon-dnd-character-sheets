import type { Item } from "./character-model.js";
import type { SheetView } from "./character-sheet.js";
import type { MenuItem } from "./sdk.js";
import { object } from "./character-client.js";
import {
  assignContainer,
  attuneEquipment,
  attunementChoice,
  containerOptions,
  equipmentReason,
  moveEquipment,
  pinQuickUse,
  quickUseReason,
  removeInventoryItem,
} from "./character-inventory.js";
import { translator } from "./character-locale.js";
import { label } from "./character-ui.js";

/** The inventory entry whose row holds `target`. */
export function itemAt(view: SheetView, target: Element): Item | undefined {
  const row = target.closest<HTMLElement>("[data-item], [data-quick-use-item]"),
    id = row?.dataset["item"] ?? row?.dataset["quickUseItem"];
  return view.input.play.inventory.find((item) => item.id === id);
}

/** Everything the sheet offers for one inventory entry, so no row has to show it. */
export function itemMenu(view: SheetView, item: Item, open: () => void): MenuItem[] {
  const t = translator(view.locale),
    id = item.id,
    play = view.input.play,
    eligibility = object(view.equipment[id]),
    changed = (done: boolean): void => {
      if (!done) return;
      view.change();
      view.refresh();
    };
  const items: MenuItem[] = [{ label: t("Item details"), icon: "eye", run: open }],
    pinned = play.quickUse?.includes(id) === true;
  if (pinned && view.canPlay) {
    const usable = object(view.quickUse[id]);
    items.push({
      label: t("Use one"),
      disabled:
        usable["canUse"] !== true && (quickUseReason(usable["reason"], view.locale) || true),
      run: () => void view.act({ operation: "consume-item", itemId: id }),
    });
  }
  if (!view.editing) return items;
  items.push({
    label: t("Location"),
    separator: true,
    children: ["equipped", "carried", "stored"].map((location) => ({
      label: t(label(location)),
      checked: item.location === location,
      disabled:
        location === "equipped" &&
        eligibility["canEquip"] !== true &&
        (equipmentReason(eligibility["equipReason"], view.locale) || true),
      run: () =>
        changed(moveEquipment(play.inventory, id, location, view.equipment, view.projection)),
    })),
  });
  const containers = containerOptions(play.containers ?? []);
  if (view.canEditStorage && containers.length > 0 && item.location !== "equipped")
    items.push({
      label: t("Container"),
      children: [{ id: "", label: t("No container") }, ...containers].map((container) => ({
        label: container.label,
        checked: (item.containerId ?? "") === container.id,
        run: () => changed(assignContainer(view.input, id, container.id)),
      })),
    });
  if (item.attuned || eligibility["attuneReason"] !== "not-required") {
    const choice = attunementChoice(item, view.equipment);
    items.push({
      label: t("Attuned"),
      icon: "gem",
      checked: item.attuned,
      disabled:
        !item.attuned && !choice.allowed && (equipmentReason(choice.reason, view.locale) || true),
      run: () => changed(attuneEquipment(item, !item.attuned, view.equipment)),
    });
  }
  if (view.canEditQuickUse)
    items.push({
      label: t("Quick use"),
      icon: "star",
      checked: pinned,
      run: () => changed(pinQuickUse(view.input, id, !pinned)),
    });
  items.push({
    label: t("Delete"),
    icon: "delete",
    danger: true,
    separator: true,
    run: () => {
      removeInventoryItem(view.input, id);
      changed(true);
    },
  });
  return items;
}
