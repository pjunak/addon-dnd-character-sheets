import type { Inputs, PlayCommand } from "./character-model.js";
import { sameValue } from "./character-client.js";
import {
  removeContainer,
  removeInventoryItem,
  setCoinWeight,
  setItemQuantity,
} from "./character-inventory.js";

/*
 * Which play commands an edit of the page's inputs becomes. The panels edit
 * the inputs in place; the save session asks here for the commands that make
 * the same change, so the worker can make them on the character as it is now.
 */

const coins = ["pp", "gp", "ep", "sp", "cp"];
const whole = (value: unknown): value is number => Number.isSafeInteger(value);

/**
 * Makes a play command on `inputs` as the worker does. The rules engine's
 * commands are the rules' to make; of those only the plain values a sheet
 * edits (hit points, temporary hit points, prepared spells) are set here.
 */
export function applyPlayCommand(inputs: Inputs, command: PlayCommand): void {
  const play = inputs.play;
  if (command.operation === "set-condition") {
    const others = (play.conditions ?? []).filter((value) => value.id !== command.key),
      at = (play.conditions ?? []).findIndex((value) => value.id === command.key);
    if (command.level > 0)
      others.splice(at < 0 ? others.length : at, 0, { id: command.key, level: command.level });
    play.conditions = others;
  } else if (command.operation === "set-inspiration") play.inspiration = command.enabled;
  else if (command.operation === "spend-resource")
    play.resourceUses[command.key] = Math.max(
      0,
      (play.resourceUses[command.key] ?? 0) + command.amount,
    );
  else if (command.operation === "change-coins")
    play.currency[command.coin] = (play.currency[command.coin] ?? 0) + command.amount;
  else if (command.operation === "set-coin-weight") setCoinWeight(inputs, command.enabled);
  else if (command.operation === "add-item") {
    if (!play.inventory.some((value) => value.id === command.item.id))
      play.inventory.push(structuredClone(command.item));
  } else if (command.operation === "edit-item") {
    const at = play.inventory.findIndex((value) => value.id === command.item.id);
    if (at < 0) return;
    // The count changes by an amount and a DM grant by the DM's command.
    const saved = play.inventory[at]!,
      edited = { ...structuredClone(command.item), quantity: saved.quantity };
    if (saved.grantId === undefined) delete edited.grantId;
    else edited.grantId = saved.grantId;
    play.inventory[at] = edited;
  } else if (command.operation === "change-item-quantity") {
    const item = play.inventory.find((value) => value.id === command.itemId);
    if (item) setItemQuantity(item, item.quantity + command.amount);
  } else if (command.operation === "remove-item") removeInventoryItem(inputs, command.itemId);
  else if (command.operation === "put-container") {
    const containers = (play.containers ??= []),
      at = containers.findIndex((value) => value.id === command.container.id);
    if (at < 0) containers.push(structuredClone(command.container));
    else containers[at] = structuredClone(command.container);
  } else if (command.operation === "remove-container") removeContainer(inputs, command.key);
  else if (command.operation === "set-quick-use") {
    const pins = [...new Set(command.itemIds)];
    if (pins.length) play.quickUse = pins;
    else delete play.quickUse;
  } else if (command.operation === "set-hp") play.hp = command.amount;
  else if (command.operation === "set-temporary-hp") play.temporaryHp = command.amount;
  else if (command.operation === "select-spell" && command.selection === "preparedSpells") {
    const others = (play.preparedSpells[command.classId] ?? []).filter(
      (ref) => ref !== command.ref,
    );
    play.preparedSpells[command.classId] = command.selected ? [...others, command.ref] : others;
  }
}

/** Inputs without what no editor authors, and with one way to say "nothing". */
function authored(inputs: Inputs): unknown {
  const play: Record<string, unknown> = { ...inputs.play, asOf: "" };
  for (const list of ["conditions", "quickUse", "containers"])
    if (!(play[list] as unknown[] | undefined)?.length) delete play[list];
  if (play["inspiration"] !== true) delete play["inspiration"];
  if (play["coinWeight"] !== false) delete play["coinWeight"];
  // A count of nothing is the same as no count.
  for (const counts of ["currency", "resourceUses"])
    play[counts] = Object.fromEntries(
      Object.entries(inputs.play[counts as "currency" | "resourceUses"]).filter(
        ([, amount]) => amount !== 0,
      ),
    );
  return { ...inputs, play };
}

/** Whether two inputs hold the same authored values; the evaluation time is not one. */
export function sameCharacter(left: Inputs, right: Inputs): boolean {
  return sameValue(authored(left), authored(right));
}

/**
 * The play commands that make `local` from `base`, in an order whose every
 * step can be saved: what goes first, then containers, items, pins, and what
 * the character carries and suffers. Counts become amounts, so a command still
 * means the same when someone else changed the character meanwhile. `rules`
 * says the rules engine takes play commands now (a finished character), which
 * hit points and prepared spells need. The answer is undefined when the
 * commands do not make the whole difference, which then needs a document
 * save, and empty when nothing an editor authored differs.
 */
export function playCommands(
  base: Inputs,
  local: Inputs,
  rules = false,
): PlayCommand[] | undefined {
  const made = structuredClone(base),
    commands: PlayCommand[] = [];
  const add = (command: PlayCommand): void => {
    commands.push(command);
    applyPlayCommand(made, command);
  };
  // A removal replaces the list it is read from, so each loop sees the list as it was.
  const before = made.play,
    after = local.play;
  for (const item of before.inventory)
    if (!after.inventory.some((value) => value.id === item.id))
      add({ operation: "remove-item", itemId: item.id });
  for (const container of before.containers ?? [])
    if (!after.containers?.some((value) => value.id === container.id))
      add({ operation: "remove-container", key: container.id });
  for (const container of after.containers ?? [])
    if (
      !sameValue(
        before.containers?.find((value) => value.id === container.id),
        container,
      )
    )
      add({ operation: "put-container", container: structuredClone(container) });
  for (const item of after.inventory) {
    if (!whole(item.quantity) || item.quantity < 0) return undefined;
    if (before.inventory.some((value) => value.id === item.id)) continue;
    // A DM grant adds its own item.
    if (item.grantId) return undefined;
    add({ operation: "add-item", item: structuredClone(item) });
  }
  for (const item of after.inventory) {
    const saved = before.inventory.find((value) => value.id === item.id)!;
    if (item.quantity !== saved.quantity)
      add({
        operation: "change-item-quantity",
        itemId: item.id,
        amount: item.quantity - saved.quantity,
      });
    // The count's own command may have changed where the entry is.
    const now = before.inventory.find((value) => value.id === item.id)!;
    if (!sameValue({ ...now, quantity: 0 }, { ...item, quantity: 0 }))
      add({ operation: "edit-item", item: structuredClone(item) });
  }
  if (!sameValue(before.quickUse ?? [], after.quickUse ?? []))
    add({ operation: "set-quick-use", itemIds: [...(after.quickUse ?? [])] });
  if ((before.coinWeight !== false) !== (after.coinWeight !== false))
    add({ operation: "set-coin-weight", enabled: after.coinWeight !== false });
  for (const condition of after.conditions ?? []) {
    // A level being typed is not one yet; the document save reports it.
    if (!whole(condition.level) || condition.level < 1) return undefined;
    if (before.conditions?.find((value) => value.id === condition.id)?.level !== condition.level)
      add({ operation: "set-condition", key: condition.id, level: condition.level });
  }
  for (const condition of before.conditions ?? [])
    if (!after.conditions?.some((value) => value.id === condition.id))
      add({ operation: "set-condition", key: condition.id, level: 0 });
  if ((after.inspiration === true) !== (before.inspiration === true))
    add({ operation: "set-inspiration", enabled: after.inspiration === true });
  for (const key of new Set([
    ...Object.keys(before.resourceUses),
    ...Object.keys(after.resourceUses),
  ])) {
    const amount = (after.resourceUses[key] ?? 0) - (before.resourceUses[key] ?? 0);
    if (!whole(amount) || (after.resourceUses[key] ?? 0) < 0) return undefined;
    if (amount !== 0) add({ operation: "spend-resource", key, amount });
  }
  for (const coin of new Set([...Object.keys(before.currency), ...Object.keys(after.currency)])) {
    const amount = (after.currency[coin] ?? 0) - (before.currency[coin] ?? 0);
    if (!whole(amount) || (after.currency[coin] ?? 0) < 0 || !coins.includes(coin))
      return undefined;
    if (amount !== 0) add({ operation: "change-coins", coin, amount });
  }
  // The rest are the rules engine's commands, which need a finished character.
  if (after.hp !== before.hp) {
    if (!rules || !whole(after.hp) || after.hp < 0) return undefined;
    add({ operation: "set-hp", amount: after.hp });
  }
  if (after.temporaryHp !== before.temporaryHp) {
    if (!rules || !whole(after.temporaryHp) || after.temporaryHp < 0) return undefined;
    add({ operation: "set-temporary-hp", amount: after.temporaryHp });
  }
  for (const classId of new Set([
    ...Object.keys(before.preparedSpells),
    ...Object.keys(after.preparedSpells),
  ])) {
    const was = [...(before.preparedSpells[classId] ?? [])],
      now = after.preparedSpells[classId] ?? [];
    for (const [selected, refs] of [
      [false, was.filter((ref) => !now.includes(ref))],
      [true, now.filter((ref) => !was.includes(ref))],
    ] as const)
      for (const ref of refs) {
        if (!rules) return undefined;
        add({ operation: "select-spell", classId, ref, selection: "preparedSpells", selected });
      }
  }
  return sameCharacter(made, local) ? commands : undefined;
}
