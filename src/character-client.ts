import type { AddonContext, ServiceHandle } from "./sdk.js";
import {
  maxRequestBytes,
  type Inputs,
  type Request,
  type Response,
  type State,
} from "./character-model.js";

export const abilities = ["STR", "DEX", "CON", "INT", "WIS", "CHA"] as const;
export const newId = (): string => crypto.randomUUID();
/** The fields of a value that may be absent. Typed values keep their type. */
export function object<T extends object>(value: T | null | undefined): Partial<T>;
export function object(value: unknown): Record<string, unknown>;
export function object(value: unknown): object {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
/** The rows of a list that may be absent. Typed lists keep their type. */
export function rows<T extends object>(value: readonly T[] | null | undefined): T[];
export function rows(value: unknown): Record<string, unknown>[];
export function rows(value: unknown): object[] {
  return Array.isArray(value) ? value.map(object) : [];
}
export const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
export const text = (value: unknown, fallback = ""): string =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : fallback;
export function blank(): Inputs {
  return {
    build: {
      method: "point-buy",
      baseScores: {},
      rolls: [],
      species: "",
      lineage: "",
      background: "",
      levels: [],
      subclasses: {},
      choices: [],
      spells: {
        cantrips: {},
        spellbook: {},
        grantChoices: {},
        castingAbilities: {},
        swaps: [],
        acquisitions: [],
      },
    },
    play: {
      rolls: [],
      hp: 0,
      temporaryHp: 0,
      inventory: [],
      currency: {},
      resourceUses: {},
      activeFeatures: {},
      preparedSpells: {},
      asOf: "",
    },
    grants: [],
  };
}
export interface CatalogRecord {
  kind: string;
  id: string;
  value: Record<string, unknown>;
}
const catalogIndexes = new WeakMap<readonly CatalogRecord[], ReadonlyMap<string, CatalogRecord>>();

/**
 * A catalog record by ID. Each loaded catalog is indexed once, so lists that
 * look up every row do not scan the whole catalog per row. Catalog arrays are
 * replaced, never changed, when rules data reloads.
 */
export function catalogRecord(
  catalog: readonly CatalogRecord[] | undefined,
  id: string | undefined,
): CatalogRecord | undefined {
  if (!catalog || id === undefined) return undefined;
  let index = catalogIndexes.get(catalog);
  if (!index) {
    const byId = new Map<string, CatalogRecord>();
    for (const record of catalog) if (!byId.has(record.id)) byId.set(record.id, record);
    catalogIndexes.set(catalog, (index = byId));
  }
  return index.get(id);
}

type Subscribe = NonNullable<AddonContext["data"]["subscribe"]>;

/** A character request; the client adds the contract version. */
export type CharacterRequest = Omit<Request, "contractVersion">;

export class CharacterClient {
  private readonly service: ServiceHandle;
  private readonly engine: ServiceHandle;
  readonly signal: AbortSignal;
  readonly subscribe: Subscribe;
  constructor(
    service: ServiceHandle,
    engine: ServiceHandle,
    signal: AbortSignal,
    subscribe: Subscribe,
  ) {
    this.service = service;
    this.engine = engine;
    this.signal = signal;
    this.subscribe = subscribe;
  }
  /** The activation's signal, or both it and `signal` when a caller can cancel earlier. */
  private until(signal: AbortSignal | undefined): AbortSignal {
    return signal ? AbortSignal.any([this.signal, signal]) : this.signal;
  }
  /** The connected rules engine add-on, whose catalog keys the Engine's wording. */
  get engineAddonId(): string | undefined {
    return this.engine.providers[0]?.addonId;
  }
  async call(method: string, request: CharacterRequest, signal?: AbortSignal): Promise<Response> {
    const result = await this.service.call<Response>(
      method,
      { ...request, contractVersion: "character.v3" },
      { deadlineMs: 30000, signal: this.until(signal) },
    );
    if (result.contractVersion !== "character-response.v3" || result.key !== request.key)
      throw new Error("The character service returned an incompatible response.");
    return result;
  }
  async catalog(kind: string, signal?: AbortSignal): Promise<CatalogRecord[]> {
    if (!this.engine.available) return [];
    const until = this.until(signal);
    const result: CatalogRecord[] = [];
    let cursor = "";
    do {
      const page = await this.engine.call<{ records: CatalogRecord[]; nextCursor?: string }>(
        "query-records",
        {
          contractVersion: "rules-engine-query.v1",
          kind,
          limit: 200,
          ...(cursor ? { cursor } : {}),
        },
        { deadlineMs: 15000, signal: until },
      );
      result.push(...page.records);
      cursor = page.nextCursor ?? "";
      if (result.length > 20000)
        throw new Error("The rules catalog is too large to browse in this view.");
    } while (cursor);
    return result;
  }
}
export async function connectCharacter(context: AddonContext): Promise<CharacterClient> {
  const [service, engine] = await Promise.all([
    context.services.own("dnd5e.character", { signal: context.signal }),
    context.services.connect("dnd5e.rules-engine", {
      range: "^6.2.0",
      cardinality: "one",
      signal: context.signal,
    }),
  ]);
  if (!service.available) throw new Error("The character worker is unavailable.");
  const subscribe = context.data.subscribe;
  return new CharacterClient(
    service,
    engine,
    context.signal,
    // Without the host's live event stream, sheets refresh only when reopened.
    subscribe ? (listener, options) => subscribe(listener, options) : () => () => undefined,
  );
}

const transferLimit = 1000000;
const exportFormat = { format: "dnd-character.v5", schemaVersion: "6.3.0" };
/** Formats whose inputs the current one reads unchanged; 6.3.0 only added optional fields. */
const importedSchemas: readonly unknown[] = [exportFormat.schemaVersion, "6.2.0"];
export function exportCharacter(state: State): string {
  const body = JSON.stringify(
    {
      ...exportFormat,
      inputs: state.inputs,
      savedRules: state.rules,
      savedProjection: state.projection,
    },
    null,
    2,
  );
  if (new TextEncoder().encode(body).length > transferLimit)
    throw new Error("This character exceeds the transfer limit.");
  return body;
}
export function parseCharacter(body: string): Inputs {
  if (new TextEncoder().encode(body).length > transferLimit)
    throw new Error("This character file exceeds the import limit.");
  const envelope = object(JSON.parse(body));
  if (
    envelope["format"] !== exportFormat.format ||
    !importedSchemas.includes(envelope["schemaVersion"]) ||
    Object.keys(envelope).some(
      (key) =>
        !["format", "schemaVersion", "inputs", "savedRules", "savedProjection"].includes(key),
    )
  )
    throw new Error("Choose a current character export.");
  return parseInputs(envelope["inputs"]);
}
export function parseInputs(value: unknown): Inputs {
  const input = object(value);
  if (!input["build"] || !input["play"] || !Array.isArray(input["grants"]))
    throw new Error("The character export is incomplete.");
  if (new TextEncoder().encode(JSON.stringify(input)).length > maxRequestBytes)
    throw new Error("The character inputs exceed the import limit.");
  return input as unknown as Inputs;
}

// Saved state and local edits can list the same object keys in different
// orders (the worker uses Go field order), so compare values, not key order.
export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a, sortedKeys) === JSON.stringify(b, sortedKeys);
}
/** A JSON replacer that writes the same value the same way, whatever its key order. */
export function sortedKeys(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
}
