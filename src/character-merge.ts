import { object, sameValue, sortedKeys } from "./character-client.js";
import { applyPlayCommand, playEdits } from "./character-commands.js";
import type { Inputs } from "./character-model.js";

type Build = Inputs["build"];
type Choice = Build["choices"][number];

/** Choices by what they answer, each as one value: a choice is never half one editor's. */
function keyed(build: Build): unknown {
  return {
    ...build,
    choices: Object.fromEntries(
      build.choices.map((choice) => [
        JSON.stringify([choice.id, choice.slot]),
        JSON.stringify(choice, sortedKeys),
      ]),
    ),
  };
}

/**
 * The build with both the changes made from `base` to `local` and those from
 * `base` to `remote`. Values changed on both sides are the page's, and count
 * as a conflict. Lists (levels, spells of one class) are one value.
 */
function mergeBuild(base: Build, local: Build, remote: Build): { build: Build; conflict: boolean } {
  let conflict = false;
  const merge = (from: unknown, ours: unknown, theirs: unknown): unknown => {
    if (sameValue(from, ours)) return theirs;
    if (sameValue(from, theirs) || sameValue(ours, theirs)) return ours;
    if (
      ![from, ours, theirs].every(
        (value) => value !== null && typeof value === "object" && !Array.isArray(value),
      )
    ) {
      conflict = true;
      return ours;
    }
    const result: Record<string, unknown> = {};
    for (const key of new Set([ours, theirs].flatMap((value) => Object.keys(object(value))))) {
      const value = merge(object(from)[key], object(ours)[key], object(theirs)[key]);
      if (value !== undefined) result[key] = value;
    }
    return result;
  };
  const merged = merge(keyed(base), keyed(local), keyed(remote)) as Omit<Build, "choices"> & {
    choices: Record<string, string>;
  };
  return {
    build: structuredClone({
      ...merged,
      choices: Object.values(merged.choices).map((choice) => JSON.parse(choice) as Choice),
    }),
    conflict,
  };
}

/**
 * Carries the page's edits (`base` to `local`) over to the character as the
 * worker now has it. Play edits are made again as their commands, so nothing
 * another editor did in play is lost; build edits merge value by value.
 * `conflict` says both changed the same part of the build. The build then
 * keeps the page's values, and so it does for grants, which change together
 * with their item links.
 */
export function rebaseCharacter(
  base: Inputs,
  local: Inputs,
  remote: Inputs,
): { inputs: Inputs; conflict: boolean } {
  const inputs = structuredClone(remote),
    { build, conflict } = mergeBuild(base.build, local.build, remote.build),
    { commands, held } = playEdits(base, local);
  for (const command of commands) applyPlayCommand(inputs, command);
  for (const value of held) value.put(inputs);
  inputs.build = build;
  if (sameValue(base.grants, local.grants)) return { inputs, conflict };
  // Only edits waiting for changed rules hold grant changes.
  inputs.grants = structuredClone(local.grants);
  for (const item of inputs.play.inventory) {
    const grantId = local.play.inventory.find((value) => value.id === item.id)?.grantId;
    if (grantId === undefined) delete item.grantId;
    else item.grantId = grantId;
  }
  return { inputs, conflict: conflict || !sameValue(base.grants, remote.grants) };
}
