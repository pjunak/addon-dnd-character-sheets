import { spellSourceLabel } from "./character-spells.js";
import type { Inputs, PlayCommand, Projection, Reference, Sheet } from "./character-model.js";
import { carryingLoad, setCoinWeight, weightText } from "./character-inventory.js";
import type { CatalogRecord } from "./character-client.js";
import { abilities, object, rows, strings, text, catalogRecord } from "./character-client.js";
import { abilityNames, builderLabel, translator } from "./character-locale.js";
import { termLabel } from "./character-feedback.js";
import {
  el,
  human,
  uiIcon,
  label,
  numberInput,
  panel,
  plainDescription,
  prose,
  rule,
  signed,
  styled,
} from "./character-ui.js";
import { rulesTarget } from "./character-rule-notes.js";
import { displayedMark, explainedMark, marked } from "./character-marks.js";

export interface SheetView {
  locale: string;
  /** The host record's name, which the sheet shows instead of the host. */
  name: string;
  input: Inputs;
  projection: Projection | undefined;
  catalogs: Map<string, CatalogRecord[]>;
  editing: boolean;
  canPlay: boolean;
  canEditHP: boolean;
  canEditInspiration: boolean;
  canEditQuickUse: boolean;
  canEditStorage: boolean;
  canEditPlacement: boolean;
  canEditHands: boolean;
  hands: Record<string, unknown>;
  storage: Record<string, unknown>;
  quickUse: Record<string, unknown>;
  equipment: Record<string, unknown>;
  canEditConditions: boolean;
  conditions: Record<string, unknown>;
  change(): void;
  refresh(): void;
  addItem(): void;
  act(change: PlayCommand): Promise<void>;
}
// The host leaves the name to the sheet. It leads each tab's top row in at most
// two lines, sized by its longest line: its longest word or half the name.
export function characterName(view: Pick<SheetView, "name">): HTMLElement {
  const node = styled("div", "dnd-sheet-name", view.name),
    words = view.name.split(/\s+/).map((word) => word.length);
  node.style.setProperty(
    "--name-chars",
    String(Math.max(...words, Math.ceil(view.name.length / 2))),
  );
  node.title = view.name;
  return node;
}
// A value with its saved explanation; a value temporary effects change also
// shows its tone and lists the causes in that explanation. A rule that names a
// record (a skill beside its total) is a label, so only the value is marked.
export function savedRule(
  projection: Projection | undefined,
  name: string,
  path?: string,
  reference?: Reference,
): HTMLElement {
  const explanation = path ? projection?.explanations[path] : undefined,
    mark = path && !reference ? displayedMark(projection, path) : undefined,
    locale = document.documentElement.lang || "en";
  const node = rule(
    name,
    reference,
    mark ? explainedMark(explanation, mark, locale) : explanation,
    undefined,
    projection,
  );
  return marked(node, mark, locale);
}
export function sizeDetails(view: Pick<SheetView, "locale" | "projection">): HTMLElement {
  const t = translator(view.locale),
    size = object(view.projection?.sheet["derived"])["size"];
  return savedRule(
    view.projection,
    typeof size === "string" ? t(size) : t("Needs a choice"),
    "derived.size",
  );
}
export function featDetails(
  projection: Projection | undefined,
  locale: string,
): HTMLElement | undefined {
  const feats = rows(projection?.sheet["feats"]);
  if (!feats.length) return undefined;
  const t = translator(locale),
    root = panel(t("Feats"));
  root.className = "dse-section";
  for (const feat of feats) {
    const id = String(feat["id"]),
      reference = { kind: "feat", id };
    const evidence = projection?.evidence.find(
      (row) => row.reference.kind === reference.kind && row.reference.id === id,
    );
    const name = text(feat["name"], evidence?.name ?? id),
      count = Number(feat["count"] ?? 1);
    const heading = count > 1 ? name + " × " + count : name;
    root.append(
      el(
        "details",
        el("summary", savedRule(projection, heading, undefined, reference)),
        prose(evidence?.summary ?? ""),
      ),
    );
  }
  return root;
}
/** An active magic item with the record text that says what it does. */
export interface ItemProperty {
  itemId: string;
  name: string;
  reference?: Reference;
  /** Plain words, for short places. */
  text: string;
  /** The record's Markdown, for the item's own panel. */
  markdown: string;
}
// The Engine lists the active items, so the sheet never decides which ones
// count. Their text comes from the loaded catalog, or from saved evidence.
export function itemProperties(
  projection: Projection | undefined,
  catalogs?: ReadonlyMap<string, CatalogRecord[]>,
): ItemProperty[] {
  return rows(projection?.sheet["activeItems"]).map((item) => {
    const ref = object(item["ref"]),
      kind = text(ref["kind"]),
      id = text(ref["id"]);
    const reference = kind && id ? { kind, id } : undefined,
      record = reference ? catalogRecord(catalogs?.get(kind), id)?.value : undefined,
      evidence = reference
        ? projection?.evidence.find((row) => row.reference.kind === kind && row.reference.id === id)
        : undefined;
    const body = [record?.["description"], record?.["text"], record?.["summary"], evidence?.summary]
      .map((value) => text(value))
      .find(Boolean);
    return {
      itemId: text(item["itemId"]),
      name: text(item["name"]) || text(record?.["name"]) || evidence?.name || id,
      ...(reference ? { reference } : {}),
      text: plainDescription(body),
      markdown: body ?? "",
    };
  });
}
/** What each active magic item does, in its own panel beside the feats. */
export function itemPropertyDetails(
  projection: Projection | undefined,
  locale: string,
  catalogs?: ReadonlyMap<string, CatalogRecord[]>,
): HTMLElement | undefined {
  const items = itemProperties(projection, catalogs);
  if (!items.length) return undefined;
  const root = panel(translator(locale)("Item properties"));
  root.className = "dse-section";
  for (const item of items)
    root.append(
      el(
        "details",
        el("summary", savedRule(projection, item.name, undefined, item.reference)),
        ...(item.markdown ? [prose(item.markdown)] : []),
      ),
    );
  return root;
}
export function recordName(
  view: Pick<SheetView, "catalogs" | "projection">,
  kind: string,
  id: string,
): string {
  return text(
    catalogRecord(view.catalogs.get(kind), id)?.value["name"],
    view.projection?.evidence.find(
      (source) => source.reference.kind === kind && source.reference.id === id,
    )?.name ?? id,
  );
}
export function abilityRail(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    sheet = view.projection?.sheet ?? ({} as Partial<Sheet>),
    rail = styled("div", "dse-cards");
  for (const ability of abilities) {
    const score = object(object(sheet["abilities"])[ability]),
      save = object(object(sheet["saves"])[ability]);
    const card = styled("section", "codex-surface dse-ability"),
      title = styled("div", "dse-ability-title");
    const dock = styled("span", "dse-dock-slot"),
      derived = object(sheet["derived"]);
    if (ability === "DEX")
      dock.append(
        styled(
          "span",
          "dse-dock",
          savedRule(
            view.projection,
            t("Init {0}", [signed(derived["initiative"])]),
            "derived.initiative",
          ),
          ...present(initiativeTag(view)),
        ),
      );
    if (ability === "WIS")
      dock.append(
        styled(
          "span",
          "dse-dock",
          savedRule(
            view.projection,
            t("Passive {0}", [human(derived["passivePerception"])]),
            "derived.passivePerception",
          ),
        ),
      );
    const proficiency = styled("span", "dse-dot dse-shield");
    proficiency.append(uiIcon(save["proficient"] === true ? "shield-filled" : "shield"));
    proficiency.dataset["proficient"] = String(save["proficient"] === true);
    proficiency.title = t("{0} — saving throw: {1}", [
      t(abilityNames[ability]!),
      t(save["proficient"] === true ? "Proficient" : "Untrained"),
    ]);
    proficiency.setAttribute("role", "img");
    proficiency.setAttribute("aria-label", proficiency.title);
    title.append(
      styled("span", "dse-ability-key", ability),
      styled("span", "dse-ability-name", t(abilityNames[ability]!)),
      dock,
      proficiency,
      savedRule(view.projection, signed(save["total"]), "saves." + ability + ".total"),
      ...present(rollTag(view.projection, view.locale, save, "save", { ability }, true)),
    );
    const tile = styled(
      "div",
      "dse-score",
      el(
        "strong",
        savedRule(view.projection, signed(score["mod"]), "abilities." + ability + ".mod"),
      ),
      styled(
        "span",
        "dse-number",
        savedRule(view.projection, human(score["score"]), "abilities." + ability + ".score"),
      ),
    );
    const details = styled("div", "dse-ability-details");
    for (const [index, caster] of rows(object(sheet["spellcasting"])["perClass"]).entries())
      if (caster["ability"] === ability) {
        card.classList.add("dse-caster");
        // Beside Init and Passive the chip reads "DC 13 · +5" so both fit one
        // line; the tooltip names the class and spells the numbers out.
        const { source, numbers } = castingDetails(view, caster, index, true),
          chip = styled("span", "dse-dock", numbers);
        chip.title =
          source +
          ": " +
          t("DC {0} · Attack {1}", [human(caster["saveDC"]), signed(caster["spellAttack"])]);
        dock.append(chip);
      }
    const skills = Object.entries(object(sheet["skills"])).filter(
      ([, raw]) => object(raw)["ability"] === ability,
    );
    for (const [id, raw] of skills) {
      const skill = object(raw),
        dot = styled("span", "dse-dot", skill["expertise"] ? "◆" : skill["proficient"] ? "●" : "○");
      dot.title = t(
        skill["expertise"] ? "Expertise" : skill["proficient"] ? "Proficient" : "Untrained",
      );
      dot.dataset["training"] = skill["expertise"]
        ? "expertise"
        : skill["proficient"]
          ? "proficient"
          : "none";
      const line = styled(
        "div",
        "dse-skill",
        dot,
        el(
          "span",
          savedRule(view.projection, t(label(id)), "skills." + id + ".total", {
            kind: "skill",
            id,
          }),
        ),
        styled(
          "strong",
          "dse-total",
          savedRule(view.projection, signed(skill["total"]), "skills." + id + ".total"),
          ...present(
            rollTag(
              view.projection,
              view.locale,
              skill,
              "check",
              {
                skill: id,
                ability: text(skill["ability"]),
              },
              true,
            ),
          ),
        ),
      );
      line.dataset["trained"] = String(skill["proficient"] === true || skill["expertise"] === true);
      details.append(line);
    }
    if (!skills.length) details.append(styled("span", "dse-empty", "—"));
    card.append(title, styled("div", "dse-ability-body", tile, details));
    rail.append(card);
  }
  return rail;
}
/** The class or grant that casts: "Paladin", "Magic Initiate · Sage · Level 1". */
export function casterSource(
  view: Pick<SheetView, "catalogs" | "locale" | "projection">,
  caster: Record<string, unknown>,
): string {
  return caster["source"]
    ? spellSourceLabel(caster["source"], view.locale, view.projection?.evidence)
    : recordName(view, "class", text(caster["classId"]));
}
// One caster's numbers as a single "DC 13 · Attack +5" line ("DC 13 · +5" when
// short), with the class or source that grants them for the caller to label it.
export function castingDetails(
  view: SheetView,
  caster: Record<string, unknown>,
  index: number,
  short = false,
): { source: string; numbers: HTMLElement } {
  const t = translator(view.locale),
    path = "spellcasting.perClass." + index;
  const source = casterSource(view, caster);
  const dot = el("span", "·");
  dot.setAttribute("aria-hidden", "true");
  const numbers = styled(
    "span",
    "dse-casting-numbers",
    savedRule(view.projection, t("DC {0}", [human(caster["saveDC"])]), path + ".saveDC"),
    dot,
    savedRule(
      view.projection,
      short ? signed(caster["spellAttack"]) : t("Attack {0}", [signed(caster["spellAttack"])]),
      path + ".spellAttack",
    ),
  );
  return { source, numbers };
}
export function currency(view: SheetView): HTMLElement {
  const coins = rulesTarget(styled("div", "dse-coins"), "currency");
  for (const coin of ["cp", "sp", "ep", "gp", "pp"]) {
    const value = view.input.play.currency[coin] ?? 0;
    const control = view.editing
      ? numberInput(
          value,
          (value) => {
            view.input.play.currency[coin] = value ?? 0;
            view.change();
          },
          0,
        )
      : el("span", value);
    control.className = "dse-number";
    control.setAttribute("aria-label", coin.toUpperCase());
    const entry = el("label", el("span", coin.toUpperCase()), control);
    entry.dataset["coin"] = coin;
    coins.append(entry);
  }
  return coins;
}
/**
 * Carried weight against capacity with a meter, in the frame its caller
 * gives; the Engine's breakdown shows on hover. Undefined without a
 * capacity.
 */
export function carriedWeight(
  view: SheetView,
  frame: (name: string, value: HTMLElement, unit: string) => HTMLElement,
): HTMLElement | undefined {
  const carrying = carryingLoad(view.projection);
  if (!carrying) return undefined;
  const t = translator(view.locale),
    number = new Intl.NumberFormat(view.locale, { maximumFractionDigits: 1 }),
    node = frame(
      t("Carrying"),
      savedRule(view.projection, number.format(carrying.load), "carrying"),
      t("/ {0} lb", [number.format(carrying.capacity)]),
    ),
    meter = styled("span", "dsc-meter", el("span"));
  meter.style.setProperty("--fill", carrying.fill + "%");
  node.append(meter);
  if (carrying.over) node.dataset["state"] = "over";
  if (carrying.unknown)
    node.title = t("Items without a known weight are not counted: {0}", [carrying.unknown]);
  return node;
}
/** Coins count toward carried weight unless this is turned off. */
export function coinWeightToggle(view: SheetView): HTMLElement | undefined {
  const t = translator(view.locale),
    carrying = object(view.projection?.sheet["carrying"]);
  if (!Object.keys(carrying).length) return undefined;
  const counted = carrying["coinWeight"] !== false,
    box = el("input");
  box.type = "checkbox";
  box.checked = counted;
  box.disabled = !view.editing;
  box.dataset["focusKey"] = "currency/coin-weight";
  box.addEventListener("change", () => {
    setCoinWeight(view.input, box.checked);
    view.change();
    view.refresh();
  });
  return styled(
    "label",
    "dsc-coin-weight",
    box,
    counted
      ? t("Count coin weight ({0})", [weightText(carrying["coinsLb"], view.locale)])
      : t("Count coin weight"),
  );
}
/** Reached class table values (Rage Damage, Martial Arts, …) as label/value pairs. */
export function classValueRows(projection: Projection | undefined): [string, string][] {
  return rows(projection?.sheet["classValues"]).map((row) => [
    text(row["name"], String(row["key"])),
    typeof row["value"] === "number" ? signed(row["value"]) : human(row["value"]),
  ]);
}
/** Save DCs features set for their own effects (a Monk's Focus) as label/value pairs. */
export function featureDCRows(
  projection: Projection | undefined,
  locale: string,
): [string, string][] {
  const t = translator(locale);
  return rows(projection?.sheet["saveDCs"]).map((row) => [
    text(row["name"]),
    t("DC {0}", [human(row["value"])]),
  ]);
}
const movementModes = [
  ["flySpeed", "Fly {0}"],
  ["swimSpeed", "Swim {0}"],
  ["climbSpeed", "Climb {0}"],
  ["burrowSpeed", "Burrow {0}"],
] as const;
/** Special movement beside Speed ("Fly 60 · Swim 30"), when the Engine reports any. */
export function movementDetails(
  projection: Projection | undefined,
  locale: string,
): HTMLElement | undefined {
  const t = translator(locale),
    sheet = projection?.sheet ?? ({} as Partial<Sheet>),
    root = styled("small", "dnd-movement");
  for (const [key, template] of movementModes)
    if (Number(sheet[key] ?? 0) > 0) {
      if (root.childElementCount) root.append(" · ");
      root.append(savedRule(projection, t(template, [human(sheet[key])]), key));
    }
  return root.childElementCount ? root : undefined;
}
/** A small mark on a roll the character has Advantage on. */
/** An optional node as a list, for spreading into element children. */
export const present = (node: HTMLElement | undefined): HTMLElement[] => (node ? [node] : []);
export function initiativeTag(
  view: Pick<SheetView, "locale" | "projection">,
): HTMLElement | undefined {
  const sheet = view.projection?.sheet ?? ({} as Partial<Sheet>);
  return rollTag(
    view.projection,
    view.locale,
    { advantage: sheet["initiativeAdvantage"], disadvantage: sheet["initiativeDisadvantage"] },
    "initiative",
  );
}
/** Damage types or conditions in the UI language: "Ohnivé, Jedové". */
export function defenseNames(value: unknown, locale: string): string {
  const t = translator(locale);
  return strings(value)
    .map((id) => t(label(id)))
    .join(", ");
}
/**
 * The rolls features and gear give Advantage on, situational ones with their
 * condition, each followed by the sources that give it: "Death saves · Resilience".
 */
// Conditions show their own effects in the status row, so they are left out here.
export function advantageNames(
  projection: Projection | undefined,
  locale: string,
  mode: "advantage" | "disadvantage" = "advantage",
): string[] {
  const t = translator(locale),
    sources = new Map<string, string[]>();
  for (const entry of rows(projection?.sheet["advantages"])) {
    if (
      text(entry["mode"], "advantage") !== mode ||
      object(entry["source"])["type"] === "condition"
    )
      continue;
    const scope = [
      ...strings(entry["abilities"]),
      ...strings(entry["skills"]).map((skill) => t(label(skill))),
    ].join(", ");
    const roll =
      entry["on"] === "save"
        ? scope
          ? t("{0} saves", [scope])
          : t("All saves")
        : entry["on"] === "check"
          ? scope
            ? t("{0} checks", [scope])
            : t("All checks")
          : entry["on"] === "attack"
            ? t("Attack rolls")
            : entry["on"] === "initiative"
              ? t("Initiative")
              : entry["on"] === "concentration"
                ? t("Concentration")
                : t("Death saves");
    const name = entry["when"] ? t("{0} ({1})", [roll, text(entry["when"])]) : roll,
      named = sources.get(name) ?? [],
      source = text(entry["name"]);
    if (source && !named.includes(source)) named.push(source);
    sources.set(name, named);
  }
  return [...sources].map(([name, named]) =>
    named.length ? t("{0} · {1}", [name, named.join(", ")]) : name,
  );
}
/**
 * The ADV or DIS tag for a roll the Engine marked, titled with the sources
 * behind it. The Engine already cancelled opposite marks; this only names them.
 */
export function rollTag(
  projection: Projection | undefined,
  locale: string,
  marks: Record<string, unknown>,
  on: string,
  target: { ability?: string; skill?: string } = {},
  quietConditions = false,
): HTMLElement | undefined {
  const mode =
    marks["advantage"] === true
      ? "advantage"
      : marks["disadvantage"] === true
        ? "disadvantage"
        : "";
  if (!mode) return undefined;
  const t = translator(locale),
    sources = rows(projection?.sheet["advantages"]).filter((entry) => {
      if (entry["when"] || text(entry["mode"], "advantage") !== mode || entry["on"] !== on)
        return false;
      const abilities = strings(entry["abilities"]),
        skills = strings(entry["skills"]);
      if (!target.ability && !target.skill) return true;
      if (target.skill)
        return (
          skills.includes(target.skill) ||
          abilities.includes(target.ability ?? "") ||
          skills.length + abilities.length === 0
        );
      return abilities.length === 0 || abilities.includes(target.ability!);
    });
  const tag = styled("span", "dse-roll-tag", t(mode === "advantage" ? "ADV" : "DIS"));
  tag.dataset["mode"] = mode;
  // A mark only conditions cause can wait until its condition is hovered.
  if (
    quietConditions &&
    sources.length &&
    sources.every((entry) => object(entry["source"])["type"] === "condition")
  )
    tag.classList.add("is-quiet");
  tag.dataset["rollSources"] = sources
    .map(
      (entry) => text(object(entry["source"])["type"]) + ":" + text(object(entry["source"])["id"]),
    )
    .join(" ");
  tag.title = t(mode === "advantage" ? "Advantage: {0}" : "Disadvantage: {0}", [
    [...new Set(sources.map((entry) => text(entry["name"])))].join(", "),
  ]);
  tag.setAttribute("aria-label", tag.title);
  return tag;
}
/** Class choices whose picks have no feature of their own (Divine Order, Wild Shape forms). */
export function selectionEntries(
  projection: Projection | undefined,
  locale: string,
): { name: string; values: { name: string; reference?: Reference }[] }[] {
  return rows(projection?.sheet["selections"]).map((row) => ({
    name: builderLabel(row, locale, text(row["id"])),
    values: rows(row["values"]).map((value) => ({
      name: text(value["label"], text(value["id"])),
      ...(value["kind"] ? { reference: { kind: text(value["kind"]), id: text(value["id"]) } } : {}),
    })),
  }));
}
/**
 * The resources the sheet shows. An item that is owned but not active keeps its
 * uses so rests still restore them; they stay hidden until the item is active.
 */
export function playResources(projection: Projection | undefined): Record<string, unknown>[] {
  return rows(projection?.sheet["resources"]).filter((resource) => resource["active"] !== false);
}
/**
 * Who a resource belongs to when its name alone does not say: the acquisition
 * that granted it, or the magic item whose uses these are. "" otherwise.
 */
export function resourceSource(
  resource: Record<string, unknown>,
  locale: string,
  evidence?: Projection["evidence"],
): string {
  const source = object(resource["source"]);
  if (!source["acquisition"] && source["type"] !== "item") return "";
  const name = spellSourceLabel(source, locale, evidence);
  return name === text(resource["name"]) ? "" : name;
}

export function senseDetails(projection: Projection | undefined, locale: string): HTMLElement {
  const t = translator(locale),
    senses = rulesTarget(panel(t("Senses")), "senses");
  for (const [key, value] of Object.entries(object(projection?.sheet["senses"]))) {
    const path = "senses." + key,
      explanation = projection?.explanations[path];
    senses.append(
      el(
        "p",
        savedRule(projection, t(label(key)), path),
        ": ",
        human(value),
        " ",
        explanation?.unit ?? "",
      ),
    );
    for (const term of explanation?.terms ?? [])
      if (term.status)
        senses.append(
          el(
            "p",
            termLabel(term, locale),
            " · ",
            t(term.status === "applied" ? "Active" : "Inactive"),
          ),
        );
  }
  if (senses.children.length === 1) senses.append(el("p", t("No additional senses.")));
  return senses;
}
