import type { SheetView } from "./character-sheet.js";
import { displayedMark, marked } from "./character-marks.js";
import {
  abilityRail,
  initiativeTag,
  present,
  rollTag,
  advantageNames,
  defenseNames,
  casterSource,
  castingDetails,
  carriedWeight,
  characterName,
  classValueRows,
  coinWeightToggle,
  currency,
  featureDCRows,
  itemProperties,
  movementDetails,
  playResources,
  recordName,
  resourceSource,
  savedRule,
  selectionEntries,
  sizeDetails,
} from "./character-sheet.js";
import { abilities, object, rows, strings, text } from "./character-client.js";
import { gearNote } from "./character-magic-gear.js";
import type {
  Ammunition,
  Attack,
  Derived,
  Hand,
  HandsGuidance,
  Item,
  Recharge,
  Reference,
  Resource,
  Sheet,
  Source,
} from "./character-model.js";
import {
  assignBodyPlacement,
  equipmentReason,
  moveEquipment,
  stowAndUnattune,
} from "./character-inventory.js";
import { bodyPlacementLabel } from "./character-placement.js";
import { handControls } from "./character-hands.js";
import { quickUse } from "./character-quick-use.js";
import { packWeight } from "./character-backpack.js";
import { attuneControl, pinStar } from "./character-item-editor.js";
import {
  bodyPlaces,
  isHand,
  placeOptions,
  usesAttunement,
  wearOptions,
  wearTarget,
  wornRows,
  type WearOption,
} from "./character-worn.js";
import { conditionName, grantedConditions } from "./character-conditions.js";
import { parseHpEntry } from "./character-hp.js";
import { abilityNames, translator } from "./character-locale.js";
import { proficiencyGroups } from "./character-proficiencies.js";
import { rulesTarget } from "./character-rule-notes.js";
import type { UIIconName } from "./codex/ui-controls.js";
import { slotLabel } from "./character-spells.js";
import {
  button,
  el,
  human,
  label,
  numberInput,
  panel,
  plainDescription,
  prose,
  quiet,
  rule,
  select,
  signed,
  styled,
  uiIcon,
} from "./character-ui.js";

// Editors that open as floating windows from the Compact tabs.
export interface CompactActions {
  backpack: (container?: string) => void;
  figure: () => void;
  rest: (kind: "short" | "long") => void;
  prepare: () => void;
}

export function compactNavigation(nav: HTMLElement): void {
  const tabIcons: Readonly<Record<string, UIIconName>> = {
    sheet: "characters",
    combat: "weapon",
    equipment: "gear",
    spells: "spell",
    builder: "anvil",
    tools: "settings",
  };
  for (const control of nav.querySelectorAll("button")) {
    const iconName = tabIcons[control.id.replace("dnd-tab-", "")] ?? "characters";
    control.prepend(uiIcon(iconName, "dsc-tab-icon"));
  }
}

// A roll mark sits after the value of its cell.
function withTag(target: HTMLElement, tag: HTMLElement | undefined): HTMLElement {
  if (tag) target.querySelector(".dsc-cell-value")?.append(tag);
  return target;
}

// Buttons that open a floating window carry the window mark.
function opens(control: HTMLButtonElement): HTMLButtonElement {
  control.append(uiIcon("expand", "dsc-opens"));
  return control;
}

function cell(label: string, value: Node, stat: string, unit?: string): HTMLElement {
  const node = styled(
    "div",
    "dsc-cell",
    styled("span", "dsc-stat-label", label),
    styled("strong", "dsc-cell-value", value, ...(unit ? [el("small", unit)] : [])),
  );
  node.dataset["stat"] = stat;
  return node;
}

function derivedCell(view: SheetView, name: string, key: keyof Derived, sign = false): HTMLElement {
  const derived = object(view.projection?.sheet.derived);
  return cell(
    translator(view.locale)(name),
    savedRule(view.projection, sign ? signed(derived[key]) : human(derived[key]), "derived." + key),
    key,
    view.projection?.explanations["derived." + key]?.unit,
  );
}

function hitPoints(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    derived = object(view.projection?.sheet.derived),
    maximum = derived.maxHp ?? 0;
  const hp = styled("div", "dsc-health");
  const current = el("input");
  current.type = "text";
  current.autocomplete = "off";
  current.enterKeyHint = "done";
  current.className = "dsc-hp-input";
  current.value = String(view.input.play.hp);
  current.disabled = !view.canEditHP;
  current.setAttribute("aria-label", t("Current HP"));
  current.dataset["focusKey"] = "vitals/current-hp";
  const hint = styled(
    "span",
    "dsc-hp-hint",
    t("Type −7 for damage, +5 to heal or a number to set hit points, then press Enter."),
  );
  hint.id = "dsc-hp-hint-" + crypto.randomUUID();
  current.setAttribute("aria-describedby", hint.id);
  const bar = styled("div", "dsc-health-track", el("span"));
  bar.setAttribute("role", "meter");
  bar.setAttribute("aria-label", t("Current health"));
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", String(maximum));
  const paint = (): void => {
    const value = view.input.play.hp,
      ratio = maximum > 0 ? Math.max(0, Math.min(1, value / maximum)) : 0;
    bar.style.setProperty("--health", ratio * 100 + "%");
    bar.dataset["health"] = ratio > 0.5 ? "high" : ratio > 0.25 ? "medium" : "low";
    bar.setAttribute("aria-valuenow", String(value));
  };
  paint();
  const setHp = (amount: number): boolean => {
    if (maximum > 0 && amount > maximum) {
      current.setCustomValidity(t("Hit points cannot exceed {0}.", [maximum]));
      current.reportValidity();
      return false;
    }
    current.setCustomValidity("");
    if (amount !== view.input.play.hp) {
      view.input.play.hp = amount;
      view.change();
      paint();
    }
    return true;
  };
  // A plain number edits HP directly as before; damage and healing go through
  // the rules so temporary HP and bounds are applied there.
  let committed = false;
  current.addEventListener("input", () => {
    committed = false;
    current.setCustomValidity("");
    const entry = parseHpEntry(current.value);
    if (entry && !entry.instruction) setHp(entry.amount);
  });
  const commit = (): void => {
    if (committed) return;
    committed = true;
    const entry = parseHpEntry(current.value);
    if (entry?.kind === "set") {
      if (!setHp(entry.amount)) return;
    } else if (entry && entry.amount > 0 && view.canPlay)
      void view.act({ operation: entry.kind, amount: entry.amount });
    current.setCustomValidity("");
    current.value = String(view.input.play.hp);
  };
  current.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    committed = false;
    commit();
  });
  current.addEventListener("change", commit);
  const temporary = numberInput(
    view.input.play.temporaryHp,
    (value) => {
      view.input.play.temporaryHp = value ?? 0;
      view.change();
    },
    0,
  );
  temporary.className = "dsc-temp-input";
  temporary.disabled = !view.canPlay;
  temporary.setAttribute("aria-label", t("Temporary HP"));
  temporary.dataset["focusKey"] = "vitals/temporary-hp";
  hp.append(
    styled("span", "dsc-stat-label", t("Hit points"), hint),
    styled(
      "div",
      "dsc-hp-values",
      current,
      el("span", "/"),
      savedRule(view.projection, human(derived.maxHp), "derived.maxHp"),
      styled("label", "dsc-temp", "+", temporary, t("temp")),
    ),
    bar,
  );
  return hp;
}

function inspiration(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    root = styled("label", "dsc-cell dsc-inspiration"),
    toggle = el("input");
  toggle.type = "checkbox";
  toggle.checked = view.input.play.inspiration === true;
  toggle.disabled = !view.canEditInspiration;
  toggle.setAttribute("aria-label", t("Inspiration"));
  toggle.dataset["focusKey"] = "vitals/inspiration";
  toggle.addEventListener("change", () => {
    view.input.play.inspiration = toggle.checked;
    view.change();
    view.refresh();
  });
  const active = view.input.play.inspiration === true;
  const star = uiIcon(active ? "star-filled" : "star", "dsc-star");
  root.append(toggle, styled("span", "dsc-stat-label", t("Inspiration")), star);
  return root;
}

// Concentration leads the status line: the spell, the save DC after damage with
// Kept and End, or the condition that has already ended it.
export function concentrationChip(view: SheetView): HTMLElement | undefined {
  const t = translator(view.locale),
    concentration = object(view.projection?.sheet.concentration),
    ref = text(concentration.ref);
  if (!ref) return undefined;
  const name = text(concentration.name, ref),
    chip = styled(
      "span",
      "dsc-chip dsc-concentration",
      uiIcon("concentration", "dsc-chip-icon"),
      rule(name, { kind: "spell", id: ref }, undefined, undefined, view.projection),
    ),
    endedBy = text(concentration.endedBy),
    dc = concentration.saveDC;
  chip.title = t("Concentrating on {0}", [name]);
  if (endedBy) {
    chip.dataset["state"] = "inactive";
    chip.title = t("{0} ended concentration on {1}.", [endedBy, name]);
  } else if (typeof dc === "number") {
    const save = styled("b", "dsc-concentration-save", t("DC {0}", [dc]));
    const savedMark = displayedMark(view.projection, "concentrationSaveBonus");
    save.title = t("{0} save {1} keeps concentration on {2}.", [
      t(abilityNames[text(concentration.saveAbility)] ?? ""),
      signed(concentration.saveBonus),
      name,
    ]);
    const kept = button(
      "",
      () => view.act({ operation: "keep-concentration" }),
      !view.canPlay,
      "concentration/keep",
    );
    kept.append(uiIcon("check"));
    kept.className = "dsc-glyph";
    kept.setAttribute("aria-label", t("Kept concentration on {0}", [name]));
    chip.append(marked(save, savedMark, view.locale), kept);
  }
  const end = button(
    "",
    () => view.act({ operation: "end-concentration" }),
    !view.canPlay,
    "concentration/end",
  );
  end.append(uiIcon("close"));
  end.className = "dsc-glyph";
  end.setAttribute("aria-label", t("End concentration on {0}", [name]));
  chip.append(end);
  return chip;
}

// Conditions appear once, here, with the separate d20 adjustment and rests.
function statusRow(
  view: SheetView,
  rest?: (kind: "short" | "long") => void,
): HTMLElement | undefined {
  const t = translator(view.locale),
    root = rulesTarget(styled("div", "dsc-status"), "conditions"),
    saved = rows(view.projection?.sheet.conditions),
    options = rows(view.conditions.options);
  root.setAttribute("aria-label", t("Conditions"));
  const concentration = concentrationChip(view);
  if (concentration) root.append(concentration);
  for (const condition of view.input.play.conditions ?? []) {
    const data = object(saved.find((row) => row.id === condition.id && row.granted !== true)),
      option = options.find((row) => row.id === condition.id),
      name = conditionName(
        Object.keys(data).length ? data : (option ?? {}),
        view.locale,
        condition.id,
      ),
      reference = object(data.reference);
    const chip = styled(
      "span",
      "dsc-chip dsc-condition",
      rule(
        name,
        reference.id ? { kind: "rule", id: reference.id } : undefined,
        undefined,
        text(data.summary) || undefined,
        view.projection,
      ),
    );
    chip.dataset["conditionId"] = condition.id;
    // Hovering or focusing a condition outlines the roll marks it causes.
    const link = (on: boolean): void => {
      for (const tag of chip
        .closest(".addon-dnd-character")
        ?.querySelectorAll<HTMLElement>(".dse-roll-tag") ?? [])
        if ((tag.dataset["rollSources"] ?? "").split(" ").includes("condition:" + condition.id))
          tag.classList.toggle("is-linked", on);
    };
    chip.addEventListener("pointerenter", () => link(true));
    chip.addEventListener("pointerleave", () => link(false));
    chip.addEventListener("focusin", () => link(true));
    chip.addEventListener("focusout", () => link(false));
    if (data.status === "immune") {
      chip.dataset["state"] = "inactive";
      chip.title = t("Immune: retained for tracking; its effects are inactive.");
    } else if (data.status === "unavailable") {
      chip.dataset["state"] = "inactive";
      chip.title = t(
        "This condition is unavailable in the current rules. Remove it or restore its source.",
      );
    } else if (data.terminal === true) {
      chip.dataset["state"] = "terminal";
      chip.title = t(
        "This condition has reached its terminal level. Resolve the outcome at the table.",
      );
    }
    const maximumLevel = option?.maximumLevel ?? 1;
    if (view.canEditConditions && maximumLevel > 1) {
      const step = (delta: number): void => {
        condition.level = Math.max(1, Math.min(maximumLevel, condition.level + delta));
        view.change();
        view.refresh();
      };
      const lower = button(
          "−",
          () => step(-1),
          condition.level <= 1,
          "conditions/" + condition.id + "/lower",
        ),
        raise = button(
          "+",
          () => step(1),
          condition.level >= maximumLevel,
          "conditions/" + condition.id + "/raise",
        );
      lower.className = raise.className = "dsc-glyph";
      lower.setAttribute("aria-label", t("Lower {0}", [name]));
      raise.setAttribute("aria-label", t("Raise {0}", [name]));
      const level = el("b", String(condition.level));
      level.setAttribute("aria-label", t("Level {0}", [condition.level]));
      chip.append(styled("span", "dsc-chip-stepper", lower, level, raise));
    } else if (condition.level > 1) chip.append(el("b", String(condition.level)));
    if (view.canEditConditions) {
      const remove = button(
        "×",
        () => {
          view.input.play.conditions = view.input.play.conditions!.filter(
            (value) => value.id !== condition.id,
          );
          view.change();
          view.refresh();
          root.ownerDocument
            .querySelector<HTMLElement>('[data-focus-key="conditions/add"]')
            ?.focus();
        },
        false,
        "conditions/" + condition.id + "/remove",
      );
      remove.className = "dsc-glyph";
      remove.setAttribute("aria-label", t("Remove {0}", [name]));
      chip.append(remove);
    }
    root.append(chip);
  }
  for (const condition of grantedConditions(view.projection, view.locale)) {
    const chip = styled(
      "span",
      "dsc-chip dsc-condition",
      rule(condition.name, undefined, undefined, condition.summary || undefined, view.projection),
    );
    chip.dataset["conditionId"] = condition.id;
    chip.dataset["granted"] = "";
    if (condition.immune) chip.dataset["state"] = "inactive";
    chip.title = [
      ...(condition.sources.length ? [t("Granted by {0}", [condition.sources.join(", ")])] : []),
      ...(condition.immune ? [t("Immune: retained for tracking; its effects are inactive.")] : []),
    ].join("\n");
    if (condition.level > 1) {
      const level = el("b", String(condition.level));
      level.setAttribute("aria-label", t("Level {0}", [condition.level]));
      chip.append(level);
    }
    root.append(chip);
  }
  const adjustment = object(view.projection?.sheet.conditionEffects).d20Adjustment;
  if (view.input.play.conditions?.length && typeof adjustment === "number" && adjustment !== 0) {
    const chip = styled(
      "span",
      "dsc-chip dsc-adjustment",
      rule(
        t("D20 roll adjustment: {0}", [signed(adjustment)]),
        undefined,
        view.projection?.explanations["conditionEffects.d20Adjustment"],
        undefined,
        view.projection,
      ),
    );
    chip.title = t(
      "Speed includes condition restrictions. Apply the D20 adjustment once to rolls; displayed bonuses and spell save DCs are unchanged.",
    );
    root.append(chip);
  }
  if (view.canEditConditions && view.conditions.available === true) {
    const available = options.filter(
      (option) =>
        option.canAdd === true &&
        !view.input.play.conditions?.some((value) => value.id === option.id),
    );
    if (available.length) {
      const add = select(
        "",
        available.map((option) => ({
          id: option.id,
          label: conditionName(option, view.locale, option.id),
        })),
        (id) => {
          if (!id || view.input.play.conditions?.some((value) => value.id === id)) return;
          view.input.play.conditions = [...(view.input.play.conditions ?? []), { id, level: 1 }];
          view.change();
          view.refresh();
        },
        t,
      );
      add.options[0]!.textContent = t("+ Condition");
      add.className = "dsc-add-condition";
      add.setAttribute("aria-label", t("Add condition"));
      add.dataset["focusKey"] = "conditions/add";
      root.append(add);
    }
  }
  if (rest) {
    root.append(styled("span", "dsc-spacer"));
    for (const kind of ["short", "long"] as const) {
      const action = button(
        t(kind === "short" ? "Short rest" : "Long rest"),
        () => rest(kind),
        !view.canPlay,
        "rest/" + kind,
      );
      root.append(action);
    }
  }
  return root.children.length ? root : undefined;
}

function compactVitals(
  view: SheetView,
  combat: boolean,
  rest?: (kind: "short" | "long") => void,
): HTMLElement {
  const t = translator(view.locale),
    root = rulesTarget(styled("section", "dsc-bar"), "hp", "temporaryHp"),
    values = styled("div", "dsc-vitals");
  root.setAttribute("aria-label", t("Core character values"));
  const speed = derivedCell(view, "Speed", "speed"),
    movement = movementDetails(view.projection, view.locale);
  if (movement) speed.append(movement);
  values.append(
    characterName(view),
    hitPoints(view),
    derivedCell(view, "AC", "armorClass"),
    speed,
    ...(combat
      ? [withTag(derivedCell(view, "Init", "initiative", true), initiativeTag(view))]
      : []),
    derivedCell(view, "Prof", "proficiencyBonus", true),
    inspiration(view),
  );
  root.append(values);
  const status = statusRow(view, rest);
  if (status) root.append(status);
  return root;
}

/** What a recharge step gives back, as shown after the rest: "", " ½", " +1d6+1". */
function rechargeAmount(amount: Recharge["amount"]): string {
  if (amount === "full") return "";
  if (amount === "halfLevel") return " ½";
  const given =
    typeof amount === "number"
      ? String(amount)
      : "roll" in amount
        ? amount.roll
        : amount.abilityMod;
  return given && " +" + given;
}

function rechargeTag(resource: Resource, locale: string): HTMLElement | undefined {
  const t = translator(locale),
    steps = resource.recharge;
  if (!steps.length) return undefined;
  const when = (on: unknown, short: string, long: string, dawn: string): string =>
      t(on === "dawn" ? dawn : on === "long" ? long : short),
    tag = styled(
      "span",
      "dsc-recharge",
      steps
        .map((step) => when(step.on, "SR", "LR", "Dawn") + rechargeAmount(step.amount))
        .join(" · "),
    );
  tag.title = steps
    .map((step) => {
      const amount = rechargeAmount(step.amount);
      return (
        when(step.on, "Short rest", "Long rest", "Returns at dawn") + (amount ? ":" + amount : "")
      );
    })
    .join(" · ");
  return tag;
}

// Spent uses are authored play state; pips show what remains.
function usesControl(view: SheetView, resource: Resource, name: string): HTMLElement {
  const t = translator(view.locale),
    key = resource.key,
    maximum = Math.max(0, resource.max),
    spent = Math.min(maximum, Math.max(0, view.input.play.resourceUses[key] ?? 0)),
    remaining = maximum - spent;
  const set = (next: number): void => {
    view.input.play.resourceUses[key] = maximum - Math.max(0, Math.min(maximum, next));
    view.change();
    view.refresh();
  };
  if (maximum <= 12) {
    const group = styled("span", "dsc-pips");
    // Spell slots and hit dice are round; feature uses such as Channel Divinity are diamonds.
    group.dataset["shape"] = ["slot", "hitdice"].includes(resource.kind) ? "round" : "diamond";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", t("{0}: {1} of {2} left", [name, remaining, maximum]));
    for (let index = 0; index < maximum; index++) {
      const pip = button(
        "",
        () => set(index < remaining ? index : index + 1),
        !view.editing,
        "uses/" + key + "/" + index,
      );
      pip.className = "dsc-pip";
      pip.setAttribute("aria-label", t("{0} use {1}", [name, index + 1]));
      pip.setAttribute("aria-pressed", String(index < remaining));
      group.append(pip);
    }
    return group;
  }
  const pool = styled("span", "dsc-pool"),
    track = styled("span", "dsc-pool-track", el("span"));
  track.style.setProperty("--fill", (maximum ? (remaining / maximum) * 100 : 0) + "%");
  pool.append(track);
  for (const delta of maximum >= 10 ? [-1, -5, 1] : [-1, 1]) {
    const step = button(
      delta > 0 ? "+" + delta : "−" + -delta,
      () => set(remaining + delta),
      !view.editing || (delta < 0 ? remaining + delta < 0 : remaining >= maximum),
      "uses/" + key + "/" + delta,
    );
    step.setAttribute(
      "aria-label",
      delta < 0 ? t("Spend {0} from {1}", [-delta, name]) : t("Restore {0} to {1}", [delta, name]),
    );
    pool.append(step);
  }
  return pool;
}

function limitedUses(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    sheet = view.projection?.sheet ?? ({} as Partial<Sheet>),
    root = rulesTarget(panel(t("Limited uses")), "resources"),
    list = styled("div", "dsc-uses");
  root.classList.add("dsc-uses-panel");
  for (const [name, value] of [
    ...classValueRows(view.projection),
    ...featureDCRows(view.projection, view.locale),
  ])
    list.append(
      styled(
        "div",
        "dsc-use",
        styled("span", "dsc-use-name", name),
        styled("span", "dsc-use-value", value),
      ),
    );
  for (const resource of playResources(view.projection)) {
    const key = resource.key,
      name = resource.name,
      maximum = Math.max(0, resource.max),
      spent = Math.min(maximum, Math.max(0, view.input.play.resourceUses[key] ?? 0));
    const label = styled(
      "span",
      "dsc-use-name",
      savedRule(view.projection, name, "resources." + key + ".remaining"),
    );
    const recharge = rechargeTag(resource, view.locale);
    if (recharge) label.append(recharge);
    const source = resourceSource(resource, view.locale, view.projection?.evidence);
    if (source) label.append(el("small", source));
    const row = styled(
      "div",
      "dsc-use",
      label,
      usesControl(view, resource, name),
      styled("span", "dsc-use-count", maximum - spent + " / " + maximum),
    );
    row.dataset["resource"] = key;
    list.append(row);
  }
  root.append(list);
  for (const activation of rows(sheet.activations)) {
    const key = activation.key,
      name = activation.name;
    root.append(
      button(
        t("{0} {1}", [t(view.input.play.activeFeatures[key] ? "End" : "Activate"), name]),
        () =>
          view.act({
            operation: "toggle-feature",
            key,
            enabled: !view.input.play.activeFeatures[key],
          }),
        !view.canPlay,
      ),
    );
  }
  if (!list.children.length && root.children.length === 2)
    root.append(el("p", t("No resources yet.")));
  return root;
}

function combatAbilities(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    sheet = view.projection?.sheet ?? ({} as Partial<Sheet>),
    root = styled("div", "dsc-combat-abilities");
  root.setAttribute("aria-label", t("Ability modifiers and saving throws"));
  for (const ability of abilities) {
    const score = object(object(sheet.abilities)[ability]),
      save = object(object(sheet.saves)[ability]);
    const shield = styled("span", "dse-dot dse-shield");
    shield.dataset["proficient"] = String(save.proficient === true);
    shield.setAttribute("role", "img");
    shield.setAttribute(
      "aria-label",
      t("{0} — saving throw: {1}", [
        t(abilityNames[ability]!),
        t(save.proficient ? "Proficient" : "Untrained"),
      ]),
    );
    shield.append(uiIcon(save.proficient ? "shield-filled" : "shield"));
    root.append(
      styled(
        "section",
        "dsc-combat-ability",
        el("small", ability),
        el(
          "strong",
          savedRule(view.projection, signed(score.mod), "abilities." + ability + ".mod"),
        ),
        styled(
          "span",
          "dsc-save",
          shield,
          savedRule(view.projection, signed(save.total), "saves." + ability + ".total"),
          ...present(rollTag(view.projection, view.locale, save, "save", { ability })),
        ),
      ),
    );
  }
  return root;
}

// Reach for melee attacks and normal / long range for ranged and thrown ones,
// in the ruleset's distance unit; a thrown melee weapon shows both.
function attackRange(view: SheetView, weapon: Attack, path: string): HTMLElement {
  const t = translator(view.locale),
    distance = object(weapon.range),
    cell = el("td");
  const value = (shown: string, key: string): HTMLElement => {
    const unit = view.projection?.explanations[path + "." + key]?.unit;
    return savedRule(view.projection, unit ? shown + " " + unit : shown, path + "." + key);
  };
  if (typeof weapon.reach === "number") cell.append(value(String(weapon.reach), "reach"));
  if (typeof distance.normal === "number") {
    const range = value(`${human(distance.normal)} / ${human(distance.long)}`, "range"),
      thrown = distance.thrown === true;
    if (cell.childElementCount) cell.append(el("small", thrown ? t("Thrown") + " " : "", range));
    else cell.append(range, ...(thrown ? [el("small", t("Thrown"))] : []));
  }
  return cell;
}

// Combat lists weapons as a table: name, to hit, damage (versatile beneath),
// range and mastery. Without reach or range from the Engine the column is left out.
function attackTable(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    root = panel(t("Attacks")),
    weapons = rows(view.projection?.sheet.weapons),
    ranged = weapons.some(
      (weapon) => typeof weapon.reach === "number" || object(weapon.range).normal !== undefined,
    );
  root.classList.add("dsc-attacks");
  if (!weapons.length) {
    root.append(styled("p", "dse-empty", t("No attacks yet.")));
    return root;
  }
  const body = el("tbody");
  weapons.forEach((weapon, index) => {
    // An unarmed strike comes from the ruleset and has no weapon record.
    const path = "weapons." + index,
      ref = text(weapon.ref),
      reference = ref ? { kind: "weapon", id: ref } : undefined,
      item = view.input.play.inventory.find((entry) => entry.id === weapon.itemId);
    const damage = el(
      "td",
      savedRule(view.projection, human(weapon.damage), path + ".damage"),
      " ",
      styled("span", "dsc-muted", t(label(weapon.damageType))),
    );
    if (weapon.versatileDamage)
      damage.append(
        el(
          "small",
          t("Versatile damage") + ": ",
          savedRule(view.projection, human(weapon.versatileDamage), path + ".versatileDamage"),
        ),
      );
    damage.append(...extraDamage(view, weapon.extraDamage));
    const mastery = el("td");
    if (weapon.mastery) {
      const tag = styled(
        "span",
        "dsc-tag",
        savedRule(view.projection, t(label(weapon.mastery)), undefined, reference),
      );
      tag.dataset["active"] = String(weapon.masteryActive === true);
      tag.title = t(weapon.masteryActive === true ? "Active" : "Inactive");
      mastery.append(tag);
    }
    body.append(
      el(
        "tr",
        el(
          "th",
          savedRule(view.projection, weapon.name, undefined, reference ?? featureReference(weapon)),
          ...(item && item.quantity > 1 ? [el("small", " ×" + item.quantity)] : []),
          ...gearNote(view, item),
          ...(typeof weapon.criticalRange === "number"
            ? [styled("small", "dsc-crit", t("Crit {0}–20", [weapon.criticalRange]))]
            : []),
        ),
        styled(
          "td",
          "dsc-hit",
          savedRule(view.projection, signed(weapon.attackBonus), path + ".attackBonus"),
          ...present(
            rollTag(
              view.projection,
              view.locale,
              {
                advantage: view.projection?.sheet.attackAdvantage,
                disadvantage: view.projection?.sheet.attackDisadvantage,
              },
              "attack",
            ),
          ),
        ),
        damage,
        ...(ranged ? [attackRange(view, weapon, path)] : []),
        mastery,
      ),
      ...rows(weapon.ammunition).map((stack) => ammunitionRow(view, weapon, stack, ranged)),
    );
  });
  const head = el(
    "tr",
    ...["Weapon", "To hit", "Damage", ...(ranged ? ["Range"] : []), "Mastery"].map((name) => {
      const cell = el("th", t(name));
      cell.scope = "col";
      return cell;
    }),
  );
  root.append(styled("table", "dsc-attack-table", el("thead", head), body));
  return root;
}

function extraDamage(view: SheetView, extras: Attack["extraDamage"]): HTMLElement[] {
  const t = translator(view.locale);
  return rows(extras).map((extra) =>
    el(
      "small",
      "+" + extra.damage + " " + t(label(extra.damageType)),
      ...(extra.when ? [" ", extra.when] : []),
    ),
  );
}

// A stack the weapon shoots, beneath its row: what is left, and only the numbers
// that differ from the weapon's own. Its menu is the item's.
function ammunitionRow(
  view: SheetView,
  weapon: Attack,
  stack: Ammunition,
  ranged: boolean,
): HTMLElement {
  const item = view.input.play.inventory.find((entry) => entry.id === stack.itemId),
    damage = el("td"),
    own = rows(weapon.extraDamage).length;
  if (stack.damage !== weapon.damage) damage.append(human(stack.damage));
  damage.append(...extraDamage(view, rows(stack.extraDamage).slice(own)));
  const row = styled(
    "tr",
    "dsc-ammunition",
    el(
      "th",
      savedRule(view.projection, stack.name, undefined, item?.reference),
      el("small", " ×" + stack.quantity),
      ...gearNote(view, item),
    ),
    styled(
      "td",
      "dsc-hit",
      stack.attackBonus === weapon.attackBonus ? "" : signed(stack.attackBonus),
    ),
    damage,
    ...(ranged ? [el("td")] : []),
    el("td"),
  );
  row.dataset["item"] = stack.itemId;
  return row;
}

// A feature attack (Psychic Blade) links to the feature that creates it.
function featureReference(weapon: Attack): Reference | undefined {
  const source = object(weapon.source);
  return weapon.featureAttack && text(source.id)
    ? { kind: text(source.type), id: text(source.id) }
    : undefined;
}

// "Paladin 2", "Oath of Devotion", "Human": where a feature comes from.
function featureSource(view: SheetView, source: Source): string {
  const id = source.id ?? "",
    name = id ? recordName(view, source.type, id) : "";
  return [name === id ? label(id) : name, source.level === undefined ? "" : String(source.level)]
    .filter(Boolean)
    .join(" ");
}

// Features and feats read as a grid of short entries; each name opens its full
// text. The card body is the record's authored excerpt (the compendium's
// frequently-needed facts), never the whole description.
function features(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    sheet = view.projection?.sheet ?? ({} as Partial<Sheet>),
    root = panel(t("Features and traits")),
    grid = styled("div", "dsc-feats");
  root.classList.add("dsc-features");
  const entry = (name: string, reference: Reference, source: string): HTMLElement => {
    const excerpt = text(
      view.projection?.evidence.find(
        (row) => row.reference.kind === reference.kind && row.reference.id === reference.id,
      )?.facts["excerpt"],
    );
    return styled(
      "div",
      "dsc-feat",
      styled(
        "div",
        "dsc-feat-head",
        savedRule(view.projection, name, undefined, reference),
        ...(source ? [el("small", source)] : []),
      ),
      ...(excerpt ? [el("p", plainDescription(excerpt))] : []),
    );
  };
  for (const feature of rows(sheet.features)) {
    const id = feature.id,
      count = feature.count ?? 1;
    grid.append(
      entry(
        text(feature.name, id) + (count > 1 ? " × " + count : ""),
        // A chosen subclass fills its class's slot row with kind "subclass".
        { kind: text(feature.kind) || "feature", id },
        featureSource(view, feature.source),
      ),
    );
  }
  for (const selection of selectionEntries(view.projection, view.locale))
    grid.append(
      styled(
        "div",
        "dsc-feat",
        styled("div", "dsc-feat-head", el("strong", selection.name)),
        el(
          "p",
          ...selection.values.flatMap((value, index) => [
            ...(index ? [", "] : []),
            value.reference
              ? savedRule(view.projection, value.name, undefined, value.reference)
              : value.name,
          ]),
        ),
      ),
    );
  for (const feat of rows(sheet.feats)) {
    const id = feat.id,
      count = feat.count;
    grid.append(
      entry(feat.name + (count > 1 ? " × " + count : ""), { kind: "feat", id }, t("Feat")),
    );
  }
  root.append(grid.children.length ? grid : el("p", t("None recorded")));
  const items = itemProperties(view.projection, view.catalogs);
  if (items.length) {
    const list = styled("div", "dsc-feats");
    for (const item of items)
      list.append(
        styled(
          "div",
          "dsc-feat",
          styled(
            "div",
            "dsc-feat-head",
            savedRule(view.projection, item.name, undefined, item.reference),
          ),
          ...(item.markdown ? [prose(item.markdown)] : []),
        ),
      );
    root.append(styled("h4", "dsc-feats-heading", t("Item properties")), list);
  }
  return root;
}

// Armor, weapon, tool and language training with senses and size as one list;
// saves and skills are already on the ability cards.
function training(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    sheet = view.projection?.sheet ?? ({} as Partial<Sheet>),
    root = rulesTarget(panel(t("Training and senses")), "senses"),
    list = styled("dl", "dsc-training");
  const row = (name: string, ...value: (Node | string)[]): HTMLElement => {
    const entry = el("dd", ...value);
    list.append(el("dt", name), entry);
    return entry;
  };
  const none = (key: string): HTMLElement => styled("span", "dsc-none", t(key));
  for (const group of proficiencyGroups(view.projection, view.locale))
    if (["armor", "weapons", "tools", "languages"].includes(group.id) && group.available)
      row(
        group.name,
        ...(group.entries.length
          ? group.entries.flatMap((entry, index) => [
              ...(index ? [", "] : []),
              entry.reference
                ? rule(entry.name, entry.reference, undefined, undefined, view.projection)
                : entry.name,
            ])
          : [none("None recorded")]),
      );
  const senses = Object.entries(object(sheet.senses));
  row(
    t("Senses"),
    ...(senses.length
      ? senses.flatMap(([key, value], index) => [
          ...(index ? [", "] : []),
          savedRule(
            view.projection,
            t(label(key)) +
              " " +
              human(value) +
              " " +
              (view.projection?.explanations["senses." + key]?.unit ?? ""),
            "senses." + key,
          ),
        ])
      : [none("No additional senses.")]),
  );
  if (Object.hasOwn(object(sheet.derived), "size"))
    row(t("Size"), sizeDetails(view)).classList.add("dsc-size");
  for (const key of ["resistances", "damageImmunities", "conditionImmunities"] as const) {
    const value = defenseNames(sheet[key], view.locale);
    if (value) row(t(label(key)), value);
  }
  const advantages = advantageNames(view.projection, view.locale),
    disadvantages = advantageNames(view.projection, view.locale, "disadvantage");
  if (advantages.length) row(t("Advantage"), advantages.join("; "));
  if (disadvantages.length) row(t("Disadvantage"), disadvantages.join("; "));
  if ((sheet.concentrationSaveBonus ?? 0) !== 0)
    row(
      t("Concentration"),
      savedRule(view.projection, signed(sheet.concentrationSaveBonus), "concentrationSaveBonus"),
    );
  root.append(list);
  return root;
}

function ready(view: SheetView, actions: CompactActions, combat: boolean): HTMLElement {
  const t = translator(view.locale),
    pins = quickUse(view);
  pins
    .querySelector("h3")
    ?.append(opens(button(t("Arrange"), () => actions.backpack(), false, "quick-use/arrange")));
  // Sheet gives the hand selectors the full width; Combat keeps them beside
  // the limited uses, where its attack line fits.
  return combat
    ? styled(
        "div",
        "dsc-ready",
        limitedUses(view),
        styled("div", "dsc-column", handControls(view, combat), pins),
      )
    : styled(
        "div",
        "dsc-column",
        handControls(view, combat),
        styled("div", "dsc-ready", limitedUses(view), pins),
      );
}

export function compactSheet(
  view: SheetView,
  combat: boolean,
  actions: CompactActions,
): HTMLElement {
  if (combat) {
    const attacks = attackTable(view),
      casters = rows(object(view.projection?.sheet.spellcasting).perClass);
    if (casters.length)
      attacks.append(
        styled(
          "div",
          "dsc-casting",
          ...casters.map((caster, index) => {
            const { source, numbers } = castingDetails(view, caster, index);
            return styled("div", "dse-casting", el("small", source), numbers);
          }),
        ),
      );
    return styled(
      "div",
      "dsc-combat",
      compactVitals(view, true, actions.rest),
      combatAbilities(view),
      attacks,
      ready(view, actions, true),
    );
  }
  return styled(
    "div",
    "dsc-sheet",
    styled(
      "div",
      "dsc-sheet-main",
      compactVitals(view, false, actions.rest),
      ready(view, actions, false),
      features(view),
      training(view),
    ),
    abilityRail(view),
  );
}

// When the Engine says a caster may change its prepared list.
function preparationTiming(preparation: unknown, locale: string): string {
  const t = translator(locale),
    { on, count } = object(preparation);
  if (on === "longRest" && count === "all") return t("Prepares after a long rest");
  if (typeof count !== "number") return "";
  if (on === "longRest")
    return count === 1
      ? t("Replaces one spell after a long rest")
      : t("Replaces {0} spells after a long rest", [count]);
  if (on === "classLevel")
    return count === 1
      ? t("Replaces one spell on gaining a level")
      : t("Replaces {0} spells on gaining a level", [count]);
  return "";
}

export function compactSpellBar(view: SheetView, prepare?: () => void): HTMLElement {
  const t = translator(view.locale),
    sheet = view.projection?.sheet ?? ({} as Partial<Sheet>),
    root = styled("section", "dsc-bar"),
    values = styled("div", "dsc-vitals dsc-spell-values");
  root.setAttribute("aria-label", t("Spellcasting"));
  values.append(characterName(view));
  // Each caster leads with its class, ability and when it may change its
  // prepared spells; save DC and spell attack read like AC: big numbers.
  // Several casters name their class on every value.
  const casters = rows(object(sheet.spellcasting).perClass),
    prepared: HTMLElement[] = [];
  casters.forEach((caster, index) => {
    const source = casterSource(view, caster),
      path = "spellcasting.perClass." + index,
      named = (name: string): string => (casters.length > 1 ? source + " · " + t(name) : t(name)),
      who = t("{0} · {1}", [source, t(abilityNames[caster.ability] ?? "")]),
      timing = preparationTiming(caster.preparation, view.locale);
    values.append(
      styled(
        "div",
        "dsc-cell dsc-caster",
        styled("span", "dsc-stat-label", who),
        ...(timing ? [styled("span", "dsc-muted", timing)] : []),
      ),
    );
    if (typeof caster.preparedCount === "number" && typeof caster.preparedLimit === "number")
      prepared.push(
        cell(
          named("Prepared"),
          savedRule(
            view.projection,
            caster.preparedCount + " / " + caster.preparedLimit,
            path + ".preparedLimit",
          ),
          "prepared",
        ),
      );
    const dc = cell(
        named("Save DC"),
        savedRule(view.projection, human(caster.saveDC), path + ".saveDC"),
        "saveDC",
      ),
      attack = cell(
        named("Attack"),
        savedRule(view.projection, signed(caster.spellAttack), path + ".spellAttack"),
        "spellAttack",
      );
    values.append(dc, attack);
  });
  for (const resource of rows(sheet.resources).filter((row) => row.kind === "slot")) {
    const key = resource.key,
      maximum = Math.max(0, resource.max),
      spent = Math.min(maximum, Math.max(0, view.input.play.resourceUses[key] ?? 0)),
      name = resource.name;
    const slots = styled(
      "div",
      "dsc-cell",
      styled("span", "dsc-stat-label", slotLabel(resource, maximum - spent, maximum, view.locale)),
      usesControl(view, resource, name),
    );
    slots.dataset["resource"] = key;
    values.append(slots);
  }
  // The prepared counts sit at the end, the last beside the button that changes them.
  if (prepare || prepared.length) values.append(styled("span", "dsc-spacer"), ...prepared);
  if (prepare) {
    const count = prepared.at(-1)?.querySelector(".dsc-cell-value"),
      change = opens(
        button(count ? t("Change") : t("Change prepared spells"), prepare, false, "spells/prepare"),
      );
    change.setAttribute("aria-label", t("Change prepared spells"));
    if (count) {
      const pair = styled("span", "dsc-prepared");
      count.replaceWith(pair);
      pair.append(count, change);
    } else values.append(styled("div", "dsc-cell", change));
  }
  root.append(values);
  const status = statusRow(view);
  if (status) root.append(status);
  return root;
}

function equipmentBar(view: SheetView): HTMLElement {
  const t = translator(view.locale),
    attunement = object(view.projection?.sheet.attunement),
    root = styled("section", "dsc-bar"),
    values = styled("div", "dsc-vitals");
  root.setAttribute("aria-label", t("Equipment effects"));
  values.append(
    characterName(view),
    derivedCell(view, "Armor class", "armorClass"),
    derivedCell(view, "Speed", "speed"),
  );
  if (typeof attunement.limit === "number") {
    const count = attunement.count ?? 0,
      limit = attunement.limit;
    const pips = styled("span", "dsc-pips");
    pips.setAttribute("aria-hidden", "true");
    for (let index = 0; index < limit; index++) {
      const pip = styled("span", "dsc-pip");
      pip.dataset["on"] = String(index < count);
      pips.append(pip);
    }
    values.append(
      styled(
        "div",
        "dsc-cell",
        styled("span", "dsc-stat-label", t("Attunement · {0} / {1}", [count, limit])),
        pips,
      ),
    );
  }
  const carrying = carriedWeight(view, (name, value, unit) => cell(name, value, "carrying", unit));
  if (carrying) values.append(carrying);
  root.append(values);
  return root;
}

/**
 * Stows a worn or held item, ending its attunement with it. A hand lets go
 * through the Engine's own command, which also frees the hand. Afterwards the
 * control with the focus key `next` takes focus, as this one is gone.
 */
function stowButton(
  view: SheetView,
  item: Item,
  focusKey: string,
  hand?: Hand,
  next?: string,
): HTMLButtonElement {
  const t = translator(view.locale),
    name = t(item.attuned ? "Stow & unattune" : "Stow");
  const control = button(
    name,
    (): void | Promise<void> => {
      const follow = (): void => {
        if (next) control.dataset["focusKey"] = next;
      };
      if (hand) {
        follow();
        if (item.attuned && stowAndUnattune(item)) view.change();
        return view.act({ operation: "set-hand", hand, itemId: "" });
      }
      if (
        item.attuned
          ? stowAndUnattune(item)
          : moveEquipment(
              view.input.play.inventory,
              item.id,
              "carried",
              view.equipment,
              view.projection,
            )
      ) {
        follow();
        view.change();
        view.refresh();
      }
    },
    false,
    focusKey,
  );
  control.setAttribute("aria-label", t("{0}: {1}", [name, item.name]));
  return control;
}

/** The hand guidance, for a viewer who may change hands. */
function handFacts(view: SheetView): Partial<HandsGuidance> {
  return view.canEditHands ? view.hands : {};
}

function wornPlaceLabel(place: string, locale: string): string {
  const t = translator(locale);
  switch (place) {
    case "main":
      return t("Main hand");
    case "off":
      return t("Off hand");
    case "armor":
      return t("Armor");
    case "shield":
      return t("Shield");
    default:
      return bodyPlacementLabel(place, locale);
  }
}

// Holding goes through the Engine's hand command; wearing is an inventory
// edit that also gives the item its place in the list.
function putOn(view: SheetView, { item, place }: WearOption): void | Promise<void> {
  if (isHand(place)) return view.act({ operation: "set-hand", hand: place, itemId: item.id });
  if (
    !moveEquipment(view.input.play.inventory, item.id, "equipped", view.equipment, view.projection)
  )
    return;
  if (view.canEditPlacement) {
    const places = strings(object(view.equipment[item.id]).bodyPlacements),
      spot = places.includes(place) ? place : places[0];
    if (spot) assignBodyPlacement(item, spot, view.equipment);
  }
  view.change();
  view.refresh();
}

/** Attunement on an item's own line: a gem to toggle, or a tag when read only. */
function attunement(view: SheetView, item: Item): HTMLElement[] {
  if (!usesAttunement(item, view.equipment)) return [];
  if (view.editing) return [attuneControl(view, item).control];
  return item.attuned
    ? [styled("span", "dsc-tag dsc-tag-magic", translator(view.locale)("Attuned"))]
    : [];
}

/** Where an item is kept: its container, or carried or stored loose. */
function keptIn(view: SheetView, item: Item): string {
  const t = translator(view.locale),
    container = view.input.play.containers?.find((entry) => entry.id === item.containerId);
  return (
    (container?.name ?? t(label(item.location))) + (item.quantity > 1 ? " · ×" + item.quantity : "")
  );
}

/**
 * A list of items that opens under its line. It closes on Escape, on a
 * choice and when the pointer goes down outside the line.
 */
function picker(
  view: SheetView,
  key: string,
  summary: HTMLElement,
  title: string,
  options: readonly WearOption[],
  note: (option: WearOption) => string,
  none: string,
): HTMLDetailsElement {
  const t = translator(view.locale),
    list = styled("div", "dsc-pick-list"),
    details = styled("details", "dsc-pick", summary, list),
    close = button("×", () => {
      details.open = false;
      summary.focus();
    });
  close.className = "dsc-glyph";
  close.setAttribute("aria-label", t("Close"));
  list.append(styled("div", "dsc-pick-title", styled("span", "dsc-stat-label", title), close));
  summary.dataset["focusKey"] = "worn/pick/" + key;
  details.name = "dsc-pick";
  details.dataset["detailsKey"] = "worn/pick/" + key;
  for (const option of options) {
    const reason = option.allowed ? "" : equipmentReason(option.reason, view.locale),
      choose = button(
        "",
        () => {
          // Focus returns to what opened the list, which stays in place.
          summary.focus();
          details.open = false;
          return putOn(view, option);
        },
        !option.allowed,
        "worn/pick/" + key + "/" + option.item.id,
      );
    choose.className = "dsc-pick-option";
    choose.append(
      el("span", option.item.name, " ", el("small", reason || note(option))),
      styled("span", "dsc-pick-go", t(isHand(option.place) ? "Hold" : "Wear")),
    );
    list.append(choose);
  }
  if (!options.length) list.append(el("p", none));
  list.append(
    styled(
      "div",
      "dsc-pick-foot",
      quiet(button(t("Add item"), () => view.addItem(), false, "worn/pick/" + key + "/add")),
    ),
  );
  details.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !details.open) return;
    event.stopPropagation();
    details.open = false;
    summary.focus();
  });
  details.addEventListener("toggle", () => {
    if (!details.open) return;
    const outside = (event: PointerEvent): void => {
      const line = details.parentElement;
      if (details.open && event.target instanceof Node && line?.contains(event.target)) return;
      details.open = false;
      document.removeEventListener("pointerdown", outside, true);
    };
    document.addEventListener("pointerdown", outside, true);
  });
  return details;
}

function chevron(): HTMLSpanElement {
  return uiIcon("chevron-down", "dsc-chevron");
}

function wornList(view: SheetView, figure: () => void): HTMLElement {
  const t = translator(view.locale),
    root = rulesTarget(panel(t("Worn and held")), "inventory", "hands"),
    list = styled("div", "dsc-worn"),
    play = view.input.play,
    hands = handFacts(view),
    two = play.hands?.grip === "two";
  root.classList.add("dsc-worn-panel");
  root
    .querySelector("h3")
    ?.append(opens(button(t("Open figure"), () => figure(), false, "placement/open")));
  let last = "";
  for (const { place, item } of wornRows(play, view.equipment, view.projection)) {
    const name = wornPlaceLabel(place, view.locale),
      line = styled("div", "dsc-worn-row"),
      // A hand changes by command, so only a viewer who may send one picks for it.
      picks =
        view.editing &&
        place !== last &&
        (!isHand(place) || (view.canEditHands && !(place === "off" && two))),
      what = styled("span", "dsc-worn-name"),
      end = styled("span", "dsc-worn-end");
    line.dataset["place"] = place;
    if (item) line.dataset["item"] = item.id;
    let pick: HTMLDetailsElement | undefined;
    if (picks) {
      const summary = styled("summary", "dsc-worn-place", name, chevron());
      summary.setAttribute("aria-label", t("Choose what goes here: {0}", [name]));
      pick = picker(
        view,
        place,
        summary,
        name,
        placeOptions(place, play, view.equipment, hands, view.projection),
        (option) => keptIn(view, option.item),
        t("Nothing else in the backpack fits here."),
      );
      line.append(pick);
    } else line.append(styled("span", "dsc-worn-place", place === last ? "" : name));
    if (item) {
      what.append(
        savedRule(view.projection, item.name, undefined, item.reference),
        ...gearNote(view, item),
        ...attunement(view, item),
      );
      if (view.editing && (!isHand(place) || view.canEditHands))
        end.append(
          stowButton(
            view,
            item,
            "worn/" + item.id,
            isHand(place) ? place : undefined,
            // A hand or the armor keeps its line; any other item is followed to the backpack.
            isHand(place) || place === "armor"
              ? "worn/choose/" + place
              : "pack/" + item.id + "/wear",
          ),
        );
    } else {
      const suspended = place === "off" ? play.hands?.suspendedOff?.itemId : undefined;
      what.append(
        styled(
          "span",
          "dsc-muted",
          place === "armor"
            ? t("No armor")
            : place === "off" && two
              ? t("Two-handed grip")
              : t("Free hand"),
        ),
        ...(suspended
          ? [
              el(
                "small",
                t("Suspended off hand: {0}", [
                  play.inventory.find((entry) => entry.id === suspended)?.name ?? suspended,
                ]),
              ),
            ]
          : []),
      );
      if (pick) {
        const opened = pick;
        end.append(
          button(
            t("Choose"),
            () => {
              opened.open = !opened.open;
              // The list sits before this button, so Tab would skip it.
              if (opened.open)
                (
                  opened.querySelector<HTMLElement>(".dsc-pick-option:enabled") ??
                  opened.querySelector<HTMLElement>(".dsc-glyph")
                )?.focus();
            },
            false,
            "worn/choose/" + place,
          ),
        );
      }
    }
    line.append(what, end);
    list.append(line);
    last = place;
  }
  root.append(list);
  if (view.editing) {
    const summary = styled("summary", "ui-action", uiIcon("add", "dsc-add-icon"));
    summary.append(t("Wear or hold something"));
    quiet(summary);
    root.append(
      styled(
        "div",
        "dsc-worn-add",
        picker(
          view,
          "wear",
          summary,
          t("From the backpack"),
          wearOptions(play, view.equipment, hands, view.projection),
          (option) => wornPlaceLabel(option.place, view.locale),
          t("Nothing in the backpack can be worn or held."),
        ),
      ),
    );
  }
  return root;
}

function backpackSummary(view: SheetView, open: (container?: string) => void): HTMLElement {
  const t = translator(view.locale),
    root = rulesTarget(panel(t("Backpack")), "inventory"),
    heading = root.querySelector("h3")!,
    play = view.input.play,
    hands = handFacts(view),
    items = play.inventory.filter((item) => item.location !== "equipped"),
    containers = play.containers ?? [];
  root.classList.add("dsc-pack");
  heading.append(
    styled(
      "span",
      "dsc-actions",
      button(t("Add item"), () => view.addItem(), !view.editing, "equipment/add"),
      opens(button(t("Open"), () => open(), false, "storage/open")),
    ),
  );
  const group = (title: string, members: Item[], container?: string): void => {
    if (!members.length && !container) return;
    const head = styled(
      "h4",
      "dsc-pack-group",
      styled("span", "dsc-pack-title", title),
      el("small", String(members.length)),
    );
    const weight = packWeight(view, members, container);
    if (weight) head.append(weight);
    if (container) {
      const openGroup = opens(
        button(t("Open"), () => open(container), false, "storage/open/" + container),
      );
      openGroup.setAttribute("aria-label", t("Open {0}", [title]));
      head.append(openGroup);
    }
    root.append(head);
    for (const item of members) {
      const line = styled(
        "div",
        "dsc-pack-row",
        styled(
          "span",
          "dsc-pack-name",
          savedRule(view.projection, item.name, undefined, item.reference),
          ...gearNote(view, item),
          ...attunement(view, item),
        ),
      );
      if (item.location === "stored" && container)
        line.append(styled("span", "dsc-tag", t("Stored")));
      const target = view.editing
        ? wearTarget(item, play, view.equipment, hands, view.projection)
        : undefined;
      if (target) {
        const verb = t(isHand(target.place) ? "Hold" : "Wear"),
          put: HTMLButtonElement = button(
            verb,
            () => {
              // Focus follows the item to its line in the worn list.
              put.dataset["focusKey"] = "worn/" + item.id;
              return putOn(view, target);
            },
            !target.allowed,
            "pack/" + item.id + "/wear",
          ),
          reason = target.allowed ? "" : equipmentReason(target.reason, view.locale);
        put.setAttribute("aria-label", t("{0}: {1}", [verb, item.name]));
        if (reason) {
          put.title = reason;
          put.setAttribute("aria-description", reason);
        }
        line.append(put);
      }
      line.append(styled("span", "dsc-pack-quantity", "×" + item.quantity), pinStar(view, item));
      root.append(line);
    }
  };
  group(
    t("Carried"),
    items.filter((item) => !item.containerId && item.location === "carried"),
  );
  for (const container of containers)
    group(
      container.name,
      items.filter((item) => item.containerId === container.id),
      container.id,
    );
  group(
    t("Stored"),
    items.filter((item) => !item.containerId && item.location === "stored"),
  );
  if (!items.length) root.append(el("p", t("Add an item to your backpack first.")));
  return root;
}

// The coins' total worth, converted by the Engine from the ruleset's coin values.
function currencyWorth(view: SheetView): HTMLElement[] {
  const t = translator(view.locale),
    worth = object(view.projection?.sheet.currencyWorth),
    value = worth.value,
    coin = text(worth.coin);
  if (typeof value !== "number" || !coin) return [];
  const amount = new Intl.NumberFormat(view.locale, {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
  return [
    styled(
      "div",
      "dsc-worth",
      styled(
        "span",
        "dsc-stat-label",
        coin === "gp" ? t("Worth in gold") : t("Worth in {0}", [coin.toUpperCase()]),
      ),
      styled(
        "strong",
        "dsc-cell-value",
        savedRule(view.projection, amount + " " + coin, "currencyWorth.value"),
      ),
    ),
  ];
}

export function compactEquipment(view: SheetView, actions: CompactActions): HTMLElement {
  const t = translator(view.locale);
  const coins = panel(
    t("Currency"),
    styled("div", "dsc-coin-row", currency(view), ...currencyWorth(view)),
  );
  coins.classList.add("dsc-currency");
  const coinWeight = coinWeightToggle(view);
  if (coinWeight) coins.querySelector("h3")?.append(coinWeight);
  return styled(
    "div",
    "dsc-equipment",
    styled("div", "dsc-column", equipmentBar(view), wornList(view, actions.figure), coins),
    backpackSummary(view, actions.backpack),
  );
}

function mannequin(): HTMLElement {
  const root = styled("div", "dsc-body");
  root.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 160 420");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute(
    "d",
    "M80 12c-24 0-24 49 0 49s24-49 0-49ZM67 62l-2 14-23 13-16 62L13 235q0 22 10 24l8-20 9-56 13-37 8 84-9 154-14 21q-4 8 9 8h25l3-160 10 0 3 160h25q13 0 9-8l-14-21-9-154 8-84 13 37 9 56 8 20q10-2 10-24l-13-84-16-62-23-13-2-14Z",
  );
  svg.append(path);
  root.append(svg);
  return root;
}

// The body figure lives only in its window: select a place, then wear, swap
// or stow items there. Placement organizes gear; rules effects stay separate.
export function figureWindow(
  view: SheetView,
  selected: string | undefined,
  choose: (place: string) => void,
): HTMLElement {
  const t = translator(view.locale),
    doll = styled("div", "dsc-mannequin", mannequin());
  const slot = (place: string): HTMLButtonElement => {
    const items = view.input.play.inventory.filter(
      (item) =>
        item.quantity > 0 &&
        item.location === "equipped" &&
        (place === "other"
          ? !item.bodyPlacement || item.bodyPlacement === "other"
          : item.bodyPlacement === place) &&
        (place !== "other" ||
          ![view.input.play.hands?.main, view.input.play.hands?.off].includes(item.id)),
    );
    const node = button("", () => choose(place), false, "figure/" + place);
    node.className = "dsc-body-slot";
    node.dataset["placement"] = place;
    node.setAttribute("aria-pressed", String(place === selected));
    node.append(
      el("small", bodyPlacementLabel(place, view.locale)),
      el("span", items.length ? items.map((item) => item.name).join(", ") : t("Empty")),
    );
    return node;
  };
  for (const place of bodyPlaces) doll.append(slot(place));
  const root = styled("div", "dsc-figure", doll, styled("div", "dsc-figure-other", slot("other")));
  if (selected) {
    const picker = panel(
      bodyPlacementLabel(selected, view.locale),
      placementPicker(view, selected),
    );
    picker.classList.add("dsc-figure-picker");
    root.append(picker);
  } else root.append(el("p", t("Select a place to wear, swap or stow items.")));
  return root;
}

function placementPicker(view: SheetView, place: string): HTMLElement {
  const t = translator(view.locale),
    root = styled("div", "dsc-placement-picker"),
    own = view.input.play.inventory.filter(
      (item) =>
        item.location === "equipped" &&
        (place === "other"
          ? (item.bodyPlacement === "other" || !item.bodyPlacement) &&
            ![view.input.play.hands?.main, view.input.play.hands?.off].includes(item.id)
          : item.bodyPlacement === place),
    );
  for (const item of own) {
    const row = styled(
      "div",
      "dsc-worn-item",
      savedRule(view.projection, item.name, undefined, item.reference),
    );
    if (view.editing) row.append(stowButton(view, item, "placement/stow/" + item.id));
    root.append(row);
  }
  if (!view.canEditPlacement) {
    if (!own.length) root.append(el("p", t("Empty")));
    return root;
  }
  const candidates = view.input.play.inventory.filter(
    (item) =>
      item.quantity > 0 &&
      item.bodyPlacement !== place &&
      strings(object(view.equipment[item.id]).bodyPlacements).includes(place),
  );
  for (const item of candidates)
    root.append(
      button(
        item.name,
        () => {
          if (
            !moveEquipment(
              view.input.play.inventory,
              item.id,
              "equipped",
              view.equipment,
              view.projection,
            )
          )
            return;
          assignBodyPlacement(item, place, view.equipment);
          view.change();
          view.refresh();
        },
        object(view.equipment[item.id]).canEquip !== true,
        "placement/choose/" + item.id,
      ),
    );
  if (!candidates.length) root.append(el("p", t("No compatible inventory items.")));
  root.append(button(t("Add item"), () => view.addItem()));
  return root;
}

// Rest windows list what each resource's own recharge declares; the rules
// apply the rest itself.
export function restWindow(
  view: SheetView,
  kind: "short" | "long",
  recovery: HTMLElement | undefined,
  finish: () => void | Promise<void>,
): HTMLElement {
  const t = translator(view.locale),
    root = styled("div", "dsc-rest-window"),
    returns = (resource: Resource, ...on: string[]): boolean =>
      resource.recharge.some((row) => on.includes(row.on)),
    list = styled("ul", "dsc-rest-list"),
    dawn = styled("ul", "dsc-rest-list");
  for (const resource of playResources(view.projection)) {
    const key = resource.key,
      name = resource.name,
      maximum = Math.max(0, resource.max),
      spent = Math.min(maximum, Math.max(0, view.input.play.resourceUses[key] ?? 0)),
      atDawn = returns(resource, "dawn"),
      resting = returns(resource, "shortOrLong", "short", ...(kind === "long" ? ["long"] : []));
    if (!resting && !(atDawn && kind === "long" && spent > 0)) continue;
    const tag = rechargeTag(resource, view.locale),
      source = resourceSource(resource, view.locale, view.projection?.evidence);
    (resting ? list : dawn).append(
      el(
        "li",
        styled("span", "", name, ...(tag ? [tag] : []), ...(source ? [el("small", source)] : [])),
        ...(resting ? [] : [usesControl(view, resource, name)]),
        el("b", maximum - spent + " / " + maximum),
      ),
    );
  }
  root.append(
    el("h3", t(kind === "short" ? "Returns on a short rest" : "Returns on a long rest")),
    list.children.length ? list : el("p", t("No resources return on this rest.")),
  );
  if (dawn.children.length)
    root.append(
      el("h3", t("Returns at dawn")),
      dawn,
      el("p", t("At dawn, add what each item regains; a rest does not.")),
    );
  if (recovery) root.append(recovery);
  root.append(
    el("p", t("Conditions stay until you end them.")),
    button(
      t(kind === "short" ? "Finish short rest" : "Finish long rest"),
      finish,
      !view.canPlay,
      "rest/finish",
    ),
  );
  root.lastElementChild!.setAttribute("data-ui-variant", "primary");
  return root;
}
