import type { Container, EquipmentGuidance, Inputs, Item, Projection } from "./character-model.js";
import { object, strings } from "./character-client.js";
import { translator } from "./character-locale.js";

export function assignBodyPlacement(
  item: Item,
  placement: string,
  guidance: EquipmentFacts,
): boolean {
  if ((item.bodyPlacement ?? "") === placement) return false;
  const eligibility = object(guidance[item.id]);
  if (
    placement &&
    (item.location !== "equipped" ||
      item.quantity < 1 ||
      eligibility.canEquip !== true ||
      !Array.isArray(eligibility.bodyPlacements) ||
      !eligibility.bodyPlacements.includes(placement))
  )
    return false;
  if (placement) item.bodyPlacement = placement;
  else delete item.bodyPlacement;
  return true;
}

export function assignContainer(input: Inputs, itemId: string, containerId: string): boolean {
  const item = input.play.inventory.find((item) => item.id === itemId);
  if (!item || (item.containerId ?? "") === containerId) return false;
  if (
    containerId &&
    (!["carried", "stored"].includes(item.location) ||
      !input.play.containers?.some((container) => container.id === containerId))
  )
    return false;
  if (containerId) item.containerId = containerId;
  else delete item.containerId;
  return true;
}

export function removeContainer(input: Inputs, id: string): boolean {
  if (!input.play.containers?.some((container) => container.id === id)) return false;
  const remaining = input.play.containers.filter((container) => container.id !== id);
  if (remaining.length) input.play.containers = remaining;
  else delete input.play.containers;
  for (const item of input.play.inventory) if (item.containerId === id) delete item.containerId;
  return true;
}

export function containerOptions(
  containers: readonly Container[],
): Array<{ id: string; label: string }> {
  return containers.map((container, index) => ({
    id: container.id,
    label:
      containers.filter((other) => other.name === container.name).length > 1
        ? container.name + " (" + (index + 1) + ")"
        : container.name,
  }));
}

export function pinQuickUse(input: Inputs, id: string, pinned: boolean): boolean {
  if (pinned && !input.play.inventory.some((item) => item.id === id)) return false;
  const current = input.play.quickUse ?? [];
  if (current.includes(id) === pinned) return false;
  const next = pinned ? [...current, id] : current.filter((itemId) => itemId !== id);
  if (next.length) input.play.quickUse = next;
  else delete input.play.quickUse;
  return true;
}

/** Sets a quantity; an empty entry leaves its body place, attunement and hands. */
export function setItemQuantity(item: Item, quantity: number): void {
  item.quantity = Math.max(0, quantity);
  if (item.quantity === 0) {
    delete item.bodyPlacement;
    item.attuned = false;
    if (item.location === "equipped") item.location = "carried";
  }
}

// A magic item's uses, toggles, spell picks and casting ability are saved
// under "item:<inventory id>:…" and belong to that inventory entry.
const itemKeyPrefix = (id: string): string => "item:" + id + ":";

/** Whether a saved key belongs to an entry still in the inventory, active or not. */
export function inventoryOwnsKey(input: Inputs, key: string): boolean {
  return input.play.inventory.some((item) => key.startsWith(itemKeyPrefix(item.id)));
}

export function removeInventoryItem(input: Inputs, id: string): void {
  input.play.inventory = input.play.inventory.filter((item) => item.id !== id);
  pinQuickUse(input, id, false);
  // A container that was this item stays, without its capacity.
  for (const container of input.play.containers ?? [])
    if (container.itemId === id) delete container.itemId;
  const owned: Record<string, unknown>[] = [
    input.play.resourceUses,
    input.play.activeFeatures,
    input.build.spells.grantChoices,
    input.build.spells.castingAbilities,
  ];
  for (const saved of owned)
    for (const key of Object.keys(saved)) if (key.startsWith(itemKeyPrefix(id))) delete saved[key];
}

/** Carried weight against capacity, from the saved sheet's carrying. */
export interface CarryingLoad {
  load: number;
  capacity: number;
  /** How full, as a percentage capped at 100. */
  fill: number;
  over: boolean;
  /** How many items have no known weight and are left out. */
  unknown: number;
}

/** The saved carried weight against capacity, or undefined without a capacity. */
export function carryingLoad(projection: Projection | undefined): CarryingLoad | undefined {
  const carrying = object(projection?.sheet.carrying),
    load = Number(carrying.weightLb),
    capacity = Number(carrying.capacityLb);
  if (!Number.isFinite(load) || !(capacity > 0)) return undefined;
  return {
    load,
    capacity,
    fill: Math.min(100, (load / capacity) * 100),
    over: load > capacity,
    unknown: strings(carrying.unknown).length,
  };
}

/** Counts coins toward carried weight (the default, kept as no field) or not. */
export function setCoinWeight(input: Inputs, counted: boolean): void {
  if (counted) delete input.play.coinWeight;
  else input.play.coinWeight = false;
}

/** "5 lb" or "0.5 lb" in the locale's digits, for weights the Engine reports. */
export function weightText(pounds: unknown, locale: string): string {
  return translator(locale)("{0} lb", [
    new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(Number(pounds ?? 0)),
  ]);
}

/**
 * Whether new copies of a catalog item may join an existing inventory entry:
 * the same item, carried loose in the same place, not attuned and with no
 * kind, base or bonus picked, so the entry's notes, grants, picks and identity apply
 * to every copy.
 */
export function canStackOnto(
  prior: Item,
  reference: Item["reference"],
  containerId: string | undefined,
): boolean {
  return (
    prior.location === "carried" &&
    !prior.attuned &&
    prior.variantId === undefined &&
    prior.baseItemId === undefined &&
    prior.bonus === undefined &&
    (prior.containerId ?? "") === (containerId ?? "") &&
    prior.reference?.kind === reference?.kind &&
    prior.reference?.id === reference?.id
  );
}

// The picker uses an existing ID only after an explicit stack choice. Preserve
// that instance's notes, grants and identity; new copies remain separate.
export function appendEquipment(
  input: Inputs,
  items: readonly Item[],
  stacks: readonly string[] = [],
): boolean {
  if (
    items.some((item) => {
      const prior = input.play.inventory.find((row) => row.id === item.id);
      return stacks.includes(item.id)
        ? !prior || !canStackOnto(prior, item.reference, item.containerId)
        : !!prior;
    })
  )
    return false;
  for (const item of items) {
    const existing = input.play.inventory.find((row) => row.id === item.id);
    if (existing) existing.quantity += item.quantity;
    else input.play.inventory.push(item);
  }
  return true;
}

export function quickUseReason(reason: unknown, locale: string): string {
  const t = translator(locale);
  switch (reason) {
    case "empty":
      return t("No items remaining.");
    case "stored":
      return t("Carry this item before using it.");
    case "missing":
      return t("This inventory entry is missing. Remove its pin.");
    case "build":
      return t("Complete the character's required choices before using items.");
    default:
      return "";
  }
}

export type EquipmentSlot = "armor" | "shield" | "worn" | "attuned";
/** What each owned item may do as equipment, by item ID. */
export type EquipmentFacts = Record<string, Partial<EquipmentGuidance>>;

export function equipmentSlot(
  item: Item,
  guidance: EquipmentFacts,
  projection?: Projection,
): Exclude<EquipmentSlot, "attuned"> {
  const slot =
    object(guidance[item.id]).slot ?? object(object(projection?.sheet.equipment)[item.id]).slot;
  if (slot === "armor" || slot === "shield" || slot === "worn") return slot;
  // Without a per-instance slot, such as for an item added while rules are
  // unavailable, use saved source facts rather than today's live catalog.
  const facts = item.reference
    ? projection?.evidence.find(
        (source) =>
          source.reference.kind === item.reference!.kind &&
          source.reference.id === item.reference!.id,
      )?.facts
    : undefined;
  const armor = facts?.["armorType"];
  return armor === "shield" ? "shield" : typeof armor === "string" && armor ? "armor" : "worn";
}

export function moveEquipment(
  inventory: Item[],
  id: string,
  location: string,
  guidance: EquipmentFacts,
  projection?: Projection,
): boolean {
  const item = inventory.find((item) => item.id === id);
  if (!item || !["equipped", "carried", "stored"].includes(location)) return false;
  if (location === "equipped") {
    if (object(guidance[id]).canEquip !== true) return false;
    delete item.containerId;
    const slot = equipmentSlot(item, guidance, projection);
    if (slot === "armor" || slot === "shield")
      for (const other of inventory) {
        if (
          other.id !== id &&
          other.location === "equipped" &&
          equipmentSlot(other, guidance, projection) === slot
        ) {
          other.location = "carried";
          delete other.bodyPlacement;
        }
      }
  }
  item.location = location;
  if (location !== "equipped") delete item.bodyPlacement;
  return true;
}

export function attunementChoice(
  item: Item,
  guidance: EquipmentFacts,
): { allowed: boolean; reason?: unknown } {
  if (item.quantity <= 0) return { allowed: false, reason: "empty" };
  const eligibility = object(guidance[item.id]);
  if (eligibility.canAttune !== true) return { allowed: false, reason: eligibility.attuneReason };
  if (item.location !== "equipped") return { allowed: false, reason: "not-equipped" };
  return { allowed: true };
}

export function attuneEquipment(item: Item, attuned: boolean, guidance: EquipmentFacts): boolean {
  // Selecting a new allocation requires equipped gear; saved allocations remain
  // valid in other locations and can always be explicitly released.
  if (attuned && !attunementChoice(item, guidance).allowed) return false;
  item.attuned = attuned;
  return true;
}

export function stowAndUnattune(item: Item): boolean {
  if (!item.attuned) return false;
  item.location = "stored";
  delete item.bodyPlacement;
  item.attuned = false;
  return true;
}

export function equipmentReason(reason: unknown, locale: string): string {
  const t = translator(locale);
  switch (reason) {
    case "empty":
      return t("Increase the quantity before using this item.");
    case "not-equipped":
      return t("Equip this item before attuning it.");
    case "source":
      return t("This item's rules source is unavailable.");
    case "mechanics":
      return t("This item needs supported rules or active DM mechanics.");
    case "not-required":
      return t("This item does not require attunement.");
    case "build":
      return t("Choose abilities, species, background and a class before attuning items.");
    case "capacity":
      return t("All attunement slots are in use. Unattune an item first.");
    case "duplicate":
      return t("Another copy of this item is already attuned.");
    case "prerequisite":
      return t("Meet this item's prerequisite or record a DM ruling.");
    default:
      return "";
  }
}
