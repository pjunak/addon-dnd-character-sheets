package character

import (
	"bytes"
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	model "github.com/pjunak/addon-dnd-engine/character"
	"github.com/santhosh-tekuri/jsonschema/v6"
)

// wardenResult is a made-up level 5 character with every kind of row: a
// pole arm in hand, a pinned tonic, a backpack, limited uses, a feature
// switch, slots, a free cast, an at-will cantrip, a condition and
// concentration.
func wardenResult() model.Result {
	two, zero, saveBonus := 2, 0, 4
	calculation := &model.Calculation{
		Abilities: map[string]model.AbilityScore{
			"STR": {Score: 16, Mod: 3}, "DEX": {Score: 12, Mod: 1, CheckDisadvantage: true}, "CON": {Score: 14, Mod: 2},
			"INT": {Score: 8, Mod: -1}, "WIS": {Score: 10}, "CHA": {Score: 14, Mod: 2}, "LCK": {Score: 11},
		},
		Saves:   map[string]model.SaveRow{"STR": {Mod: 3, Total: 3}, "WIS": {Total: 3, Proficient: true, Advantage: true}},
		Skills:  map[string]model.SkillRow{"stealth": {Ability: "DEX", Total: 1, Disadvantage: true}, "athletics": {Ability: "STR", Total: 6, Proficient: true}, "arcana": {Ability: "INT", Total: 5, Proficient: true, Expertise: true}},
		Derived: model.Derived{ArmorClass: 18, MaxHP: 44, Speed: 30, Initiative: 1, ProficiencyBonus: 3, PassivePerception: 11, Size: "Medium"},
		Species: &model.RecordIdentity{ID: "human", Name: "Human", Kind: "species"},
		Classes: []model.SheetClass{{ClassID: "warden", Name: "Warden", Level: 5, Subclass: "oath-of-dawn"}},
		Features: []model.SheetFeature{
			{ID: "warden-touch", Name: "Warden's Touch", Source: model.Source{Type: model.SourceClass, ID: "warden", Level: 1}},
			{ID: "oath-of-dawn", Name: "Oath of Dawn", Kind: "subclass", Source: model.Source{Type: model.SourceClass, ID: "warden", Level: 3}},
			{ID: "dawn-blade", Name: "Dawn Blade", Source: model.Source{Type: model.SourceSubclass, ID: "oath-of-dawn", Level: 3}},
		},
		Feats:               []model.SheetFeat{{ID: "watchful", Name: "Watchful", Count: 1}},
		Senses:              map[string]int{"darkvision": 60},
		Languages:           []string{"Common", ""},
		Proficiencies:       model.Proficiencies{Armor: []string{"light", "shield"}, Weapons: []string{"simple"}},
		Resistances:         []string{"fire"},
		ConditionImmunities: []string{"frightened"},
		RollMarks:           model.RollMarks{AttackDisadvantage: true},
		Activations: []model.Activation{{
			Key: "feature:dawn-blade:on", ID: "on", Name: "Dawn Blade", Source: model.Source{Type: model.SourceFeature, ID: "dawn-blade", Level: 5},
			Resource: &model.ActivationResource{Key: "channel"}, Available: true,
		}},
		Spellcasting: model.Spellcasting{PerClass: []model.Caster{{ClassID: "warden", Level: 5, Ability: "CHA", SaveDC: 13, SpellAttack: 5, PreparedLimit: 6, PreparedCount: 5}}},
		Weapons: []model.Attack{
			{Name: "Unarmed Strike", Unarmed: true, AttackBonus: 6, Damage: "4", DamageType: "bludgeoning", Reach: 5},
			{Ref: "glaive", Name: "Old Faithful", ItemID: "glaive-1", AttackBonus: 6, Damage: "1d10 +3", DamageType: "slashing", Properties: []string{"reach"}, Mastery: "Graze", MasteryActive: true, Reach: 10, ExtraDamage: []model.ExtraDamage{{Damage: "2d6", DamageType: "fire", When: "while ablaze"}}},
			{Ref: "dart", Name: "Dart", ItemID: "darts", AttackBonus: 4, Damage: "1d4 +1", DamageType: "piercing", Properties: []string{"thrown"}, Range: &model.WeaponRange{Normal: 20, Long: 60, Thrown: true}, Ammunition: []model.Ammunition{{ItemID: "spare", Name: "Spare", Quantity: 3, AttackBonus: 5, Damage: "1d4 +2"}}},
		},
		Attunement: model.Attunement{Count: 1, Limit: 3},
		Resources: []model.Resource{
			{Key: "wardens-touch", Name: "Warden's Touch", Max: 25, Kind: model.ResourcePool, Recharge: []model.Recharge{{On: model.RechargeLong, Amount: model.RechargeAmount{Full: true}}}, Source: model.Source{Type: model.SourceClass, ID: "warden", Level: 5}, Spent: 5, Remaining: 20},
			{Key: "channel", Name: "Channel", Max: 2, Kind: model.ResourcePool, Source: model.Source{Type: model.SourceClass, ID: "warden", Level: 5}, Remaining: 2},
			{Key: "hit-dice-d10", Name: "Hit Dice (d10)", Max: 5, Kind: model.ResourceHitDice, Die: "d10", Spent: 1, Remaining: 4},
			{Key: "slot-1", Name: "Spell Slots (1st)", Max: 4, Kind: model.ResourceSlot, Level: 1, Source: model.Source{Type: model.SourceSpellcasting}, Spent: 1, Remaining: 3},
			{Key: "slot-2", Name: "Spell Slots (2nd)", Max: 2, Kind: model.ResourceSlot, Level: 2, Source: model.Source{Type: model.SourceSpellcasting}, Spent: 2},
			{Key: "pact-slot", Name: "Pact Slots", Max: 1, Kind: model.ResourceSlot, Level: 1, Source: model.Source{Type: model.SourcePactMagic}, Remaining: 1},
			{Key: "charge:feature:steed", Name: "Call Steed (free cast)", Max: 1, Kind: model.ResourceCharge, Source: model.Source{Type: model.SourceFeature, ID: "warden-steed", Level: 5}, Remaining: 1},
		},
	}
	sheet := model.Sheet{
		Status: model.SheetCalculated, Calculation: calculation, Inspiration: true,
		Hands:    model.SheetHands{Main: model.HandSlot{ItemID: "glaive-1", Name: "Old Faithful", Active: true}},
		QuickUse: []model.QuickUsePin{{ItemID: "tonic", Name: "Tonic", Available: true}},
		Storage:  model.SheetStorage{Containers: []model.StorageContainer{{ID: "pack", Name: "Backpack", ItemIDs: []string{"rope"}}}},
		Conditions: []model.SheetCondition{{
			ID: "poisoned", Level: 1, Name: "Poisoned", LabelKey: "Poisoned", Summary: "Rolls are harder.", Status: model.ConditionActive,
			Reference: &model.Reference{Kind: "rule", ID: "conditions"},
		}},
		ConditionEffects: model.ConditionEffects{D20Adjustment: -2},
		Carrying:         &model.Carrying{CapacityLb: 240, WeightLb: 60, Items: map[string]model.CarriedItem{"rope": {EachLb: 5, TotalLb: 5}}},
		Concentration:    &model.SheetConcentration{Ref: "ward", Name: "Ward", SaveAbility: "CON", SaveBonus: &saveBonus, SaveDC: 10},
		TemporaryEffects: []model.TemporaryEffect{
			{Path: "derived.armorClass", Tone: model.ToneBonus, Causes: []model.EffectCause{{Kind: model.CauseTimedGrant, ID: "shrine", Name: "Shrine blessing", Tone: model.ToneBonus, Changes: []model.EffectChange{}}}},
			{Path: "weapons.attackBonus", Row: "item:glaive-1", Tone: model.TonePenalty, Causes: []model.EffectCause{}},
			{Path: "weapons.attackBonus", Row: "unarmed", Tone: model.TonePenalty, Causes: []model.EffectCause{}},
			{Path: "saves.WIS.total", Tone: model.ToneMixed, Causes: []model.EffectCause{}},
			{Path: "skills.stealth.total", Tone: model.TonePenalty, Causes: []model.EffectCause{}},
			{Path: "spellcasting.perClass.saveDC", Row: "warden", Tone: model.ToneBonus, Causes: []model.EffectCause{}},
			{Path: "something.new", Tone: model.ToneBonus, Causes: []model.EffectCause{}},
		},
	}
	inputs := model.Blank()
	inputs.Build.Background = "sentinel"
	inputs.Play.HP, inputs.Play.TemporaryHP = 31, 5
	inputs.Play.Currency = map[string]float64{"gp": 12, "cp": 3, "zz": 1}
	inputs.Play.Inventory = []model.Item{
		{ID: "glaive-1", Name: "Old Faithful", Reference: &model.Reference{Kind: "weapon", ID: "glaive"}, Quantity: 1, Location: "equipped", Notes: "An heirloom."},
		{ID: "darts", Name: "Dart", Reference: &model.Reference{Kind: "weapon", ID: "dart"}, Quantity: 4, Location: "carried"},
		{ID: "rope", ContainerID: "pack", Name: "Rope", Reference: &model.Reference{Kind: "gear", ID: "rope"}, Quantity: 1, Location: "carried"},
		{ID: "tonic", Name: "Tonic", Reference: &model.Reference{Kind: "magic-item", ID: "tonic"}, Quantity: 2, Location: "carried", Attuned: true},
		{ID: "stone", Name: "River stone", Quantity: 1, Location: "stored"},
	}
	evidence := func(kind, id, name, hash, facts string) model.Evidence {
		return model.Evidence{Reference: model.Reference{Kind: kind, ID: id}, Name: name, Hash: hash, Facts: model.RecordFacts(facts)}
	}
	return model.Result{
		ContractVersion: model.ContractVersion, Inputs: inputs, Sheet: sheet, Ready: true,
		Guidance: model.Guidance{Conditions: model.ConditionGuidance{Available: true, Options: []model.ConditionOption{
			{ID: "poisoned", Name: "Poisoned", LabelKey: "Poisoned", Summary: "Rolls are harder.", MaximumLevel: 1, CanAdd: true, Reference: model.Reference{Kind: "rule", ID: "conditions"}},
			{ID: "weary", Name: "Weary", Summary: "It adds up.", MaximumLevel: 6, CanAdd: true, Reference: model.Reference{Kind: "rule", ID: "conditions"}},
		}}},
		SpellOptions: model.SpellOptions{
			Classes: []model.CasterOptions{{ClassID: "warden", CastSlots: map[string][]string{"ward": {"slot-2", "slot-1", "pact-slot"}, "spark": {""}}, RitualIDs: []string{"ward"}}},
			Granted: []model.SpellGrantOptions{
				{SpellGrant: model.SpellGrant{Ref: "steed", Name: "Call Steed", Level: &two}, Key: "feature:steed", Slots: []string{"slot-2", "charge:feature:steed"}},
				{SpellGrant: model.SpellGrant{Ref: "glow", Name: "Glow", Level: &zero, AtWill: true}, Key: "species:glow", Slots: []string{""}},
				{SpellGrant: model.SpellGrant{Ref: "ward", Name: "Ward"}, Key: "feat:ward", Slots: []string{"slot-1"}},
			},
		},
		Evidence: []model.Evidence{
			evidence("spell", "ward", "Ward", "h-ward", `{"level":1,"school":"Abjuration","castingTime":"Action","range":"30 feet","duration":"1 minute","concentration":true,"ritual":true,"components":["V","S",7],"material":5}`),
			evidence("feature", "warden-touch", "Warden's Touch", "h-touch", `{}`),
			evidence("feature", "dawn-blade", "Dawn Blade", "h-blade", `{}`),
			evidence("subclass", "oath-of-dawn", "Oath of Dawn", "h-oath", `{}`),
			evidence("background", "sentinel", "Sentinel", "h-sentinel", `{}`),
			evidence("weapon", "glaive", "Glaive", "h-glaive", `{}`),
			evidence("rule", "conditions", "Conditions", "h-conditions", `{}`),
		},
	}
}

func wardenView() View {
	result := wardenResult()
	return viewOf(result.Sheet, result.Inputs, result.Evidence, &result)
}

func entry(t *testing.T, view View, id string) ViewEntry {
	t.Helper()
	for _, current := range view.Entries {
		if current.ID == id {
			return current
		}
	}
	t.Fatalf("the view has no entry %q", id)
	return ViewEntry{}
}

// ways lists a spell's commands as "way:slot" with a ! for one that cannot run.
func ways(entry ViewEntry) []string {
	result := []string{}
	for _, command := range entry.Commands {
		text := string(command.Way)
		if command.Slot != nil && *command.Slot != "" {
			text += ":" + *command.Slot
		}
		if !command.Available {
			text += "!"
		}
		result = append(result, text)
	}
	return result
}

func TestEveryEntryHasAStableIDAndTheBlockOfItsKind(t *testing.T) {
	view := wardenView()
	seen := map[string]bool{}
	order := -1
	for _, current := range view.Entries {
		if seen[current.ID] {
			t.Fatal("two entries share the ID", current.ID)
		}
		seen[current.ID] = true
		if current.ID != string(current.Kind) && !strings.HasPrefix(current.ID, string(current.Kind)+":") {
			t.Fatalf("%q is not named by its kind %q", current.ID, current.Kind)
		}
		// Entries come kind by kind, in the one order viewKinds lists.
		at := slices.Index(viewKinds, current.Kind)
		if at < order {
			t.Fatalf("%q is out of order", current.ID)
		}
		order = at
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(raw(current), &fields); err != nil {
			t.Fatal(err)
		}
		for _, kind := range viewKinds {
			if _, has := fields[string(kind)]; has != (kind == current.Kind) {
				t.Fatalf("%q carries the wrong blocks: %s", current.ID, raw(current))
			}
		}
		for _, link := range current.Links {
			if link == current.ID {
				t.Fatal("an entry links to itself:", link)
			}
		}
	}
	for _, kind := range viewKinds {
		if !slices.ContainsFunc(view.Entries, func(current ViewEntry) bool { return current.Kind == kind }) {
			t.Fatal("the made-up character lacks an entry of kind", kind)
		}
	}
	// Every link names an entry of this view.
	for _, current := range view.Entries {
		for _, link := range current.Links {
			if !seen[link] && link != "use:channel" {
				t.Fatalf("%q links to %q, which the view lacks", current.ID, link)
			}
		}
	}
	if !seen["use:channel"] {
		t.Fatal("the switch's use is missing")
	}
}

func TestAttacksUsesAndSwitchesNameWhatTheyBelongWith(t *testing.T) {
	view := wardenView()
	glaive := entry(t, view, "attack:item:glaive-1")
	if !reflect.DeepEqual(glaive.Record, &ViewRecord{Kind: "weapon", ID: "glaive", Hash: "h-glaive"}) || !reflect.DeepEqual(glaive.Links, []string{"item:glaive-1"}) {
		t.Fatalf("glaive: %s", raw(glaive))
	}
	if glaive.Attack.Roll != ViewDisadvantage || glaive.Attack.Reach != 10 || !glaive.Attack.MasteryUsable || len(glaive.Marks) != 1 || glaive.Marks[0].Value != "toHit" {
		t.Fatalf("glaive: %s", raw(glaive))
	}
	if want := []model.ExtraDamage{{Damage: "2d6", DamageType: "fire", When: "while ablaze"}}; !reflect.DeepEqual(glaive.Attack.ExtraDamage, want) {
		t.Fatal("the attack lost its extra damage", glaive.Attack.ExtraDamage)
	}
	if darts := entry(t, view, "attack:item:darts").Attack; len(darts.Ammunition) != 1 || darts.Ammunition[0].Quantity != 3 {
		t.Fatal("the attack lost its ammunition", darts.Ammunition)
	}
	if unarmed := entry(t, view, "attack:unarmed"); unarmed.Record != nil || unarmed.Links != nil || len(unarmed.Marks) != 1 {
		t.Fatalf("unarmed: %s", raw(unarmed))
	}
	if dart := entry(t, view, "attack:item:darts"); !reflect.DeepEqual(dart.Attack.Range, &ViewRange{Normal: 20, Long: 60, Thrown: true}) || dart.Record.Hash != "" {
		t.Fatalf("dart: %s", raw(dart))
	}
	// A use of the same name as a feature of its class is that feature's.
	touch := entry(t, view, "use:wardens-touch")
	if !reflect.DeepEqual(touch.Links, []string{"feature:warden-touch"}) || touch.Record.Hash != "h-touch" || touch.Use.Left != 20 || touch.Use.Source != (ViewSource{Type: "class", ID: "warden", Name: "Warden", Level: 5}) {
		t.Fatalf("touch: %s", raw(touch))
	}
	if channel := entry(t, view, "use:channel"); channel.Links != nil || channel.Record != nil || channel.Use.Recharge == nil {
		t.Fatalf("channel: %s", raw(channel))
	}
	// A free cast's source feature is named even when the sheet does not list it.
	if charge := entry(t, view, "use:charge:feature:steed"); charge.Use.Resource != "charge" || !reflect.DeepEqual(charge.Record, &ViewRecord{Kind: "feature", ID: "warden-steed"}) {
		t.Fatalf("charge: %s", raw(charge))
	}
	blade := entry(t, view, "switch:feature:dawn-blade:on")
	enabled := true
	wanted := []ViewCommand{{Operation: Operation(model.PlayToggleFeature), Key: "feature:dawn-blade:on", Enabled: &enabled, Spends: "use:channel", Available: true}}
	if !reflect.DeepEqual(blade.Links, []string{"feature:dawn-blade", "use:channel"}) || blade.Record.Hash != "h-blade" || !reflect.DeepEqual(blade.Commands, wanted) {
		t.Fatalf("switch: %s", raw(blade))
	}
	if dice := entry(t, view, "hitDice:hit-dice-d10"); !reflect.DeepEqual(dice.Commands[0].Needs, []string{"result", "rollId"}) || !dice.Commands[0].Available || dice.HitDice.Left != 4 {
		t.Fatalf("hit dice: %s", raw(dice))
	}
	if pact := entry(t, view, "slot:pact-slot"); !pact.Slot.Pact || entry(t, view, "slot:slot-1").Slot.Pact {
		t.Fatalf("pact: %s", raw(pact))
	}
}

func TestASpellListsEveryWayToCastItOnce(t *testing.T) {
	view := wardenView()
	spells := []string{}
	for _, current := range view.Entries {
		if current.Kind == ViewKindSpell {
			spells = append(spells, current.ID)
		}
	}
	// Cantrips first, then by level and name.
	if !reflect.DeepEqual(spells, []string{"spell:glow", "spell:spark", "spell:ward", "spell:steed"}) {
		t.Fatal(spells)
	}
	ward := entry(t, view, "spell:ward")
	// Slots by level; a spent slot stays listed; the feat's level 1 slot is the class's and appears once.
	if !reflect.DeepEqual(ways(ward), []string{"slot:slot-1", "slot:pact-slot", "slot:slot-2!", "ritual"}) {
		t.Fatal(ways(ward))
	}
	if ward.Commands[0].ClassID != "warden" || ward.Commands[0].Ref != "ward" || ward.Commands[0].Spends != "slot:slot-1" || ward.Commands[3].Operation != Operation(model.PlayCastRitual) {
		t.Fatalf("ward: %s", raw(ward))
	}
	// Facts come from the record; one of another shape is left out.
	if !reflect.DeepEqual(ward.Spell, &ViewSpell{Level: 1, School: "Abjuration", CastingTime: "Action", Range: "30 feet", Duration: "1 minute", Components: []string{"V", "S"}, Concentration: true, Ritual: true}) || ward.Record.Hash != "h-ward" {
		t.Fatalf("ward: %s", raw(ward))
	}
	steed := entry(t, view, "spell:steed")
	if !reflect.DeepEqual(ways(steed), []string{"free:charge:feature:steed", "slot:slot-2!"}) || steed.Commands[0].Key != "feature:steed" || steed.Commands[0].Spends != "use:charge:feature:steed" || steed.Spell.Level != 2 || steed.Name != "Call Steed" {
		t.Fatalf("steed: %s", raw(steed))
	}
	if !reflect.DeepEqual(steed.Links, []string{"use:charge:feature:steed"}) {
		t.Fatal(steed.Links)
	}
	if glow := entry(t, view, "spell:glow"); !reflect.DeepEqual(ways(glow), []string{"atWill"}) || glow.Commands[0].Operation != Operation(model.PlayCastGrantedSpell) {
		t.Fatalf("glow: %s", raw(glow))
	}
	if spark := entry(t, view, "spell:spark"); !reflect.DeepEqual(ways(spark), []string{"noSlot"}) || *spark.Commands[0].Slot != "" || spark.Record.Hash != "" {
		t.Fatalf("spark: %s", raw(spark))
	}
	// Concentration names its spell and, while a save waits, offers to keep it.
	concentration := entry(t, view, "concentration")
	if !reflect.DeepEqual(concentration.Links, []string{"spell:ward"}) || concentration.Record.Hash != "h-ward" || len(concentration.Commands) != 2 ||
		concentration.Commands[0].Operation != Operation(model.PlayKeepConcentration) || concentration.Commands[1].Operation != Operation(model.PlayEndConcentration) {
		t.Fatalf("concentration: %s", raw(concentration))
	}
}

func TestAnItemsSpellNamesItsChargesLevelAndSaveDC(t *testing.T) {
	result := wardenResult()
	three, five := 3, 5.0
	wand := model.Source{Type: model.SourceItem, ID: "wand-1", Name: "Wand of Flames"}
	result.Sheet.Resources = append(result.Sheet.Resources, model.Resource{Key: "item:wand-1:charges", Name: "Charges", Max: 7, Kind: model.ResourcePool, Source: wand, Spent: 5, Remaining: 2})
	grant := func(key string, cost int, castAt *float64) model.SpellGrantOptions {
		return model.SpellGrantOptions{Key: key, Slots: []string{"item:wand-1:charges"}, SpellGrant: model.SpellGrant{
			Ref: "flames", Name: "Flames", Level: &three, Source: wand, CastResource: "item:wand-1:charges", CastResourceCost: cost, CastAtLevel: castAt, SaveDC: 15}}
	}
	result.SpellOptions.Granted = []model.SpellGrantOptions{grant("item:wand-1:flames@5", 3, &five), grant("item:wand-1:flames", 0, nil)}
	flames := entry(t, viewOf(result.Sheet, result.Inputs, result.Evidence, &result), "spell:flames")
	charges := "item:wand-1:charges"
	command := func(key string, cost, level int, available bool) ViewCommand {
		return ViewCommand{Operation: Operation(model.PlayCastGrantedSpell), Key: key, Slot: &charges, Way: ViewWayFree, Spends: "use:" + charges,
			Cost: cost, Item: "Wand of Flames", CastLevel: level, SaveDC: 15, Available: available}
	}
	// The lowest level comes first; two charges do not pay for three.
	wanted := []ViewCommand{command("item:wand-1:flames", 1, 0, true), command("item:wand-1:flames@5", 3, 5, false)}
	if !reflect.DeepEqual(flames.Commands, wanted) {
		t.Fatalf("flames: %s", raw(flames))
	}
}

func TestItemsSayWhereTheyAreAndWhatTheyAccept(t *testing.T) {
	view := wardenView()
	glaive := entry(t, view, "item:glaive-1")
	// Every item can be counted, edited and removed.
	own := func(id string) []ViewCommand {
		return []ViewCommand{
			{Operation: Operation(PlayChangeItemQuantity), ItemID: id, Needs: []string{"amount"}, Available: true},
			{Operation: Operation(PlayEditItem), Needs: []string{"item"}, Available: true},
			{Operation: Operation(PlayRemoveItem), ItemID: id, Available: true},
		}
	}
	if glaive.Item.Hand != model.HandMain || glaive.Item.Notes != "An heirloom." || glaive.Record.Hash != "h-glaive" || !reflect.DeepEqual(glaive.Commands, own("glaive-1")) {
		t.Fatalf("glaive: %s", raw(glaive))
	}
	rope := entry(t, view, "item:rope")
	if rope.Item.Container != "Backpack" || rope.Item.ContainerID != "pack" || rope.Item.TotalLb == nil || *rope.Item.TotalLb != 5 || rope.Item.Hand != "" {
		t.Fatalf("rope: %s", raw(rope))
	}
	tonic := entry(t, view, "item:tonic")
	if !tonic.Item.QuickUse || !tonic.Item.Attuned || !reflect.DeepEqual(tonic.Commands, append([]ViewCommand{{Operation: Operation(model.PlayConsumeItem), ItemID: "tonic", Spends: "item:tonic", Available: true}}, own("tonic")...)) {
		t.Fatalf("tonic: %s", raw(tonic))
	}
	if stone := entry(t, view, "item:stone"); stone.Record != nil || stone.Item.Location != "stored" || stone.Item.EachLb != nil {
		t.Fatalf("stone: %s", raw(stone))
	}
	coins := []string{}
	for _, current := range view.Entries {
		if current.Kind == ViewKindCoin {
			coins = append(coins, current.Name)
		}
	}
	// Every usual coin is listed, also one the character has none of.
	if !reflect.DeepEqual(coins, []string{"pp", "gp", "ep", "sp", "cp", "zz"}) {
		t.Fatal(coins)
	}
}

func TestTheSheetsOwnValuesAndMarks(t *testing.T) {
	view := wardenView()
	if !view.Playable || !view.Ready || view.ContractVersion != ViewVersion {
		t.Fatal(view.Playable, view.Ready, view.ContractVersion)
	}
	vitals := view.Vitals
	if vitals.HitPoints != 31 || vitals.MaxHitPoints != 44 || vitals.TemporaryHitPoints != 5 || vitals.ArmorClass != 18 || !vitals.Inspiration || vitals.D20Adjustment != -2 ||
		len(vitals.Marks) != 1 || vitals.Marks[0].Value != "armorClass" || vitals.Marks[0].Causes[0].Name != "Shrine blessing" {
		t.Fatalf("vitals: %s", raw(vitals))
	}
	identity := view.Identity
	if identity.Species.Name != "Human" || identity.Background.Name != "Sentinel" || identity.Background.Record.Hash != "h-sentinel" || identity.Size != "Medium" ||
		identity.Classes[0].Subclass.Name != "Oath of Dawn" || !reflect.DeepEqual(identity.Languages, []string{"Common"}) {
		t.Fatalf("identity: %s", raw(identity))
	}
	abilities := []string{}
	for _, current := range view.Entries {
		if current.Kind == ViewKindAbility {
			abilities = append(abilities, current.Name)
		}
	}
	if !reflect.DeepEqual(abilities, []string{"STR", "DEX", "CON", "INT", "WIS", "CHA", "LCK"}) {
		t.Fatal(abilities)
	}
	wisdom := entry(t, view, "ability:WIS")
	if !reflect.DeepEqual(wisdom.Ability, &ViewAbility{Score: 10, Save: 3, SaveProficient: true, SaveRoll: ViewAdvantage}) || wisdom.Marks[0].Value != "save" {
		t.Fatalf("wisdom: %s", raw(wisdom))
	}
	// An ability without a save row saves with its modifier.
	if constitution := entry(t, view, "ability:CON"); constitution.Ability.Save != 2 || entry(t, view, "ability:DEX").Ability.CheckRoll != ViewDisadvantage {
		t.Fatalf("constitution: %s", raw(constitution))
	}
	if stealth := entry(t, view, "skill:stealth"); stealth.Skill.Roll != ViewDisadvantage || stealth.Skill.Training != model.TrainingNone || len(stealth.Marks) != 1 {
		t.Fatalf("stealth: %s", raw(stealth))
	}
	if entry(t, view, "skill:arcana").Skill.Training != model.TrainingExpertise || entry(t, view, "skill:athletics").Skill.Training != model.TrainingProficient {
		t.Fatal("training")
	}
	if caster := entry(t, view, "caster:warden"); caster.Name != "Warden" || caster.Caster.SaveDC != 13 || caster.Marks[0].Value != "saveDC" {
		t.Fatalf("caster: %s", raw(caster))
	}
	poisoned := entry(t, view, "condition:poisoned")
	if poisoned.NameKey != "Poisoned" || !poisoned.Condition.Active || poisoned.Condition.Summary == "" || poisoned.Record.Hash != "h-conditions" || poisoned.Condition.MaximumLevel != 1 {
		t.Fatalf("poisoned: %s", raw(poisoned))
	}
	if oath := entry(t, view, "feature:oath-of-dawn"); !reflect.DeepEqual(oath.Record, &ViewRecord{Kind: "subclass", ID: "oath-of-dawn", Hash: "h-oath"}) ||
		entry(t, view, "feature:dawn-blade").Feature.Source != (ViewSource{Type: "subclass", ID: "oath-of-dawn", Name: "Oath of Dawn", Level: 3}) {
		t.Fatalf("oath: %s", raw(oath))
	}
	if len(view.ConditionOptions) != 2 || view.ConditionOptions[1].MaximumLevel != 6 || len(view.Commands) != 12 || view.Commands[4].Rest != model.RestShort {
		t.Fatalf("options: %s %s", raw(view.ConditionOptions), raw(view.Commands))
	}
	if !reflect.DeepEqual(view.Training, ViewTraining{Armor: []string{"light", "shield"}, Weapons: []string{"simple"}, Tools: []string{}, Names: map[string]string{}}) ||
		!reflect.DeepEqual(view.Defences, ViewDefences{Resistances: []string{"fire"}, DamageImmunities: []string{}, ConditionImmunities: []string{"frightened"}}) ||
		*view.Gear.Carrying != (ViewCarrying{WeightLb: 60, CapacityLb: 240}) || *view.Gear.Attunement != (ViewAttunement{Count: 1, Limit: 3}) {
		t.Fatalf("training: %s %s %s", raw(view.Training), raw(view.Defences), raw(view.Gear))
	}
}

func TestTrainingNamesSingleToolsAndWeapons(t *testing.T) {
	result := wardenResult()
	result.Sheet.Proficiencies.Weapons = []string{"simple", "long-hook"}
	result.Sheet.Proficiencies.Tools = []string{"brush-set", "unknown-kit"}
	for reference, name := range map[model.Reference]string{{Kind: "weapon", ID: "long-hook"}: "Long Hook", {Kind: "tool", ID: "brush-set"}: "Painter's Brushes"} {
		result.Evidence = append(result.Evidence, model.Evidence{Reference: reference, Name: name})
	}
	view := viewOf(result.Sheet, result.Inputs, result.Evidence, &result)
	if want := map[string]string{"long-hook": "Long Hook", "brush-set": "Painter's Brushes"}; !reflect.DeepEqual(view.Training.Names, want) {
		t.Fatalf("names: %v", view.Training.Names)
	}
}

func TestACharacterThatIsNotReadyAcceptsNoCommand(t *testing.T) {
	result := wardenResult()
	result.Ready = false
	view := viewOf(result.Sheet, result.Inputs, result.Evidence, &result)
	if !view.Playable || view.Ready {
		t.Fatal("an unfinished character is shown under the current rules, not ready", view.Playable, view.Ready)
	}
	commands := append([]ViewCommand{}, view.Commands...)
	for _, current := range view.Entries {
		commands = append(commands, current.Commands...)
	}
	if len(commands) < 10 {
		t.Fatal("the commands stay listed", len(commands))
	}
	for _, command := range commands {
		if command.Available {
			t.Fatalf("an unfinished character accepts %s", raw(command))
		}
	}
}

// Hit points and prepared spells are also set while a character is built.
func TestAnUnfinishedLegalCharacterTakesHitPoints(t *testing.T) {
	result := wardenResult()
	result.Ready, result.Guidance.CanSave = false, true
	available := func() map[Operation]bool {
		operations := map[Operation]bool{}
		for _, command := range viewOf(result.Sheet, result.Inputs, result.Evidence, &result).Commands {
			operations[command.Operation] = command.Available
		}
		return operations
	}
	if got := available(); !got[Operation(model.PlaySetHP)] || !got[Operation(model.PlaySetTemporaryHP)] || got[Operation(model.PlayDamage)] || got[Operation(model.PlayRest)] {
		t.Fatalf("available: %v", got)
	}
	// Without a class there is no maximum to set them against.
	result.Sheet = model.Sheet{Status: model.SheetNeedsChoices}
	if got := available(); got[Operation(model.PlaySetHP)] || !got[Operation(model.PlaySetTemporaryHP)] {
		t.Fatalf("available without a class: %v", got)
	}
}

// Without the current rules the view shows the saved sheet and accepts
// nothing: no spells to cast, no condition options, no commands, no marks.
func TestASavedSheetWithoutRulesIsShownButNotPlayable(t *testing.T) {
	result := wardenResult()
	saved := projectionOf(result)
	view := viewOf(saved.Sheet, result.Inputs, saved.Evidence, nil)
	if view.Playable || view.Ready || len(view.ConditionOptions) != 0 || len(view.Commands) != 0 || len(view.Vitals.Marks) != 0 {
		t.Fatalf("view: %s", raw(view))
	}
	for _, current := range view.Entries {
		if current.Kind == ViewKindSpell || current.Commands != nil || current.Marks != nil {
			t.Fatalf("a saved sheet offers %s", raw(current))
		}
	}
	// The rows themselves stay, with their links and records.
	if touch := entry(t, view, "use:wardens-touch"); touch.Record.Hash != "h-touch" || entry(t, view, "concentration").Links != nil {
		t.Fatalf("touch: %s", raw(touch))
	}
}

func validateResponse(t *testing.T, response Response) {
	t.Helper()
	document, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw(model.Schema(Response{}))))
	if err != nil {
		t.Fatal(err)
	}
	compiler := jsonschema.NewCompiler()
	compiler.DefaultDraft(jsonschema.Draft2020)
	if err := compiler.AddResource("file:///addon/contracts/character.response.schema.json", document); err != nil {
		t.Fatal(err)
	}
	schema, err := compiler.Compile("file:///addon/contracts/character.response.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	value, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw(response)))
	if err != nil {
		t.Fatal(err)
	}
	if err := schema.Validate(value); err != nil {
		t.Fatal("the answer does not match the response schema:", err)
	}
}

// A view is valid against the published schema whatever the character has,
// and never holds a null where a list belongs.
func TestEntriesListTheWorkersOwnCommands(t *testing.T) {
	view := wardenView()
	only := func(id string) ViewCommand {
		t.Helper()
		commands := []ViewCommand{}
		for _, command := range entry(t, view, id).Commands {
			if _, own := ownCommandFields[model.PlayOperation(command.Operation)]; own {
				commands = append(commands, command)
			}
		}
		if len(commands) == 0 || !commands[0].Available {
			t.Fatalf("%s: %s", id, raw(entry(t, view, id).Commands))
		}
		return commands[0]
	}
	if poisoned := only("condition:poisoned"); poisoned.Operation != Operation(PlaySetCondition) || poisoned.Key != "poisoned" || !reflect.DeepEqual(poisoned.Needs, []string{"level"}) {
		t.Fatalf("poisoned: %s", raw(poisoned))
	}
	if channel := only("use:channel"); channel.Operation != Operation(PlaySpendResource) || channel.Key != "channel" || !reflect.DeepEqual(channel.Needs, []string{"amount"}) {
		t.Fatalf("channel: %s", raw(channel))
	}
	if slot := only("slot:slot-1"); slot.Operation != Operation(PlaySpendResource) || slot.Key != "slot-1" {
		t.Fatalf("slot: %s", raw(slot))
	}
	if gold := only("coin:gp"); gold.Operation != Operation(PlayChangeCoins) || gold.Coin != "gp" || !reflect.DeepEqual(gold.Needs, []string{"amount"}) {
		t.Fatalf("gold: %s", raw(gold))
	}
	sheet := map[Operation]ViewCommand{}
	for _, command := range view.Commands {
		sheet[command.Operation] = command
	}
	if inspire := sheet[Operation(PlaySetInspiration)]; inspire.Enabled == nil || *inspire.Enabled == view.Vitals.Inspiration || !inspire.Available {
		t.Fatalf("inspiration: %s", raw(inspire))
	}
	// Coins count toward carried weight, so the command offered leaves them out.
	if weight := sheet[Operation(PlaySetCoinWeight)]; weight.Enabled == nil || *weight.Enabled || !weight.Available {
		t.Fatalf("coin weight: %s", raw(weight))
	}
	for operation, needs := range map[model.PlayOperation]string{PlayAddItem: "item", PlayPutContainer: "container", PlayRemoveContainer: "key", PlaySetQuickUse: "itemIds"} {
		if command := sheet[Operation(operation)]; !reflect.DeepEqual(command.Needs, []string{needs}) || !command.Available {
			t.Fatalf("%s: %s", operation, raw(command))
		}
	}
}

func TestAViewMatchesTheResponseSchema(t *testing.T) {
	full := wardenView()
	blank := viewOf(model.Sheet{Status: model.SheetNeedsChoices}, model.Blank(), nil, nil)
	for _, view := range []View{full, blank} {
		validateResponse(t, Response{ContractVersion: "character-response.v3", Status: "ready", Key: "hero", ActorID: "player-one", Role: "player", View: &view})
		if strings.Contains(string(raw(view)), "null") {
			t.Fatalf("the view holds a null: %s", raw(view))
		}
	}
	// A blank character has only its empty purse, which accepts nothing without rules.
	if blank.Gear.Attunement != nil || len(blank.Entries) != len(coinOrder) || blank.Entries[0].Commands != nil || blank.Identity.Species != nil {
		t.Fatalf("a blank character shows %s", raw(blank))
	}
}

func TestAPlayAnswerCarriesTheViewInsteadOfTheStateAndEvaluation(t *testing.T) {
	c, _, engine, meta := fixture(t)
	if missing, err := invoke(t, c, meta, "load", Request{View: true}); err != nil || missing.View != nil || missing.Inputs != nil || missing.State != nil || missing.Evaluation != nil {
		t.Fatalf("a character without a sheet: %+v %v", missing, err)
	}
	input := model.Blank()
	input.Play.Currency["gp"] = 7
	saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "first-save", Inputs: &input, View: true})
	if err != nil || saved.Status != "ready" || saved.State != nil || saved.Evaluation != nil || saved.View == nil || !saved.View.Playable || saved.Revision != 1 {
		t.Fatalf("save: %+v %v", saved, err)
	}
	if saved.Inputs == nil || saved.Inputs.Play.Currency["gp"] != 7 || entry(t, *saved.View, "coin:gp").Coin.Amount != 7 {
		t.Fatalf("save: %s", raw(saved))
	}
	validateResponse(t, saved)
	// The same answer without the flag is the one existing clients know.
	loaded, err := invoke(t, c, meta, "load", Request{})
	if err != nil || loaded.View != nil || loaded.Inputs != nil || loaded.State == nil || loaded.Evaluation == nil {
		t.Fatalf("load: %+v %v", loaded, err)
	}
	// A receipt of a repeated save confirms it without the current rules.
	receipt, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "first-save", ExpectedRevision: 1, Inputs: &input, View: true})
	if err != nil || receipt.View == nil || receipt.View.Playable {
		t.Fatalf("receipt: %+v %v", receipt, err)
	}
	// Changed rules that need a review show the saved sheet until they are adopted.
	engine.generation, engine.notice = "engine-two", "raised-by-the-new-rules"
	changed, err := invoke(t, c, meta, "load", Request{View: true})
	if err != nil || !changed.RulesChanged || changed.View == nil || changed.View.Playable {
		t.Fatalf("changed rules: %+v %v", changed, err)
	}
	// A change the rules refuse shows the saved sheet, not the refused one.
	engine.generation, engine.notice = "engine-one", ""
	engine.inspect = func(model.Inputs) []model.Issue { return []model.Issue{{ID: "blocked", Severity: "blocker"}} }
	input.Play.Currency["gp"] = 99
	refused, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "second-save", ExpectedRevision: 1, Inputs: &input, View: true})
	if err != nil || refused.Status != "invalid" || refused.View == nil || refused.View.Playable || entry(t, *refused.View, "coin:gp").Coin.Amount != 7 {
		t.Fatalf("refused: %+v %v", refused, err)
	}
	engine.unavailable = true
	offline, err := invoke(t, c, meta, "load", Request{View: true})
	if err != nil || offline.Status != "unavailable" || offline.View == nil || offline.View.Playable {
		t.Fatalf("without rules: %+v %v", offline, err)
	}
}
