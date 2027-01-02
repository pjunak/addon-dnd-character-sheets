package character

import (
	"encoding/json"
	"slices"
	"sort"

	model "github.com/pjunak/addon-dnd-engine/character"
)

// ViewVersion is the contract version of the play view.
const ViewVersion = "character-view.v1"

// View is the play view of a character: what a sheet shows in play and what
// it accepts now, worked out once here instead of by every client. It carries
// no explanations, Builder guidance or rules text; a client fetches a record's
// text by its reference and keeps it by its hash.
type View struct {
	ContractVersion string `json:"contractVersion"`
	// Playable is false when the view shows the saved sheet without the
	// current rules: after changed rules, without compatible rules, or in a
	// receipt that only confirms a save. It then lists no castable spells,
	// condition options or commands, and no temporary-effect marks.
	Playable bool `json:"playable"`
	// Ready means the character is complete under the current rules.
	// Sheet-owned commands can be available even before completion.
	Ready    bool         `json:"ready"`
	Identity ViewIdentity `json:"identity"`
	Vitals   ViewVitals   `json:"vitals"`
	Gear     ViewGear     `json:"gear"`
	Training ViewTraining `json:"training"`
	Defences ViewDefences `json:"defences"`
	// Entries are the rows of a sheet. Their order is the sheet's own: by kind,
	// then as the rules list them.
	Entries []ViewEntry `json:"entries"`
	// ConditionOptions are the conditions that can be added.
	ConditionOptions []ViewConditionOption `json:"conditionOptions"`
	// Commands are the play commands the sheet as a whole accepts.
	Commands []ViewCommand `json:"commands"`
}

// ViewKind names what an entry is. An entry carries exactly one detail block,
// in the property of the same name.
type ViewKind string

const (
	ViewKindAbility       ViewKind = "ability"
	ViewKindSkill         ViewKind = "skill"
	ViewKindSense         ViewKind = "sense"
	ViewKindAttack        ViewKind = "attack"
	ViewKindUse           ViewKind = "use"
	ViewKindSlot          ViewKind = "slot"
	ViewKindHitDice       ViewKind = "hitDice"
	ViewKindSwitch        ViewKind = "switch"
	ViewKindConcentration ViewKind = "concentration"
	ViewKindCondition     ViewKind = "condition"
	ViewKindCaster        ViewKind = "caster"
	ViewKindSpell         ViewKind = "spell"
	ViewKindItem          ViewKind = "item"
	ViewKindFeature       ViewKind = "feature"
	ViewKindFeat          ViewKind = "feat"
	ViewKindCoin          ViewKind = "coin"
)

// viewKinds is the only list of entry kinds, in the order entries appear.
var viewKinds = []ViewKind{
	ViewKindAbility, ViewKindSkill, ViewKindSense, ViewKindAttack, ViewKindUse, ViewKindSlot, ViewKindHitDice, ViewKindSwitch,
	ViewKindConcentration, ViewKindCondition, ViewKindCaster, ViewKindSpell, ViewKindItem, ViewKindFeature, ViewKindFeat, ViewKindCoin,
}

func (ViewKind) EnumValues() []string {
	values := make([]string, 0, len(viewKinds))
	for _, kind := range viewKinds {
		values = append(values, string(kind))
	}
	sort.Strings(values)
	return values
}

// ViewEntry is one row. ID is stable across answers ("item:sword",
// "use:channel-divinity"), so a client can keep a row open while the sheet
// changes. Links are the IDs of the entries it belongs with: a limited use and
// its feature, an attack and its item. Record is its rules record.
type ViewEntry struct {
	ID   string   `json:"id"`
	Kind ViewKind `json:"kind"`
	// Name is the rules data's or the player's own; NameKey is its key in the
	// rules data's catalog when it has one.
	Name     string        `json:"name"`
	NameKey  string        `json:"nameKey,omitempty"`
	Record   *ViewRecord   `json:"record,omitempty"`
	Links    []string      `json:"links,omitempty"`
	Marks    []ViewMark    `json:"marks,omitempty"`
	Commands []ViewCommand `json:"commands,omitempty"`

	Ability       *ViewAbility       `json:"ability,omitempty"`
	Skill         *ViewSkill         `json:"skill,omitempty"`
	Sense         *ViewSense         `json:"sense,omitempty"`
	Attack        *ViewAttack        `json:"attack,omitempty"`
	Use           *ViewUse           `json:"use,omitempty"`
	Slot          *ViewSlot          `json:"slot,omitempty"`
	HitDice       *ViewHitDice       `json:"hitDice,omitempty"`
	Switch        *ViewSwitch        `json:"switch,omitempty"`
	Concentration *ViewConcentration `json:"concentration,omitempty"`
	Condition     *ViewCondition     `json:"condition,omitempty"`
	Caster        *ViewCaster        `json:"caster,omitempty"`
	Spell         *ViewSpell         `json:"spell,omitempty"`
	Item          *ViewItem          `json:"item,omitempty"`
	Feature       *ViewFeature       `json:"feature,omitempty"`
	Feat          *ViewFeat          `json:"feat,omitempty"`
	Coin          *ViewCoin          `json:"coin,omitempty"`
}

// ViewRecord refers to a rules record. Hash is the record's content hash when
// the sheet's evidence has it; a client keeps fetched text by it.
type ViewRecord struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
	Hash string `json:"hash,omitempty"`
}

// ViewMark is a value temporary play state changes now. Value names the
// block's or the vitals' property it marks ("toHit", "armorClass").
type ViewMark struct {
	Value  string              `json:"value"`
	Tone   model.EffectTone    `json:"tone"`
	Causes []model.EffectCause `json:"causes"`
}

// ViewRoll is a roll's net mark, after Advantage and Disadvantage cancelled.
type ViewRoll string

const (
	ViewAdvantage    ViewRoll = "advantage"
	ViewDisadvantage ViewRoll = "disadvantage"
)

func (ViewRoll) EnumValues() []string {
	return []string{string(ViewAdvantage), string(ViewDisadvantage)}
}

// ViewWay is how a cast command spends: a free use, at will, without a slot,
// a spell slot or as a ritual.
type ViewWay string

const (
	ViewWayFree   ViewWay = "free"
	ViewWayAtWill ViewWay = "atWill"
	ViewWayNoSlot ViewWay = "noSlot"
	ViewWaySlot   ViewWay = "slot"
	ViewWayRitual ViewWay = "ritual"
)

// viewWays lists the ways in the order a spell's commands appear.
var viewWays = []ViewWay{ViewWayFree, ViewWayAtWill, ViewWayNoSlot, ViewWaySlot, ViewWayRitual}

func (ViewWay) EnumValues() []string {
	values := make([]string, 0, len(viewWays))
	for _, way := range viewWays {
		values = append(values, string(way))
	}
	sort.Strings(values)
	return values
}

// ViewCommand is a play command an entry or the sheet accepts. Its fields are
// the play command's own, already filled in; Needs names those the caller
// supplies (an amount, a rolled result, a condition's level). Spends is the
// entry one use is taken from. A command that cannot run now stays listed
// with Available false.
type ViewCommand struct {
	Operation Operation      `json:"operation"`
	Rest      model.RestKind `json:"rest,omitempty"`
	Key       string         `json:"key,omitempty"`
	// Enabled is what a feature switch would be set to.
	Enabled *bool  `json:"enabled,omitempty"`
	ClassID string `json:"classId,omitempty"`
	Ref     string `json:"ref,omitempty"`
	// Slot is the slot or use a cast spends; "" casts without one.
	Slot   *string  `json:"slot,omitempty"`
	ItemID string   `json:"itemId,omitempty"`
	Coin   string   `json:"coin,omitempty"`
	Needs  []string `json:"needs,omitempty"`
	Way    ViewWay  `json:"way,omitempty"`
	Spends string   `json:"spends,omitempty"`
	// Cost is how many uses a cast spends, when it spends uses of a source
	// that has several, such as a wand's charges.
	Cost int `json:"cost,omitempty"`
	// Item is the magic item that casts the spell; CastLevel and SaveDC are its
	// own, when it has them.
	Item      string `json:"item,omitempty"`
	CastLevel int    `json:"castLevel,omitempty"`
	SaveDC    int    `json:"saveDC,omitempty"`
	Available bool   `json:"available"`
	// Reason is the rules' reason code when an item cannot be used.
	Reason string `json:"reason,omitempty"`
}

type ViewIdentity struct {
	Species    *ViewNamed  `json:"species,omitempty"`
	Background *ViewNamed  `json:"background,omitempty"`
	Size       string      `json:"size,omitempty"`
	Classes    []ViewClass `json:"classes"`
	Languages  []string    `json:"languages"`
}

type ViewNamed struct {
	ID     string      `json:"id"`
	Name   string      `json:"name"`
	Record *ViewRecord `json:"record,omitempty"`
}

type ViewClass struct {
	ClassID  string      `json:"classId"`
	Name     string      `json:"name"`
	Level    int         `json:"level"`
	Record   *ViewRecord `json:"record,omitempty"`
	Subclass *ViewNamed  `json:"subclass,omitempty"`
}

// ViewVitals are the values a glance shows. Marks name them by property.
type ViewVitals struct {
	HitPoints          int        `json:"hitPoints"`
	MaxHitPoints       int        `json:"maxHitPoints"`
	TemporaryHitPoints int        `json:"temporaryHitPoints"`
	ArmorClass         int        `json:"armorClass"`
	Speed              int        `json:"speed"`
	Initiative         int        `json:"initiative"`
	InitiativeRoll     ViewRoll   `json:"initiativeRoll,omitempty"`
	ProficiencyBonus   int        `json:"proficiencyBonus"`
	PassivePerception  int        `json:"passivePerception"`
	Inspiration        bool       `json:"inspiration"`
	D20Adjustment      int        `json:"d20Adjustment,omitempty"`
	Marks              []ViewMark `json:"marks,omitempty"`
}

type ViewGear struct {
	Carrying   *ViewCarrying   `json:"carrying,omitempty"`
	Attunement *ViewAttunement `json:"attunement,omitempty"`
}

type ViewCarrying struct {
	WeightLb   float64 `json:"weightLb"`
	CapacityLb float64 `json:"capacityLb"`
}

type ViewAttunement struct {
	Count int  `json:"count"`
	Limit int  `json:"limit"`
	Over  bool `json:"over"`
}

// ViewTraining lists armor, weapon and tool training by ID. Names has the
// rules' name of each single tool or weapon; a category such as simple
// weapons has none, and a client words it.
type ViewTraining struct {
	Armor   []string          `json:"armor"`
	Weapons []string          `json:"weapons"`
	Tools   []string          `json:"tools"`
	Names   map[string]string `json:"names,omitempty"`
}

type ViewDefences struct {
	Resistances         []string `json:"resistances"`
	DamageImmunities    []string `json:"damageImmunities"`
	ConditionImmunities []string `json:"conditionImmunities"`
}

type ViewConditionOption struct {
	ID           string      `json:"id"`
	Name         string      `json:"name"`
	NameKey      string      `json:"nameKey,omitempty"`
	Summary      string      `json:"summary"`
	MaximumLevel int         `json:"maximumLevel"`
	CanAdd       bool        `json:"canAdd"`
	Record       *ViewRecord `json:"record,omitempty"`
}

// ViewSource is where a feature, a use or a switch comes from.
type ViewSource struct {
	Type  string `json:"type"`
	ID    string `json:"id,omitempty"`
	Name  string `json:"name,omitempty"`
	Level int    `json:"level,omitempty"`
}

type ViewAbility struct {
	Score          int      `json:"score"`
	Modifier       int      `json:"modifier"`
	CheckRoll      ViewRoll `json:"checkRoll,omitempty"`
	Save           int      `json:"save"`
	SaveProficient bool     `json:"saveProficient"`
	SaveRoll       ViewRoll `json:"saveRoll,omitempty"`
}

type ViewSkill struct {
	Ability  string                 `json:"ability"`
	Bonus    int                    `json:"bonus"`
	Training model.ProficiencyLevel `json:"training"`
	Roll     ViewRoll               `json:"roll,omitempty"`
}

type ViewSense struct {
	Range int `json:"range"`
}

type ViewAttack struct {
	ToHit           int      `json:"toHit"`
	Roll            ViewRoll `json:"roll,omitempty"`
	Damage          string   `json:"damage"`
	DamageType      string   `json:"damageType"`
	VersatileDamage string   `json:"versatileDamage,omitempty"`
	// ExtraDamage is what a magic weapon's hit adds beside Damage.
	ExtraDamage   []model.ExtraDamage `json:"extraDamage,omitempty"`
	Properties    []string            `json:"properties"`
	Mastery       string              `json:"mastery,omitempty"`
	MasteryUsable bool                `json:"masteryUsable"`
	Reach         int                 `json:"reach,omitempty"`
	Range         *ViewRange          `json:"range,omitempty"`
	// Ammunition is what the character carries for this weapon, each with the
	// totals of an attack made with it.
	Ammunition []model.Ammunition `json:"ammunition,omitempty"`
}

type ViewRange struct {
	Normal int  `json:"normal"`
	Long   int  `json:"long"`
	Thrown bool `json:"thrown"`
}

// ViewUse is a limited use: a pool of uses or points, or a granted spell's
// free casts. Resource is the rules' kind of it.
type ViewUse struct {
	Resource string           `json:"resource"`
	Maximum  int              `json:"maximum"`
	Left     int              `json:"left"`
	Spent    int              `json:"spent"`
	Recharge []model.Recharge `json:"recharge"`
	Source   ViewSource       `json:"source"`
}

type ViewSlot struct {
	Level   int  `json:"level"`
	Maximum int  `json:"maximum"`
	Left    int  `json:"left"`
	Pact    bool `json:"pact"`
}

type ViewHitDice struct {
	Die     string `json:"die"`
	Maximum int    `json:"maximum"`
	Left    int    `json:"left"`
	Spent   int    `json:"spent"`
}

type ViewSwitch struct {
	Active bool       `json:"active"`
	Source ViewSource `json:"source"`
}

// ViewConcentration is the spell being concentrated on. SaveDC is the save
// waiting after damage; zero means none is.
type ViewConcentration struct {
	Ref         string `json:"ref"`
	SaveAbility string `json:"saveAbility,omitempty"`
	SaveBonus   *int   `json:"saveBonus,omitempty"`
	SaveDC      int    `json:"saveDC,omitempty"`
}

// ViewCondition is a condition on the character. Active is false while the
// character is immune to it or it does not apply.
type ViewCondition struct {
	Level        int    `json:"level"`
	MaximumLevel int    `json:"maximumLevel"`
	Active       bool   `json:"active"`
	Granted      bool   `json:"granted"`
	Summary      string `json:"summary"`
}

type ViewCaster struct {
	Level         int    `json:"level"`
	Ability       string `json:"ability"`
	SaveDC        int    `json:"saveDC"`
	SpellAttack   int    `json:"spellAttack"`
	PreparedCount int    `json:"preparedCount"`
	PreparedLimit int    `json:"preparedLimit"`
}

// ViewSpell is a spell the character can cast; its commands are every way to
// cast it now. Level 0 is a cantrip.
type ViewSpell struct {
	Level         int      `json:"level"`
	School        string   `json:"school,omitempty"`
	CastingTime   string   `json:"castingTime,omitempty"`
	Range         string   `json:"range,omitempty"`
	Duration      string   `json:"duration,omitempty"`
	Components    []string `json:"components"`
	Material      string   `json:"material,omitempty"`
	Concentration bool     `json:"concentration"`
	Ritual        bool     `json:"ritual"`
}

// ViewItem is an inventory item. Hand is the hand holding it; Container is
// the name of the container it is in.
type ViewItem struct {
	Quantity      int        `json:"quantity"`
	Location      string     `json:"location"`
	Hand          model.Hand `json:"hand,omitempty"`
	ContainerID   string     `json:"containerId,omitempty"`
	Container     string     `json:"container,omitempty"`
	BodyPlacement string     `json:"bodyPlacement,omitempty"`
	Attuned       bool       `json:"attuned"`
	QuickUse      bool       `json:"quickUse"`
	Notes         string     `json:"notes,omitempty"`
	EachLb        *float64   `json:"eachLb,omitempty"`
	TotalLb       *float64   `json:"totalLb,omitempty"`
}

type ViewFeature struct {
	Source   ViewSource `json:"source"`
	Category string     `json:"category,omitempty"`
	Count    int        `json:"count,omitempty"`
}

type ViewFeat struct {
	Count int `json:"count"`
}

type ViewCoin struct {
	Amount float64 `json:"amount"`
}

// abilityOrder is the order ability entries appear in; others follow by ID.
var abilityOrder = []string{"STR", "DEX", "CON", "INT", "WIS", "CHA"}

// coinOrder is the order coin entries appear in; others follow by ID.
var coinOrder = []string{"pp", "gp", "ep", "sp", "cp"}

// viewBuilder holds what one view is built from.
type viewBuilder struct {
	sheet    model.Sheet
	calc     *model.Calculation
	inputs   model.Inputs
	evidence map[model.Reference]model.Evidence
	// live is the evaluation of the current rules; nil when the view shows a
	// saved sheet without them.
	live  *model.Result
	marks map[string][]model.TemporaryEffect
}

// own is one of the worker's own commands as an entry lists it; they need a
// character the rules let be saved, not a finished one.
func (b *viewBuilder) own(command ViewCommand) []ViewCommand {
	if b.live == nil {
		return nil
	}
	command.Available = saveable(*b.live)
	return []ViewCommand{command}
}

// viewOf builds the play view of sheet. With live, the evaluation under the
// current rules, it lists castable spells, condition options and commands;
// without it the view shows the saved sheet and accepts nothing.
func viewOf(sheet model.Sheet, inputs model.Inputs, evidence []model.Evidence, live *model.Result) View {
	builder := viewBuilder{sheet: sheet, calc: sheet.Calculation, inputs: inputs, evidence: map[model.Reference]model.Evidence{}, live: live, marks: map[string][]model.TemporaryEffect{}}
	if builder.calc == nil {
		// A character without a class has no calculation yet.
		builder.calc = &model.Calculation{}
	}
	for _, entry := range evidence {
		builder.evidence[entry.Reference] = entry
	}
	for _, effect := range sheet.TemporaryEffects {
		builder.marks[effect.Path] = append(builder.marks[effect.Path], effect)
	}
	return builder.view()
}

// playAnswer turns an answer into the play answer: the play view and the
// authored inputs instead of the saved state and the evaluation. The view
// follows the evaluation only when it is the saved character under adopted
// rules; a refused or unadopted change shows the saved sheet as it is.
func playAnswer(response Response) Response {
	state, evaluation := response.State, response.Evaluation
	response.State, response.Evaluation = nil, nil
	if state == nil {
		return response
	}
	sheet, evidence := state.Projection.Sheet, state.Projection.Evidence
	if evaluation != nil && (response.Status != "ready" || response.RulesChanged) {
		evaluation = nil
	}
	if evaluation != nil {
		sheet, evidence = evaluation.Sheet, evaluation.Evidence
	}
	view := viewOf(sheet, state.Inputs, evidence, evaluation)
	response.View, response.Inputs = &view, &state.Inputs
	return response
}

func (b *viewBuilder) view() View {
	view := View{
		ContractVersion:  ViewVersion,
		Playable:         b.live != nil,
		Ready:            b.live != nil && b.live.Ready,
		Identity:         b.identity(),
		Vitals:           b.vitals(),
		Training:         b.training(),
		Defences:         ViewDefences{Resistances: texts(b.calc.Resistances), DamageImmunities: texts(b.calc.DamageImmunities), ConditionImmunities: texts(b.calc.ConditionImmunities)},
		Entries:          []ViewEntry{},
		ConditionOptions: []ViewConditionOption{},
		Commands:         []ViewCommand{},
	}
	if carrying := b.sheet.Carrying; carrying != nil {
		view.Gear.Carrying = &ViewCarrying{WeightLb: carrying.WeightLb, CapacityLb: carrying.CapacityLb}
	}
	if b.sheet.Calculation != nil {
		view.Gear.Attunement = &ViewAttunement{Count: b.calc.Attunement.Count, Limit: b.calc.Attunement.Limit, Over: b.calc.Attunement.Over}
	}
	spells := b.spells()
	for _, entries := range [][]ViewEntry{
		b.abilities(), b.skills(), b.senses(), b.attacks(), b.uses(), b.slots(), b.hitDice(), b.switches(),
		b.concentration(spells), b.conditions(), b.casters(), spells, b.items(), b.features(), b.feats(), b.coins(),
	} {
		view.Entries = append(view.Entries, entries...)
	}
	if b.live != nil {
		for _, option := range b.live.Guidance.Conditions.Options {
			reference := option.Reference
			view.ConditionOptions = append(view.ConditionOptions, ViewConditionOption{
				ID: option.ID, Name: option.Name, NameKey: option.LabelKey, Summary: option.Summary,
				MaximumLevel: max(option.MaximumLevel, 1), CanAdd: option.CanAdd, Record: b.record(reference.Kind, reference.ID),
			})
		}
		ready, legal := b.live.Ready, saveable(*b.live)
		view.Commands = []ViewCommand{
			{Operation: Operation(model.PlayDamage), Needs: []string{"amount"}, Available: ready},
			{Operation: Operation(model.PlayHeal), Needs: []string{"amount"}, Available: ready},
			// These need no finished character, only a legal one.
			{Operation: Operation(model.PlaySetTemporaryHP), Needs: []string{"amount"}, Available: legal},
			{Operation: Operation(model.PlaySetHP), Needs: []string{"amount"}, Available: legal && b.live.Sheet.Calculation != nil},
			{Operation: Operation(model.PlayRest), Rest: model.RestShort, Available: ready},
			{Operation: Operation(model.PlayRest), Rest: model.RestLong, Available: ready},
		}
		inspired := !view.Vitals.Inspiration
		// Coins count toward carried weight unless that was switched off.
		coinWeight := b.inputs.Play.CoinWeight != nil && !*b.inputs.Play.CoinWeight
		for _, command := range []ViewCommand{
			{Operation: Operation(PlaySetInspiration), Enabled: &inspired},
			{Operation: Operation(PlaySetCoinWeight), Enabled: &coinWeight},
			{Operation: Operation(PlayAddItem), Needs: []string{"item"}},
			{Operation: Operation(PlayPutContainer), Needs: []string{"container"}},
			{Operation: Operation(PlayRemoveContainer), Needs: []string{"key"}},
			{Operation: Operation(PlaySetQuickUse), Needs: []string{"itemIds"}},
		} {
			view.Commands = append(view.Commands, b.own(command)...)
		}
	}
	return view
}

// texts is a list as JSON needs it: never null, without empty names.
func texts(values []string) []string {
	result := make([]string, 0, len(values))
	for _, value := range values {
		if value != "" {
			result = append(result, value)
		}
	}
	return result
}

func sortedKeys[V any](values map[string]V) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// ordered puts the keys named in first in that order, then the others by name.
func ordered[V any](values map[string]V, first []string) []string {
	keys := []string{}
	for _, key := range first {
		if _, ok := values[key]; ok {
			keys = append(keys, key)
		}
	}
	for _, key := range sortedKeys(values) {
		if !slices.Contains(first, key) {
			keys = append(keys, key)
		}
	}
	return keys
}

func rollOf(advantage, disadvantage bool) ViewRoll {
	switch {
	case advantage == disadvantage:
		return ""
	case advantage:
		return ViewAdvantage
	default:
		return ViewDisadvantage
	}
}

// record refers to a rules record, with its hash when the evidence has it.
func (b *viewBuilder) record(kind, id string) *ViewRecord {
	if kind == "" || id == "" {
		return nil
	}
	return &ViewRecord{Kind: kind, ID: id, Hash: b.evidence[model.Reference{Kind: kind, ID: id}].Hash}
}

// recordName is a record's name from the evidence, or fallback.
func (b *viewBuilder) recordName(kind, id, fallback string) string {
	if name := b.evidence[model.Reference{Kind: kind, ID: id}].Name; name != "" {
		return name
	}
	return fallback
}

func (b *viewBuilder) training() ViewTraining {
	trained := b.calc.Proficiencies
	training := ViewTraining{Armor: texts(trained.Armor), Weapons: texts(trained.Weapons), Tools: texts(trained.Tools), Names: map[string]string{}}
	for kind, ids := range map[string][]string{"weapon": trained.Weapons, "tool": trained.Tools} {
		for _, id := range ids {
			if name := b.recordName(kind, id, ""); name != "" {
				training.Names[id] = name
			}
		}
	}
	return training
}

// marked collects the marks on an entry's values. Each pair is an Engine path
// and the name of the value it marks; row is the entry's row key, "" when the
// path names the value by itself.
func (b *viewBuilder) marked(row string, pairs ...string) []ViewMark {
	var marks []ViewMark
	for index := 0; index+1 < len(pairs); index += 2 {
		for _, effect := range b.marks[pairs[index]] {
			if effect.Row == row {
				marks = append(marks, ViewMark{Value: pairs[index+1], Tone: effect.Tone, Causes: effect.Causes})
			}
		}
	}
	return marks
}

func (b *viewBuilder) className(classID string) string {
	for _, class := range b.calc.Classes {
		if class.ClassID == classID {
			return class.Name
		}
	}
	return ""
}

func (b *viewBuilder) source(source model.Source) ViewSource {
	name := source.Name
	if source.ID != "" {
		if source.Type == model.SourceClass && b.className(source.ID) != "" {
			name = b.className(source.ID)
		} else {
			name = b.recordName(string(source.Type), source.ID, name)
		}
	}
	return ViewSource{Type: string(source.Type), ID: source.ID, Name: name, Level: source.Level}
}

// featureOf is the feature a limited use or a switch belongs to: the one its
// source names, or the one of the same name from the same class, subclass,
// species or feat (Lay on Hands is a use and a Paladin feature).
func (b *viewBuilder) featureOf(name string, source model.Source) *model.SheetFeature {
	for index := range b.calc.Features {
		feature := &b.calc.Features[index]
		if source.Type == model.SourceFeature {
			if feature.ID == source.ID {
				return feature
			}
		} else if feature.Name == name && feature.Source.Type == source.Type && feature.Source.ID == source.ID {
			return feature
		}
	}
	return nil
}

func featureKind(feature model.SheetFeature) string {
	if feature.Kind != "" {
		return feature.Kind
	}
	return "feature"
}

// belongsTo links an entry to its feature and names the feature's record.
func (b *viewBuilder) belongsTo(entry *ViewEntry, name string, source model.Source) {
	feature := b.featureOf(name, source)
	switch {
	case feature != nil:
		entry.Links = append(entry.Links, "feature:"+feature.ID)
		entry.Record = b.record(featureKind(*feature), feature.ID)
	case source.Type == model.SourceFeature:
		entry.Record = b.record("feature", source.ID)
	}
}

func (b *viewBuilder) identity() ViewIdentity {
	identity := ViewIdentity{Size: b.calc.Derived.Size, Classes: []ViewClass{}, Languages: texts(b.calc.Languages)}
	if species := b.calc.Species; species != nil && species.ID != "" {
		identity.Species = &ViewNamed{ID: species.ID, Name: b.recordName("species", species.ID, cmpOr(species.Name, species.ID)), Record: b.record("species", species.ID)}
	}
	if background := b.inputs.Build.Background; background != "" {
		identity.Background = &ViewNamed{ID: background, Name: b.recordName("background", background, background), Record: b.record("background", background)}
	}
	for _, class := range b.calc.Classes {
		entry := ViewClass{ClassID: class.ClassID, Name: cmpOr(class.Name, class.ClassID), Level: class.Level, Record: b.record("class", class.ClassID)}
		if class.Subclass != "" {
			entry.Subclass = &ViewNamed{ID: class.Subclass, Name: b.recordName("subclass", class.Subclass, class.Subclass), Record: b.record("subclass", class.Subclass)}
		}
		identity.Classes = append(identity.Classes, entry)
	}
	return identity
}

func cmpOr(value, fallback string) string {
	if value != "" {
		return value
	}
	return fallback
}

func (b *viewBuilder) vitals() ViewVitals {
	derived := b.calc.Derived
	return ViewVitals{
		HitPoints: b.inputs.Play.HP, MaxHitPoints: derived.MaxHP, TemporaryHitPoints: b.inputs.Play.TemporaryHP,
		ArmorClass: derived.ArmorClass, Speed: derived.Speed, Initiative: derived.Initiative,
		InitiativeRoll:   rollOf(b.calc.InitiativeAdvantage, b.calc.InitiativeDisadvantage),
		ProficiencyBonus: derived.ProficiencyBonus, PassivePerception: derived.PassivePerception,
		Inspiration: b.sheet.Inspiration, D20Adjustment: b.sheet.ConditionEffects.D20Adjustment,
		Marks: b.marked("",
			"derived.maxHp", "maxHitPoints", "derived.armorClass", "armorClass", "derived.speed", "speed",
			"derived.initiative", "initiative", "derived.passivePerception", "passivePerception"),
	}
}

func (b *viewBuilder) abilities() []ViewEntry {
	entries := []ViewEntry{}
	for _, id := range ordered(b.calc.Abilities, abilityOrder) {
		score, save := b.calc.Abilities[id], b.calc.Saves[id]
		entry := ViewEntry{ID: "ability:" + id, Kind: ViewKindAbility, Name: id, Ability: &ViewAbility{
			Score: score.Score, Modifier: score.Mod, CheckRoll: rollOf(score.CheckAdvantage, score.CheckDisadvantage),
			Save: score.Mod, SaveRoll: rollOf(save.Advantage, save.Disadvantage),
		}}
		if _, saved := b.calc.Saves[id]; saved {
			entry.Ability.Save, entry.Ability.SaveProficient = save.Total, save.Proficient
		}
		entry.Marks = b.marked("", "abilities."+id+".mod", "modifier", "saves."+id+".total", "save")
		entries = append(entries, entry)
	}
	return entries
}

func (b *viewBuilder) skills() []ViewEntry {
	entries := []ViewEntry{}
	for _, id := range sortedKeys(b.calc.Skills) {
		skill := b.calc.Skills[id]
		training := model.TrainingNone
		switch {
		case skill.Expertise:
			training = model.TrainingExpertise
		case skill.Proficient:
			training = model.TrainingProficient
		}
		entries = append(entries, ViewEntry{
			ID: "skill:" + id, Kind: ViewKindSkill, Name: id, Marks: b.marked("", "skills."+id+".total", "bonus"),
			Skill: &ViewSkill{Ability: skill.Ability, Bonus: skill.Total, Training: training, Roll: rollOf(skill.Advantage, skill.Disadvantage)},
		})
	}
	return entries
}

func (b *viewBuilder) senses() []ViewEntry {
	entries := []ViewEntry{}
	for _, id := range sortedKeys(b.calc.Senses) {
		entries = append(entries, ViewEntry{
			ID: "sense:" + id, Kind: ViewKindSense, Name: id, Marks: b.marked("", "senses."+id, "range"),
			Sense: &ViewSense{Range: b.calc.Senses[id]},
		})
	}
	return entries
}

func (b *viewBuilder) item(id string) *model.Item {
	for index := range b.inputs.Play.Inventory {
		if b.inputs.Play.Inventory[index].ID == id {
			return &b.inputs.Play.Inventory[index]
		}
	}
	return nil
}

func (b *viewBuilder) attacks() []ViewEntry {
	entries := []ViewEntry{}
	roll := rollOf(b.calc.AttackAdvantage, b.calc.AttackDisadvantage)
	for _, attack := range b.calc.Weapons {
		key := model.AttackKey(attack)
		entry := ViewEntry{ID: "attack:" + key, Kind: ViewKindAttack, Name: attack.Name, Attack: &ViewAttack{
			ToHit: attack.AttackBonus, Roll: roll, Damage: attack.Damage, DamageType: attack.DamageType,
			Properties: texts(attack.Properties), Mastery: attack.Mastery, MasteryUsable: attack.MasteryActive, Reach: attack.Reach,
			ExtraDamage: attack.ExtraDamage, Ammunition: attack.Ammunition,
		}}
		if attack.VersatileDamage != nil {
			entry.Attack.VersatileDamage = *attack.VersatileDamage
		}
		if attack.Range != nil {
			entry.Attack.Range = &ViewRange{Normal: attack.Range.Normal, Long: attack.Range.Long, Thrown: attack.Range.Thrown}
		}
		// An attack shows the item's own record (a magic weapon's), or the weapon's.
		entry.Record = b.record("weapon", attack.Ref)
		if item := b.item(attack.ItemID); item != nil {
			entry.Links = []string{"item:" + item.ID}
			if item.Reference != nil {
				entry.Record = b.record(item.Reference.Kind, item.Reference.ID)
			}
		}
		entry.Marks = b.marked(key, "weapons.attackBonus", "toHit", "weapons.damage", "damage")
		entries = append(entries, entry)
	}
	return entries
}

func (b *viewBuilder) resource(key string) *model.Resource {
	for index := range b.calc.Resources {
		if b.calc.Resources[index].Key == key {
			return &b.calc.Resources[index]
		}
	}
	return nil
}

func (b *viewBuilder) uses() []ViewEntry {
	entries := []ViewEntry{}
	for _, resource := range b.calc.Resources {
		if resource.Kind == model.ResourceSlot || resource.Kind == model.ResourceHitDice {
			continue
		}
		entry := ViewEntry{ID: "use:" + resource.Key, Kind: ViewKindUse, Name: cmpOr(resource.Name, resource.Key), Use: &ViewUse{
			Resource: string(resource.Kind), Maximum: resource.Max, Left: resource.Remaining, Spent: resource.Spent,
			Recharge: append([]model.Recharge{}, resource.Recharge...), Source: b.source(resource.Source),
		}}
		b.belongsTo(&entry, resource.Name, resource.Source)
		entry.Commands = b.own(ViewCommand{Operation: Operation(PlaySpendResource), Key: resource.Key, Needs: []string{"amount"}})
		entries = append(entries, entry)
	}
	return entries
}

func (b *viewBuilder) slots() []ViewEntry {
	entries := []ViewEntry{}
	for _, resource := range b.calc.Resources {
		if resource.Kind != model.ResourceSlot {
			continue
		}
		entries = append(entries, ViewEntry{ID: "slot:" + resource.Key, Kind: ViewKindSlot, Name: cmpOr(resource.Name, resource.Key), Slot: &ViewSlot{
			Level: resource.Level, Maximum: resource.Max, Left: resource.Remaining, Pact: resource.Source.Type == model.SourcePactMagic,
		}, Commands: b.own(ViewCommand{Operation: Operation(PlaySpendResource), Key: resource.Key, Needs: []string{"amount"}})})
	}
	return entries
}

func (b *viewBuilder) hitDice() []ViewEntry {
	entries := []ViewEntry{}
	for _, resource := range b.calc.Resources {
		if resource.Kind != model.ResourceHitDice {
			continue
		}
		entry := ViewEntry{ID: "hitDice:" + resource.Key, Kind: ViewKindHitDice, Name: cmpOr(resource.Name, resource.Key), HitDice: &ViewHitDice{
			Die: resource.Die, Maximum: resource.Max, Left: resource.Remaining, Spent: resource.Spent,
		}}
		if b.live != nil {
			entry.Commands = []ViewCommand{{
				Operation: Operation(model.PlaySpendHitDie), Key: resource.Key, Needs: []string{"result", "rollId"},
				Spends: entry.ID, Available: b.live.Ready && resource.Remaining > 0,
			}}
		}
		entries = append(entries, entry)
	}
	return entries
}

func (b *viewBuilder) switches() []ViewEntry {
	entries := []ViewEntry{}
	for _, activation := range b.calc.Activations {
		entry := ViewEntry{ID: "switch:" + activation.Key, Kind: ViewKindSwitch, Name: cmpOr(activation.Name, activation.Key), Switch: &ViewSwitch{
			Active: activation.Active, Source: b.source(activation.Source),
		}}
		b.belongsTo(&entry, activation.Name, activation.Source)
		spends := ""
		if activation.Resource != nil && activation.Resource.Key != "" {
			spends = "use:" + activation.Resource.Key
			entry.Links = append(entry.Links, spends)
		}
		if b.live != nil {
			enabled := !activation.Active
			command := ViewCommand{Operation: Operation(model.PlayToggleFeature), Key: activation.Key, Enabled: &enabled, Available: b.live.Ready && (activation.Available || activation.Active)}
			// Only switching on spends a use.
			if enabled {
				command.Spends = spends
			}
			entry.Commands = []ViewCommand{command}
		}
		entries = append(entries, entry)
	}
	return entries
}

func (b *viewBuilder) concentration(spells []ViewEntry) []ViewEntry {
	concentration := b.sheet.Concentration
	if concentration == nil {
		return []ViewEntry{}
	}
	entry := ViewEntry{ID: "concentration", Kind: ViewKindConcentration, Name: cmpOr(concentration.Name, concentration.Ref), Record: b.record("spell", concentration.Ref), Concentration: &ViewConcentration{
		Ref: concentration.Ref, SaveAbility: concentration.SaveAbility, SaveBonus: concentration.SaveBonus, SaveDC: concentration.SaveDC,
	}}
	if slices.ContainsFunc(spells, func(spell ViewEntry) bool { return spell.ID == "spell:"+concentration.Ref }) {
		entry.Links = []string{"spell:" + concentration.Ref}
	}
	if b.live != nil {
		// Keeping it is a choice only while a save is waiting after damage.
		if concentration.SaveDC > 0 {
			entry.Commands = append(entry.Commands, ViewCommand{Operation: Operation(model.PlayKeepConcentration), Available: b.live.Ready})
		}
		entry.Commands = append(entry.Commands, ViewCommand{Operation: Operation(model.PlayEndConcentration), Available: b.live.Ready})
	}
	return []ViewEntry{entry}
}

func (b *viewBuilder) conditions() []ViewEntry {
	entries := []ViewEntry{}
	for _, condition := range b.sheet.Conditions {
		entry := ViewEntry{ID: "condition:" + condition.ID, Kind: ViewKindCondition, Name: cmpOr(condition.Name, condition.ID), NameKey: condition.LabelKey, Condition: &ViewCondition{
			Level: max(condition.Level, 1), MaximumLevel: 1, Active: condition.Status == model.ConditionActive, Granted: condition.Granted, Summary: condition.Summary,
		}}
		if condition.Reference != nil {
			entry.Record = b.record(condition.Reference.Kind, condition.Reference.ID)
		}
		if b.live != nil {
			for _, option := range b.live.Guidance.Conditions.Options {
				if option.ID == condition.ID {
					entry.Condition.MaximumLevel = max(option.MaximumLevel, 1)
				}
			}
		}
		// A condition a DM grant gives ends with the grant.
		if !condition.Granted {
			entry.Commands = b.own(ViewCommand{Operation: Operation(PlaySetCondition), Key: condition.ID, Needs: []string{"level"}})
		}
		entries = append(entries, entry)
	}
	return entries
}

func (b *viewBuilder) casters() []ViewEntry {
	entries := []ViewEntry{}
	for _, caster := range b.calc.Spellcasting.PerClass {
		entries = append(entries, ViewEntry{
			ID: "caster:" + caster.ClassID, Kind: ViewKindCaster, Name: cmpOr(b.className(caster.ClassID), caster.ClassID), Record: b.record("class", caster.ClassID),
			Marks: b.marked(caster.ClassID, "spellcasting.perClass.saveDC", "saveDC", "spellcasting.perClass.spellAttack", "spellAttack"),
			Caster: &ViewCaster{
				Level: caster.Level, Ability: caster.Ability, SaveDC: caster.SaveDC, SpellAttack: caster.SpellAttack,
				PreparedCount: caster.PreparedCount, PreparedLimit: caster.PreparedLimit,
			},
		})
	}
	return entries
}

// spellFacts are the record facts a spell entry shows. Facts are free-form
// rules data, so a fact of another shape is left out.
type spellFacts struct {
	Level         int
	School        string
	CastingTime   string
	Range         string
	Duration      string
	Components    []string
	Material      string
	Concentration bool
	Ritual        bool
}

func (b *viewBuilder) spellFacts(ref string) (spellFacts, bool) {
	var raw map[string]any
	facts := spellFacts{Components: []string{}}
	evidence, found := b.evidence[model.Reference{Kind: "spell", ID: ref}]
	if !found || json.Unmarshal(evidence.Facts, &raw) != nil {
		return facts, false
	}
	text := func(name string) string { value, _ := raw[name].(string); return value }
	if level, ok := raw["level"].(float64); ok {
		facts.Level = int(level)
	}
	facts.School, facts.CastingTime, facts.Range, facts.Duration, facts.Material = text("school"), text("castingTime"), text("range"), text("duration"), text("material")
	facts.Concentration, _ = raw["concentration"].(bool)
	facts.Ritual, _ = raw["ritual"].(bool)
	if components, ok := raw["components"].([]any); ok {
		for _, component := range components {
			if name, ok := component.(string); ok {
				facts.Components = append(facts.Components, name)
			}
		}
	}
	return facts, true
}

// spells lists the spells the character can cast now, cantrips first, with
// every way to cast each: a free use, at will, without a slot, each slot
// (higher ones too) and as a ritual. A grant's slot that a class already
// offers is left out, so a slot appears once.
func (b *viewBuilder) spells() []ViewEntry {
	entries := []ViewEntry{}
	if b.live == nil {
		return entries
	}
	options, ready := b.live.SpellOptions, b.live.Ready
	index := map[string]int{}
	classSlots := map[string]map[string]bool{}
	spell := func(ref, name string, level *int) *ViewEntry {
		if at, seen := index[ref]; seen {
			return &entries[at]
		}
		facts, known := b.spellFacts(ref)
		if !known && level != nil {
			facts.Level = *level
		}
		index[ref] = len(entries)
		classSlots[ref] = map[string]bool{}
		entries = append(entries, ViewEntry{ID: "spell:" + ref, Kind: ViewKindSpell, Name: b.recordName("spell", ref, cmpOr(name, ref)), Record: b.record("spell", ref), Spell: &ViewSpell{
			Level: facts.Level, School: facts.School, CastingTime: facts.CastingTime, Range: facts.Range, Duration: facts.Duration,
			Components: facts.Components, Material: facts.Material, Concentration: facts.Concentration, Ritual: facts.Ritual,
		}})
		return &entries[len(entries)-1]
	}
	slot := func(operation model.PlayOperation, key string) ViewCommand {
		command := ViewCommand{Operation: Operation(operation), Slot: &key, Way: ViewWaySlot, Spends: "slot:" + key, Available: ready}
		if resource := b.resource(key); resource != nil {
			command.Available = ready && resource.Remaining > 0
		}
		return command
	}
	for _, caster := range options.Classes {
		for _, ref := range sortedKeys(caster.CastSlots) {
			entry := spell(ref, "", nil)
			for _, key := range caster.CastSlots[ref] {
				command := ViewCommand{Operation: Operation(model.PlayCastSpell), Slot: new(string), Way: ViewWayNoSlot, Available: ready}
				if key != "" {
					command = slot(model.PlayCastSpell, key)
					classSlots[ref][key] = true
				}
				command.ClassID, command.Ref = caster.ClassID, ref
				entry.Commands = append(entry.Commands, command)
			}
		}
		for _, ref := range caster.RitualIDs {
			entry := spell(ref, "", nil)
			entry.Commands = append(entry.Commands, ViewCommand{Operation: Operation(model.PlayCastRitual), ClassID: caster.ClassID, Ref: ref, Way: ViewWayRitual, Available: ready})
		}
	}
	for _, grant := range options.Granted {
		entry := spell(grant.Ref, grant.Name, grant.Level)
		for _, key := range grant.Slots {
			var command ViewCommand
			resource := b.resource(key)
			switch {
			case key == "":
				command = ViewCommand{Operation: Operation(model.PlayCastGrantedSpell), Slot: new(string), Way: ViewWayAtWill, Available: ready}
			case resource != nil && (resource.Kind == model.ResourceCharge || key == grant.CastResource):
				use, cost := key, 1
				if key == grant.CastResource {
					cost = max(1, grant.CastResourceCost)
				}
				command = ViewCommand{Operation: Operation(model.PlayCastGrantedSpell), Slot: &use, Way: ViewWayFree, Spends: "use:" + key, Available: ready && resource.Remaining >= cost}
				if resource.Max > 1 {
					command.Cost = cost
				}
				entry.Links = append(entry.Links, "use:"+key)
			case classSlots[grant.Ref][key]:
				continue
			default:
				command = slot(model.PlayCastGrantedSpell, key)
			}
			command.Key = grant.Key
			if grant.Source.Type == model.SourceItem {
				command.Item, command.SaveDC = grant.Source.Name, grant.SaveDC
				if grant.CastAtLevel != nil {
					command.CastLevel = int(*grant.CastAtLevel)
				}
			}
			entry.Commands = append(entry.Commands, command)
		}
	}
	for at := range entries {
		commands := entries[at].Commands
		sort.SliceStable(commands, func(left, right int) bool {
			if commands[left].Way != commands[right].Way {
				return slices.Index(viewWays, commands[left].Way) < slices.Index(viewWays, commands[right].Way)
			}
			if commands[left].CastLevel != commands[right].CastLevel {
				return commands[left].CastLevel < commands[right].CastLevel
			}
			return b.slotLevel(commands[left]) < b.slotLevel(commands[right])
		})
	}
	sort.SliceStable(entries, func(left, right int) bool {
		if entries[left].Spell.Level != entries[right].Spell.Level {
			return entries[left].Spell.Level < entries[right].Spell.Level
		}
		return entries[left].Name < entries[right].Name
	})
	return entries
}

// slotLevel is the level of the slot a cast command spends; 0 for none.
func (b *viewBuilder) slotLevel(command ViewCommand) int {
	if command.Way != ViewWaySlot || command.Slot == nil {
		return 0
	}
	if resource := b.resource(*command.Slot); resource != nil {
		return resource.Level
	}
	return 0
}

func (b *viewBuilder) containerName(id string) string {
	if id == "" {
		return ""
	}
	for _, container := range b.sheet.Storage.Containers {
		if container.ID == id && container.Name != "" {
			return container.Name
		}
	}
	for _, container := range b.inputs.Play.Containers {
		if container.ID == id && container.Name != "" {
			return container.Name
		}
	}
	return id
}

func (b *viewBuilder) items() []ViewEntry {
	entries := []ViewEntry{}
	pins := map[string]model.QuickUsePin{}
	for _, pin := range b.sheet.QuickUse {
		pins[pin.ItemID] = pin
	}
	for _, item := range b.inputs.Play.Inventory {
		entry := ViewEntry{ID: "item:" + item.ID, Kind: ViewKindItem, Name: cmpOr(item.Name, item.ID), Item: &ViewItem{
			Quantity: item.Quantity, Location: item.Location, ContainerID: item.ContainerID, Container: b.containerName(item.ContainerID),
			BodyPlacement: item.BodyPlacement, Attuned: item.Attuned, Notes: item.Notes,
		}}
		if item.Reference != nil {
			entry.Record = b.record(item.Reference.Kind, item.Reference.ID)
		}
		switch item.ID {
		case "":
		case b.sheet.Hands.Main.ItemID:
			entry.Item.Hand = model.HandMain
		case b.sheet.Hands.Off.ItemID:
			entry.Item.Hand = model.HandOff
		}
		if carrying := b.sheet.Carrying; carrying != nil {
			if weight, weighed := carrying.Items[item.ID]; weighed {
				entry.Item.EachLb, entry.Item.TotalLb = &weight.EachLb, &weight.TotalLb
			}
		}
		if pin, pinned := pins[item.ID]; pinned {
			entry.Item.QuickUse = true
			if b.live != nil {
				entry.Commands = []ViewCommand{{
					Operation: Operation(model.PlayConsumeItem), ItemID: item.ID, Spends: entry.ID,
					Available: b.live.Ready && pin.Available && item.Quantity > 0, Reason: string(pin.Reason),
				}}
			}
		}
		for _, command := range []ViewCommand{
			{Operation: Operation(PlayChangeItemQuantity), ItemID: item.ID, Needs: []string{"amount"}},
			{Operation: Operation(PlayEditItem), Needs: []string{"item"}},
			{Operation: Operation(PlayRemoveItem), ItemID: item.ID},
		} {
			entry.Commands = append(entry.Commands, b.own(command)...)
		}
		entries = append(entries, entry)
	}
	return entries
}

func (b *viewBuilder) features() []ViewEntry {
	entries := []ViewEntry{}
	for _, feature := range b.calc.Features {
		entries = append(entries, ViewEntry{
			ID: "feature:" + feature.ID, Kind: ViewKindFeature, Name: cmpOr(feature.Name, feature.ID), Record: b.record(featureKind(feature), feature.ID),
			Feature: &ViewFeature{Source: b.source(feature.Source), Category: feature.Category, Count: feature.Count},
		})
	}
	return entries
}

func (b *viewBuilder) feats() []ViewEntry {
	entries := []ViewEntry{}
	for _, feat := range b.calc.Feats {
		entries = append(entries, ViewEntry{
			ID: "feat:" + feat.ID, Kind: ViewKindFeat, Name: b.recordName("feat", feat.ID, cmpOr(feat.Name, feat.ID)), Record: b.record("feat", feat.ID),
			Feat: &ViewFeat{Count: max(feat.Count, 1)},
		})
	}
	return entries
}

func (b *viewBuilder) coins() []ViewEntry {
	entries := []ViewEntry{}
	// Every usual coin is listed, so one the character has none of can be added.
	held := map[string]float64{}
	for _, coin := range coinOrder {
		held[coin] = 0
	}
	for coin, amount := range b.inputs.Play.Currency {
		held[coin] = amount
	}
	for _, coin := range ordered(held, coinOrder) {
		entries = append(entries, ViewEntry{
			ID: "coin:" + coin, Kind: ViewKindCoin, Name: coin, Coin: &ViewCoin{Amount: held[coin]},
			Commands: b.own(ViewCommand{Operation: Operation(PlayChangeCoins), Coin: coin, Needs: []string{"amount"}}),
		})
	}
	return entries
}
