import type { Inputs, Request, Response } from "./character-model.js";
import type { BuilderNavigation } from "./character-builder-nav.js";
import { object, parseCharacter } from "./character-client.js";

export type CharacterTab = "sheet" | "combat" | "equipment" | "spells" | "builder" | "tools";
export interface CommandAttempt {
  method: "save" | "commit";
  request: Omit<Request, "contractVersion">;
  retry: boolean;
  /** The request left the page, so its outcome is unknown until it is answered. */
  sent?: boolean;
  /** The control that asked for the action, so a refusal can be shown beside it. */
  focusKey?: string;
}
/**
 * An automatic save: the page's inputs as a document, or one play command
 * (`request.change`) that makes part of their difference from `base`. With a
 * command, `request.inputs` are the page's inputs when it was made and are
 * not sent.
 */
export interface SaveAttempt {
  request: Omit<Request, "contractVersion"> & { inputs: Inputs };
  base: Inputs;
  version: number;
  /** The request left the page, so its outcome is unknown until it is answered. */
  sent?: boolean;
}
export interface CharacterPending {
  version: "character-pending.v1";
  key: string;
  actorId: string;
  role: Response["role"];
  inputs: Inputs;
  base: Inputs;
  revision: number;
  dirty: boolean;
  changeVersion: number;
  tab: CharacterTab;
  builder: BuilderNavigation;
  attempt?: SaveAttempt;
  command?: CommandAttempt;
}

/**
 * What the sheet allows with a service answer. Changed rules still allow
 * edits, so a character the new rules reject can be repaired; the edits are
 * saved when the rules are adopted. Commands wait for the adoption, and
 * nothing changes without compatible rules.
 */
export function sheetAccess(
  editable: boolean,
  response: Pick<Response, "status" | "rulesChanged"> | undefined,
): { edit: boolean; command: boolean } {
  const edit = editable && response?.status !== "unavailable";
  return { edit, command: edit && !response?.rulesChanged };
}

/** What decides whether a command can start now. */
export interface CommandReadiness {
  /** The host lets this viewer edit the character. */
  canEdit: boolean;
  /** Another request of this sheet is running. */
  busy: boolean;
  /** An earlier command's outcome is not confirmed. */
  command: boolean;
  /** An earlier automatic save's outcome is not confirmed. */
  attempt: boolean;
  /** Edits on this page are not saved. */
  dirty: boolean;
}

/**
 * Why a command cannot start now, or "" when it can. A dialog shows the reason
 * and keeps its input. Adopting changed rules saves the pending edits itself.
 */
export function commandBlocker(state: CommandReadiness, adoptingRules = false): string {
  if (!state.canEdit) return "You are not allowed to make this change.";
  if (state.command)
    return "An earlier action may already be saved. Resolve its outcome before starting another.";
  if (state.attempt)
    return "An earlier save may already be stored. Retry it or reload the saved character first.";
  if (state.busy) return "Wait for the current request to finish, then try again.";
  if (state.dirty && !adoptingRules)
    return "Your other changes are not saved yet. Correct or reload them first.";
  return "";
}

/** A host-owned, page-memory handoff; never a device draft or an SDK handle. */
export function readCharacterPending(value: unknown): CharacterPending {
  const row = object(value),
    attempt = object(row["attempt"]),
    command = object(row["command"]),
    builder = object(row["builder"]);
  const integer = (v: unknown): boolean => Number.isSafeInteger(v) && Number(v) >= 0;
  const input = (v: unknown): void => {
    parseCharacter(
      JSON.stringify({ format: "dnd-character.v2", schemaVersion: "5.0.0", inputs: v }),
    );
  };
  const request = (v: unknown): void => {
    const r = object(v);
    if (
      r["key"] !== row["key"] ||
      !integer(r["expectedRevision"]) ||
      typeof r["operationId"] !== "string"
    )
      throw new Error();
    if (r["inputs"] !== undefined) input(r["inputs"]);
  };
  try {
    if (
      row["version"] !== "character-pending.v1" ||
      typeof row["key"] !== "string" ||
      typeof row["actorId"] !== "string" ||
      !["dm", "player"].includes(String(row["role"])) ||
      !integer(row["revision"]) ||
      !integer(row["changeVersion"]) ||
      typeof row["dirty"] !== "boolean" ||
      !["sheet", "combat", "equipment", "spells", "builder", "tools"].includes(
        String(row["tab"]),
      ) ||
      typeof builder["tab"] !== "string" ||
      builder["tab"].length > 200 ||
      typeof builder["target"] !== "string" ||
      typeof builder["open"] !== "boolean"
    )
      throw new Error();
    input(row["inputs"]);
    input(row["base"]);
    if (row["attempt"] !== undefined) {
      request(attempt["request"]);
      input(object(attempt["request"])["inputs"]);
      input(attempt["base"]);
      if (!integer(attempt["version"])) throw new Error();
    }
    if (row["command"] !== undefined) {
      if (
        !["save", "commit"].includes(String(command["method"])) ||
        typeof command["retry"] !== "boolean"
      )
        throw new Error();
      request(command["request"]);
    }
  } catch {
    throw new Error(
      "Pending changes could not be restored by this version. Keep this page open and retry with a compatible add-on.",
    );
  }
  return structuredClone(value) as CharacterPending;
}
