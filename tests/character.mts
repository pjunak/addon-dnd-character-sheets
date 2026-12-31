import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { blank, parseCharacter, exportCharacter } from "#web/character-client";
import type { Sheet } from "#web/character-model";
import { array, partial, record, required, storage as storageFixture } from "./support/helpers.mts";
import "./support/translations.mts";

void test("provider option labels translate only explicit UI keys", async () => {
  const { guidanceOptions } = await import("#web/character-build");
  assert.deepEqual(
    guidanceOptions(
      [
        { id: "Small", label: "Small", labelKey: "Small" },
        { id: "record", label: "Small" },
      ],
      "cs",
    ).map((option) => option.label),
    ["Malá", "Small"],
  );
});

void test("option descriptions read as plain text without Markdown markup", async () => {
  const { plainDescription } = await import("#web/character-ui");
  assert.equal(
    plainDescription(
      "Mortals with a spark.\r\n\r\n\r\n# Aasimar Traits\n\n**Creature Type:** Humanoid\n- *Celestial Resistance*\n- See [Light](rules/light) and __Darkvision__.",
    ),
    "Mortals with a spark.\n\nAasimar Traits\n\nCreature Type: Humanoid\n• Celestial Resistance\n• See Light and Darkvision.",
  );
  assert.equal(plainDescription("snake_case and 2*3*4 stay"), "snake_case and 2*3*4 stay");
  assert.equal(
    plainDescription("Gain [[temporary hit points|rule:temporary-hit-points]] or [[Shield]]."),
    "Gain temporary hit points or Shield.",
  );
  const long = plainDescription("word ".repeat(400));
  assert.ok(long.length <= 1501 && long.endsWith("word…"));
});

void test("resistances and immunities read in the UI language", async () => {
  const { defenseNames } = await import("#web/character-sheet");
  assert.equal(defenseNames(["fire", "poison", "poisoned"], "cs"), "Ohnivé, Jedové, Otrava");
  assert.equal(defenseNames(["fire", "poison"], "en"), "Fire, Poison");
  assert.equal(defenseNames(undefined, "cs"), "");
});

void test("current transfer accepts only the explicit current envelope and preserves authored inputs", () => {
  const inputs = blank();
  inputs.play.currency.gp = 12;
  inputs.play.inspiration = false;
  inputs.play.rolls = [
    { id: "roll-one", resource: "hit-dice-d10", die: 10, result: 6, at: "2026-09-11T00:00:00Z" },
  ];
  inputs.play.inventory = [
    {
      id: "spent",
      name: "Supplies",
      quantity: 0,
      location: "carried",
      attuned: false,
      acquisition: "Reward",
      notes: "Keep me",
    },
  ];
  inputs.play.quickUse = ["spent"];
  inputs.play.containers = [{ id: "pack", name: "Bag" }];
  required(inputs.play.inventory[0]).containerId = "pack";
  const state = {
    schemaVersion: "6.2.0",
    inputs,
    rules: {
      engineId: "rules",
      engineVersion: "6.0.0",
      engineGeneration: "generation",
      identity: {},
    },
    projection: { sheet: partial<Sheet>({}), explanations: {}, evidence: [], issues: [] },
    operationId: "first",
  };
  assert.deepEqual(parseCharacter(exportCharacter(state)), inputs);
  for (const value of [
    inputs,
    { v: 3 },
    { format: "dnd-character.v4", schemaVersion: "6.1.0", inputs },
    { format: "dnd-character.v5", schemaVersion: "6.1.0", inputs },
    { format: "dnd-character.v5", schemaVersion: "6.2.0", inputs, admin: true },
  ])
    assert.throws(() => parseCharacter(JSON.stringify(value)));
  assert.throws(() => parseCharacter(" ".repeat(190001)));
});

void test("manifest declares worker-only authority", async () => {
  const manifest: unknown = JSON.parse(
    await readFile(new URL("../addon.json", import.meta.url), "utf8"),
  );
  const manifestObject = record(manifest);
  const extension = record(required(array(manifestObject["recordExtensions"])[0]));
  assert.equal(extension["id"], "dnd-sheets");
  assert.equal(extension["workerOnly"], true);
  assert.equal(extension["schemaVersion"], "6.2.0");
  const services = record(manifestObject["services"]);
  const consumes = array(services["consumes"]).map(record);
  assert.equal(
    required(consumes.find((service) => service["contract"] === "dnd5e.rules-engine"))["range"],
    "^6.2.0",
  );
  // The UI reaches its own worker with services.own, not as a consumer.
  assert.equal(
    consumes.some((service) => service["contract"] === "dnd5e.character"),
    false,
  );
  const capabilities = record(manifestObject["capabilities"]);
  const requiredCapabilities = array(capabilities["required"]);
  assert.ok(requiredCapabilities.includes("ui.rule-details"));
  assert.ok(requiredCapabilities.includes("ui.markdown"));
  assert.ok(requiredCapabilities.includes("services.own"));
  const service: unknown = JSON.parse(
    await readFile(new URL("../contracts/character.service.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(Object.keys(record(record(service)["methods"])).sort(), [
    "commit",
    "evaluate",
    "load",
    "preview",
    "save",
  ]);
});

void test("the layout preference is per viewer and character, defaulting to Compact", async () => {
  const { preferredLayout } = await import("#web/character-sheet");
  const entries = new Map([["dnd-character-layout:dm:hero", "classic"]]);
  const storage = storageFixture((key) => entries.get(key) ?? null);
  assert.equal(preferredLayout(storage, "dm", "hero"), "classic");
  assert.equal(preferredLayout(storage, "dm", "other"), "compact");
  assert.equal(preferredLayout(storage, "player", "hero"), "compact");
  assert.equal(
    preferredLayout(
      storageFixture(() => {
        throw new Error("Storage unavailable");
      }),
      "dm",
      "hero",
    ),
    "compact",
  );
});
