package character

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"

	model "github.com/pjunak/addon-dnd-engine/character"
)

// played builds and saves a character with something of everything the
// worker's own commands change.
func played(t *testing.T, c *Coordinator, meta *workerrpc.Meta) {
	t.Helper()
	input := model.Blank()
	input.Play.Conditions = []model.Condition{{ID: "fatigue", Level: 2}}
	input.Play.Inventory = []model.Item{{ID: "arrows", Name: "Arrows", Quantity: 20, Location: "carried"}}
	input.Play.Currency = map[string]float64{"gp": 10}
	input.Play.ResourceUses = map[string]int{"second-wind": 1}
	if saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "played-character", Inputs: &input}); err != nil || saved.Status != "ready" {
		t.Fatalf("build: %+v %v", saved, err)
	}
}

// command saves one play command on the character as it is now.
func command(t *testing.T, c *Coordinator, meta *workerrpc.Meta, id string, fields map[string]any) Response {
	t.Helper()
	answer, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "command-" + id, Change: playCommand(fields)})
	if err != nil {
		t.Fatalf("%s: %v", id, err)
	}
	return answer
}

func TestOwnCommandsChangeWhatThePlayerAuthors(t *testing.T) {
	c, data, _, meta := fixture(t)
	played(t, c, meta)
	play := func() model.Play { return data.state.Inputs.Play }

	command(t, c, meta, "poisoned", map[string]any{"operation": "set-condition", "key": "poisoned", "level": 1})
	command(t, c, meta, "fatigue-3", map[string]any{"operation": "set-condition", "key": "fatigue", "level": 3})
	if got := play().Conditions; !slices.Equal(got, []model.Condition{{ID: "fatigue", Level: 3}, {ID: "poisoned", Level: 1}}) {
		t.Fatalf("conditions: %+v", got)
	}
	command(t, c, meta, "fatigue-0", map[string]any{"operation": "set-condition", "key": "fatigue", "level": 0})
	gone := command(t, c, meta, "fatigue-00", map[string]any{"operation": "set-condition", "key": "fatigue", "level": 0})
	if got := play().Conditions; !slices.Equal(got, []model.Condition{{ID: "poisoned", Level: 1}}) || gone.Status != "ready" {
		t.Fatalf("removal: %+v %+v", got, gone)
	}

	command(t, c, meta, "inspired", map[string]any{"operation": "set-inspiration", "enabled": true})
	if play().Inspiration == nil || !*play().Inspiration {
		t.Fatal("inspiration was not given")
	}
	command(t, c, meta, "uninspired", map[string]any{"operation": "set-inspiration", "enabled": false})
	if play().Inspiration == nil || *play().Inspiration {
		t.Fatal("inspiration was not spent")
	}

	command(t, c, meta, "wind", map[string]any{"operation": "spend-resource", "key": "second-wind", "amount": 2})
	command(t, c, meta, "surge", map[string]any{"operation": "spend-resource", "key": "action-surge", "amount": 1})
	if got := play().ResourceUses; got["second-wind"] != 3 || got["action-surge"] != 1 {
		t.Fatalf("uses: %+v", got)
	}
	// Giving back more than is spent leaves none spent.
	command(t, c, meta, "rested", map[string]any{"operation": "spend-resource", "key": "second-wind", "amount": -5})
	if got := play().ResourceUses["second-wind"]; got != 0 {
		t.Fatalf("uses given back: %d", got)
	}

	command(t, c, meta, "paid", map[string]any{"operation": "change-coins", "coin": "gp", "amount": -4})
	command(t, c, meta, "found", map[string]any{"operation": "change-coins", "coin": "sp", "amount": 7})
	if got := play().Currency; got["gp"] != 6 || got["sp"] != 7 {
		t.Fatalf("coins: %+v", got)
	}
	command(t, c, meta, "shot", map[string]any{"operation": "change-item-quantity", "itemId": "arrows", "amount": -20})
	if got := play().Inventory[0].Quantity; got != 0 {
		t.Fatalf("arrows: %d", got)
	}
}

func TestACommandIsMadeOnTheCharacterAsItIsNow(t *testing.T) {
	c, data, _, meta := fixture(t)
	played(t, c, meta)
	seen := data.revision
	// Someone else saves in between.
	later := cloneInputs(data.state.Inputs)
	later.Play.Currency["gp"] = 50
	if _, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "another-session", ExpectedRevision: seen, Inputs: &later}); err != nil {
		t.Fatal(err)
	}
	earned := map[string]any{"operation": "change-coins", "coin": "gp", "amount": 5}
	answer := command(t, c, meta, "earned", earned)
	if answer.Status != "ready" || answer.Revision != seen+2 || data.state.Inputs.Play.Currency["gp"] != 55 {
		t.Fatalf("the command was not added to the later save: %+v %+v", answer, data.state.Inputs.Play.Currency)
	}
	// A command that names the revision it was made on is made only on it.
	stale, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "command-stale", ExpectedRevision: seen, Change: playCommand(earned)})
	if err != nil || stale.Status != "conflict" || data.state.Inputs.Play.Currency["gp"] != 55 {
		t.Fatalf("a command made on a named revision was applied to another: %+v %v", stale, err)
	}
	// The rules engine's commands follow the same rule.
	rest, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "command-rest", Change: playCommand(map[string]any{"operation": "rest", "rest": "short"})})
	if err != nil || rest.Status != "ready" || rest.Revision != seen+3 {
		t.Fatalf("rest: %+v %v", rest, err)
	}
	// Sent again after a lost answer, a command is not made twice.
	again := command(t, c, meta, "rest", map[string]any{"operation": "rest", "rest": "short"})
	if again.Revision != seen+3 || data.revision != seen+3 {
		t.Fatalf("a repeated command was saved again: %+v", again)
	}
	// Everything but a command still needs the revision it was made on.
	if build, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "revisionless-build", Inputs: &later}); err != nil || build.Status != "conflict" {
		t.Fatalf("a document save without its revision: %+v %v", build, err)
	}
}

// racingData lets another save win the race against the next one.
type racingData struct {
	*memoryData
	races int
}

func (data *racingData) Transact(ctx context.Context, meta *workerrpc.Meta, mutations []workerrpc.AddonDataMutation) (workerrpc.AddonDataCommit, error) {
	if data.races > 0 {
		data.races--
		winner := *data.state
		winner.Inputs = cloneInputs(winner.Inputs)
		winner.Inputs.Play.Currency["gp"] += 100
		winner.OperationID = "the-other-save"
		data.state = &winner
		data.revision++
	}
	return data.memoryData.Transact(ctx, meta, mutations)
}

func TestACommandThatLosesARaceIsMadeAgain(t *testing.T) {
	c, data, _, meta := fixture(t)
	played(t, c, meta)
	racing := &racingData{memoryData: data, races: 2}
	c.data = racing
	answer := command(t, c, meta, "earned", map[string]any{"operation": "change-coins", "coin": "gp", "amount": 5})
	if answer.Status != "ready" || data.state.Inputs.Play.Currency["gp"] != 215 {
		t.Fatalf("the command was not made on what the other saves left: %+v %+v", answer, data.state.Inputs.Play.Currency)
	}
	// It does not try for ever.
	racing.races = 10
	if _, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "command-unlucky", Change: playCommand(map[string]any{"operation": "change-coins", "coin": "gp", "amount": 5})}); !conflicted(err) {
		t.Fatalf("an always losing command: %v", err)
	}
}

func TestOwnCommandsAreRefusedWithAReason(t *testing.T) {
	c, data, engine, meta := fixture(t)
	played(t, c, meta)
	writes := data.writes
	for id, test := range map[string]struct {
		fields map[string]any
		reason string
	}{
		"overspent": {map[string]any{"operation": "change-coins", "coin": "gp", "amount": -11}, "The character does not have that many coins."},
		"coin":      {map[string]any{"operation": "change-coins", "coin": "doubloon", "amount": 1}, "Choose a supported coin."},
		"lost":      {map[string]any{"operation": "change-item-quantity", "itemId": "bolts", "amount": 1}, "This item is no longer in the inventory."},
		"too-many":  {map[string]any{"operation": "change-item-quantity", "itemId": "arrows", "amount": -21}, "The character does not have that many of this item."},
	} {
		answer := command(t, c, meta, id, test.fields)
		if answer.Status != "invalid" || answer.Message != test.reason || answer.MessageText == nil || answer.MessageText.Key != test.reason || data.writes != writes {
			t.Fatalf("%s: %+v", id, answer)
		}
	}
	// The rules check the changed character; their reason is the answer's.
	engine.inspect = func(input model.Inputs) []model.Issue {
		issues := []model.Issue{}
		for _, condition := range input.Play.Conditions {
			if condition.ID == "cursed" {
				issues = append(issues, model.Issue{ID: "condition:cursed", Message: "Choose a distinct available condition.", MessageKey: "Choose a distinct available condition.", Severity: model.SeverityBlocker})
			}
		}
		return issues
	}
	answer := command(t, c, meta, "cursed", map[string]any{"operation": "set-condition", "key": "cursed", "level": 1})
	if answer.Status != "invalid" || answer.Message != "Choose a distinct available condition." || answer.MessageText == nil || answer.MessageText.Addon != "synthetic-engine" || data.writes != writes {
		t.Fatalf("an unknown condition: %+v %+v", answer, answer.MessageText)
	}
}

func TestOwnCommandsCarryExactlyTheirFields(t *testing.T) {
	for _, body := range []string{
		`{"operation":"set-condition","key":"poisoned"}`,
		`{"operation":"set-condition","key":"poisoned","level":1,"amount":1}`,
		`{"operation":"set-condition","key":"","level":1}`,
		`{"operation":"set-condition","key":"poisoned","level":-1}`,
		`{"operation":"set-condition","key":"poisoned","level":1.5}`,
		`{"operation":"set-inspiration","enabled":"yes"}`,
		`{"operation":"set-inspiration","enabled":null}`,
		`{"operation":"spend-resource","key":"wind","amount":0}`,
		`{"operation":"change-coins","coin":"gp","amount":"5"}`,
		`{"operation":"change-item-quantity","amount":1}`,
		`{"operation":"set-coins","coin":"gp","amount":5}`,
	} {
		var decoded PlayCommand
		if err := json.Unmarshal([]byte(body), &decoded); err == nil {
			t.Fatalf("accepted %s as %+v", body, decoded)
		}
	}
	for _, body := range []string{
		`{"operation":"set-condition","key":"poisoned","level":0}`,
		`{"operation":"set-inspiration","enabled":false}`,
		`{"operation":"spend-resource","key":"wind","amount":-1}`,
		`{"operation":"change-coins","coin":"gp","amount":5}`,
		`{"operation":"change-item-quantity","itemId":"arrows","amount":-3}`,
		`{"operation":"rest","rest":"short"}`,
	} {
		var decoded PlayCommand
		if err := json.Unmarshal([]byte(body), &decoded); err != nil {
			t.Fatalf("%s: %v", body, err)
		}
		if encoded := string(raw(decoded)); encoded != body {
			t.Fatalf("%s came back as %s", body, encoded)
		}
		if own := decoded.own(); own == (decoded.Operation == model.PlayRest) || own == (decoded.engine() != nil) {
			t.Fatalf("%s: own %v", body, own)
		}
	}
	// One list names every command a view can offer, and one union every command a request can carry.
	operations := Operation("").EnumValues()
	_, variants := PlayCommand{}.UnionVariants()
	for _, operation := range []string{"damage", "cast-spell", "set-condition", "change-item-quantity"} {
		if !slices.Contains(operations, operation) || variants[operation] == nil {
			t.Fatalf("%s is missing from %v or the union", operation, operations)
		}
	}
	if !reflect.DeepEqual(variants["spend-resource"], []string{"key", "amount"}) || len(operations) != len(variants) {
		t.Fatalf("variants: %v %v", variants["spend-resource"], operations)
	}
}
