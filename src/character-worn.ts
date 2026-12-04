// What the Equipment tab's worn list shows and offers. Which item fits a hand,
// a slot or a body place comes from the Engine's guidance; this arranges it.
import type { Hand, Item, Play, Projection } from "./character-model.js";
import { object, rows, strings } from "./character-client.js";
import { equipmentSlot, type EquipmentGuidance } from "./character-inventory.js";

/** Body places in the order the worn list and the figure show them. */
export const bodyPlaces = [
  "head",
  "face",
  "body",
  "neck",
  "wrists",
  "shoulders",
  "legs",
  "waist",
  "feet",
  "gloves",
];

/** A line of the worn list: a hand, the armor, or a place with something in it. */
export interface WornRow {
  /** "main", "off", "armor", "shield", a body place or "other". */
  place: string;
  item: Item | undefined;
}

/** An item that could go to a place, and the Engine's reason code when it may not. */
export interface WearOption {
  item: Item;
  place: string;
  allowed: boolean;
  reason?: unknown;
}

export function isHand(place: string): place is Hand {
  return place === "main" || place === "off";
}

function held(play: Play, hand: Hand): Item | undefined {
  const id = play.hands?.[hand];
  return id
    ? play.inventory.find(
        (item) => item.id === id && item.quantity > 0 && item.location === "equipped",
      )
    : undefined;
}

const inBackpack = (item: Item): boolean => item.quantity > 0 && item.location !== "equipped";

/**
 * Both hands and the armor always have a line; every other equipped item has
 * one under its body place, a shield outside the hands under "shield" and the
 * rest under "other". Each item appears once.
 */
export function wornRows(
  play: Play,
  guidance: EquipmentGuidance,
  projection?: Projection,
): WornRow[] {
  const main = held(play, "main"),
    off = held(play, "off"),
    rest = play.inventory.filter(
      (item) => item.quantity > 0 && item.location === "equipped" && item !== main && item !== off,
    ),
    slot = (item: Item): string => equipmentSlot(item, guidance, projection),
    armor = rest.filter((item) => slot(item) === "armor"),
    loose = rest.filter(
      (item) =>
        !armor.includes(item) && !(item.bodyPlacement && bodyPlaces.includes(item.bodyPlacement)),
    ),
    at = (place: string, items: Item[]): WornRow[] => items.map((item) => ({ place, item }));
  return [
    { place: "main", item: main },
    { place: "off", item: off },
    ...(armor.length ? at("armor", armor) : [{ place: "armor", item: undefined }]),
    ...bodyPlaces.flatMap((place) =>
      at(
        place,
        rest.filter((item) => !armor.includes(item) && item.bodyPlacement === place),
      ),
    ),
    ...at(
      "shield",
      loose.filter((item) => slot(item) === "shield"),
    ),
    ...at(
      "other",
      loose.filter((item) => slot(item) !== "shield"),
    ),
  ];
}

/**
 * Whether attunement is this item's to show: it is attuned, or the Engine
 * would let it be once worn or says what stands in the way.
 */
export function usesAttunement(item: Item, guidance: EquipmentGuidance): boolean {
  const facts = object(guidance[item.id]);
  return (
    item.attuned ||
    facts["canAttune"] === true ||
    ["build", "capacity", "duplicate", "prerequisite"].includes(String(facts["attuneReason"]))
  );
}

/**
 * Where an item in the backpack would go when worn or held: a free hand it
 * may use (a shield the off hand first), else the hand it would replace; the
 * armor slot; its first body place; or "other" for an item that only needs
 * attuning. Undefined for what is neither worn nor held.
 */
export function wearTarget(
  item: Item,
  play: Play,
  guidance: EquipmentGuidance,
  hands: Record<string, unknown>,
  projection?: Projection,
): WearOption | undefined {
  if (!inBackpack(item)) return undefined;
  const facts = object(guidance[item.id]),
    slot = equipmentSlot(item, guidance, projection),
    worn = (place: string): WearOption => ({
      item,
      place,
      allowed: facts["canEquip"] === true,
      reason: facts["equipReason"],
    });
  const option = rows(hands["options"]).find((row) => row["itemId"] === item.id);
  if (option) {
    const order: Hand[] = slot === "shield" ? ["off", "main"] : ["main", "off"],
      can = (hand: Hand): boolean =>
        option[hand === "main" ? "canMain" : "canOff"] === true &&
        !(hand === "off" && play.hands?.grip === "two") &&
        play.hands?.[hand === "main" ? "off" : "main"] !== item.id,
      hand = order.find((hand) => can(hand) && !held(play, hand)) ?? order.find(can);
    if (hand) return { item, place: hand, allowed: true };
    // No hand can take it now. That is worth a line only with a reason to give;
    // an off-hand item set aside by a two-handed grip returns by itself.
    return facts["equipReason"] ? { ...worn(order[0]!), allowed: false } : undefined;
  }
  if (slot !== "worn") return worn(slot);
  const place = strings(facts["bodyPlacements"])[0];
  if (place) return worn(place);
  return usesAttunement(item, guidance) ? worn("other") : undefined;
}

/** What in the backpack could go to a line's place, in inventory order. */
export function placeOptions(
  place: string,
  play: Play,
  guidance: EquipmentGuidance,
  hands: Record<string, unknown>,
  projection?: Projection,
): WearOption[] {
  if (isHand(place)) {
    if (place === "off" && play.hands?.grip === "two") return [];
    const other = play.hands?.[place === "main" ? "off" : "main"],
      usable = new Set(
        rows(hands["options"])
          .filter((row) => row[place === "main" ? "canMain" : "canOff"] === true)
          .map((row) => row["itemId"]),
      );
    return play.inventory
      .filter((item) => usable.has(item.id) && item.id !== other && item !== held(play, place))
      .map((item) => ({ item, place, allowed: true }));
  }
  return play.inventory
    .filter(
      (item) =>
        inBackpack(item) &&
        (place === "armor" || place === "shield"
          ? equipmentSlot(item, guidance, projection) === place
          : strings(object(guidance[item.id])["bodyPlacements"]).includes(place)),
    )
    .map((item) => ({
      item,
      place,
      allowed: object(guidance[item.id])["canEquip"] === true,
      reason: object(guidance[item.id])["equipReason"],
    }));
}

/** Everything in the backpack that can be worn or held, with where it would go. */
export function wearOptions(
  play: Play,
  guidance: EquipmentGuidance,
  hands: Record<string, unknown>,
  projection?: Projection,
): WearOption[] {
  return play.inventory.flatMap(
    (item) => wearTarget(item, play, guidance, hands, projection) ?? [],
  );
}
