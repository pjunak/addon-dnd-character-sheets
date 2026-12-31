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

/** Play state with one way to say "nothing" and without the order no command keeps. */
function authored(inputs: Inputs): unknown {
  const play: Record<string, unknown> = { ...inputs.play, asOf: "" },
    byId = (rows: readonly { id: string }[] | undefined): unknown =>
      rows?.length ? Object.fromEntries(rows.map((row) => [row.id, row])) : undefined;
  play["inventory"] = byId(inputs.play.inventory);
  play["conditions"] = byId(inputs.play.conditions);
  play["containers"] = byId(inputs.play.containers);
  if (!inputs.play.quickUse?.length) delete play["quickUse"];
  if (inputs.play.inspiration !== true) delete play["inspiration"];
  if (inputs.play.coinWeight !== false) delete play["coinWeight"];
  play["preparedSpells"] = Object.fromEntries(
    Object.entries(inputs.play.preparedSpells)
      .filter(([, refs]) => refs.length)
      .map(([classId, refs]) => [classId, [...refs].sort()]),
  );
  // A count of nothing is the same as no count, and a switch that is off as none.
  for (const values of ["currency", "resourceUses", "activeFeatures"] as const)
    play[values] = Object.fromEntries(
      Object.entries(inputs.play[values]).filter(([, value]) => value !== 0 && value !== false),
    );
  return play;
}

/** Whether two characters are the same to an editor; the evaluation time is not authored. */
export function sameCharacter(left: Inputs, right: Inputs): boolean {
  return (
    sameValue(left.build, right.build) &&
    sameValue(left.grants, right.grants) &&
    sameValue(authored(left), authored(right))
  );
}

/** A value on the page that cannot be saved yet, like half a coin while it is typed. */
export interface HeldValue {
  /** The rules target of the section that shows it. */
  readonly target: string;
  readonly message: string;
  /** Sets the value as typed, so it stays on the page over newer saved inputs. */
  put(inputs: Inputs): void;
}

/** What an editor changed in a character. */
export interface CharacterEdits {
  /** The commands that make the play edits, in an order whose every step can be saved. */
  readonly commands: PlayCommand[];
  readonly held: HeldValue[];
  /** The build differs from what the commands leave. */
  readonly build: boolean;
  /** Commands and held values make the whole play difference. */
  readonly complete: boolean;
}

const wholeCount = "Enter a whole number of 0 or more.";

/**
 * How `local` differs from `base`. Play commands go in this order: what goes
 * first, then containers, items, pins, and what the character carries and
 * suffers. Counts become amounts, so a command still means the same when
 * someone else changed the character meanwhile.
 */
export function playEdits(base: Inputs, local: Inputs): CharacterEdits {
  const made = structuredClone(base),
    commands: PlayCommand[] = [],
    held: HeldValue[] = [];
  const add = (command: PlayCommand): void => {
    commands.push(command);
    applyPlayCommand(made, command);
  };
  const hold = (target: string, message: string, put: (inputs: Inputs) => void): void => {
    held.push({ target, message, put });
    put(made);
  };
  const count = (value: number): boolean => whole(value) && value >= 0;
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
    // A DM grant adds its own item.
    if (item.grantId || before.inventory.some((value) => value.id === item.id)) continue;
    add({
      operation: "add-item",
      item: { ...structuredClone(item), quantity: count(item.quantity) ? item.quantity : 0 },
    });
  }
  for (const item of after.inventory) {
    const saved = before.inventory.find((value) => value.id === item.id);
    if (!saved) continue;
    if (!count(item.quantity))
      hold("inventory", wholeCount, (inputs) => {
        const typed = inputs.play.inventory.find((value) => value.id === item.id);
        if (typed) typed.quantity = item.quantity;
      });
    else if (item.quantity !== saved.quantity)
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
    const { id, level } = condition;
    if (before.conditions?.find((value) => value.id === id)?.level === level) continue;
    if (whole(level) && level > 0) add({ operation: "set-condition", key: id, level });
    else
      hold("conditions", "Enter a level of 1 or more.", (inputs) => {
        const typed = inputs.play.conditions?.find((value) => value.id === id);
        if (typed) typed.level = level;
      });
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
    const spent = after.resourceUses[key] ?? 0,
      amount = spent - (before.resourceUses[key] ?? 0);
    if (amount === 0) continue;
    if (count(spent)) add({ operation: "spend-resource", key, amount });
    else hold("resources", wholeCount, (inputs) => (inputs.play.resourceUses[key] = spent));
  }
  for (const coin of coins) {
    const owned = after.currency[coin] ?? 0,
      amount = owned - (before.currency[coin] ?? 0);
    if (amount === 0) continue;
    if (count(owned)) add({ operation: "change-coins", coin, amount });
    else hold("currency", wholeCount, (inputs) => (inputs.play.currency[coin] = owned));
  }
  if (after.hp !== before.hp) {
    if (count(after.hp)) add({ operation: "set-hp", amount: after.hp });
    else hold("hp", wholeCount, (inputs) => (inputs.play.hp = after.hp));
  }
  if (after.temporaryHp !== before.temporaryHp) {
    if (count(after.temporaryHp)) add({ operation: "set-temporary-hp", amount: after.temporaryHp });
    else hold("temporaryHp", wholeCount, (inputs) => (inputs.play.temporaryHp = after.temporaryHp));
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
      for (const ref of refs)
        add({ operation: "select-spell", classId, ref, selection: "preparedSpells", selected });
  }
  return {
    commands,
    held,
    build: !sameValue(made.build, local.build),
    complete: sameValue(authored(made), authored(local)),
  };
}
