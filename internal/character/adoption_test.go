package character

import (
	"reflect"
	"testing"

	model "github.com/pjunak/addon-dnd-engine/character"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

// savedAt saves a character with the given hit points under rules that give
// it a maximum of 20.
func savedAt(t *testing.T, hp int) (*Coordinator, *memoryData, *fakeEngine, *workerrpc.Meta, Response) {
	t.Helper()
	c, data, engine, meta := fixture(t)
	engine.derived = func(model.Inputs) int { return 20 }
	input := model.Blank()
	input.Play.HP = hp
	saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "first-save", Inputs: &input})
	if err != nil || saved.Status != "ready" || saved.State.Inputs.Play.HP != hp {
		t.Fatalf("save: %+v %v", saved, err)
	}
	return c, data, engine, meta, saved
}

// Rules that change only what is calculated are adopted without review: the
// sheet stays usable, says which values changed and stores the new rules with
// its next save.
func TestRulesThatLeaveTheCharacterAsItWasAreAdoptedWithoutReview(t *testing.T) {
	c, data, engine, meta, saved := savedAt(t, 10)
	engine.generation = "engine-two"
	engine.derived = func(model.Inputs) int { return 25 }

	loaded, err := invoke(t, c, meta, "load", Request{})
	if err != nil || loaded.Status != "ready" || loaded.RulesChanged {
		t.Fatalf("a quiet change asked for review: %+v %v", loaded, err)
	}
	wanted := []Difference{{Path: "/projection/sheet/derived/maxHp", Before: float64(20), After: float64(25)}}
	if !reflect.DeepEqual(loaded.Adopted, wanted) {
		t.Fatalf("adopted: %s", raw(loaded.Adopted))
	}
	// Loading writes nothing; the saved sheet is still the one the old rules made.
	if data.writes != 1 || data.state.Rules.EngineGeneration != "engine-one" || data.state.Projection.Sheet.Derived.MaxHP != 20 {
		t.Fatalf("loading wrote: %d %+v", data.writes, data.state.Rules)
	}
	view, err := invoke(t, c, meta, "load", Request{View: true})
	if err != nil || !view.View.Playable || view.View.Vitals.MaxHitPoints != 25 {
		t.Fatalf("the play view waits for a review: %s %v", raw(view), err)
	}

	// The next change saves under the new rules, without an adoption request.
	input := saved.State.Inputs
	input.Build.Lineage = "hill"
	next, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "second-save", ExpectedRevision: saved.Revision, Inputs: &input})
	if err != nil || next.Status != "ready" || next.RulesChanged || !reflect.DeepEqual(next.Adopted, wanted) {
		t.Fatalf("save: %+v %v", next, err)
	}
	if data.writes != 2 || data.state.Rules.EngineGeneration != "engine-two" || data.state.Inputs.Build.Lineage != "hill" || data.state.Projection.Sheet.Derived.MaxHP != 25 {
		t.Fatalf("the save did not store the adopted rules: %+v", data.state.Rules)
	}
	// Once stored there is nothing more to say.
	if after, err := invoke(t, c, meta, "load", Request{}); err != nil || after.RulesChanged || after.Adopted != nil {
		t.Fatalf("after: %+v %v", after, err)
	}
}

// A play command is judged like a save: the rules change is weighed on the
// saved character, not on the command's effect.
func TestAPlayCommandAdoptsAQuietChange(t *testing.T) {
	c, data, engine, meta, saved := savedAt(t, 10)
	engine.generation = "engine-two"
	calls := engine.calls
	played, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "heal-after-update", ExpectedRevision: saved.Revision, Change: playCommand(map[string]any{"operation": "heal", "amount": 1})})
	if err != nil || played.Status != "ready" || played.RulesChanged || played.Adopted != nil || data.state.Rules.EngineGeneration != "engine-two" {
		t.Fatalf("play: %+v %v", played, err)
	}
	// One evaluation for the command and one of the saved character as it was.
	if engine.calls != calls+2 {
		t.Fatalf("%d Engine calls", engine.calls-calls)
	}
	// With adopted rules a command costs one evaluation again.
	calls = engine.calls
	if _, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "heal-once-more", ExpectedRevision: played.Revision, Change: playCommand(map[string]any{"operation": "heal", "amount": 1})}); err != nil || engine.calls != calls+1 {
		t.Fatalf("%d Engine calls, %v", engine.calls-calls, err)
	}
}

func TestRulesThatTouchTheCharacterWaitForReview(t *testing.T) {
	loud := map[string]func(*fakeEngine){
		// A lowered maximum would clamp the hit points the player has.
		"an authored value changes":     func(engine *fakeEngine) { engine.derived = func(model.Inputs) int { return 5 } },
		"the rules raise something new": func(engine *fakeEngine) { engine.notice = "choice-count:new-choice#0" },
		"the character can no longer be saved": func(engine *fakeEngine) {
			engine.inspect = func(model.Inputs) []model.Issue {
				return []model.Issue{{ID: "blocked", Severity: model.SeverityBlocker}}
			}
		},
	}
	for name, change := range loud {
		t.Run(name, func(t *testing.T) {
			c, data, engine, meta, saved := savedAt(t, 10)
			engine.generation = "engine-two"
			change(engine)
			loaded, err := invoke(t, c, meta, "load", Request{})
			if err != nil || !loaded.RulesChanged || loaded.Adopted != nil {
				t.Fatalf("load: %+v %v", loaded, err)
			}
			if view, err := invoke(t, c, meta, "load", Request{View: true}); err != nil || view.View.Playable || view.View.Vitals.HitPoints != 10 {
				t.Fatalf("view: %s %v", raw(view), err)
			}
			played, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "heal-after-update", ExpectedRevision: saved.Revision, Change: playCommand(map[string]any{"operation": "heal", "amount": 1})})
			if err != nil || played.Status == "ready" || data.writes != 1 || data.state.Rules.EngineGeneration != "engine-one" || data.state.Inputs.Play.HP != 10 {
				t.Fatalf("a change that needs review was saved: %+v %v", played, err)
			}
		})
	}
}

// An issue the saved sheet already had is nothing new, so it does not stand
// in the way.
func TestAnIssueTheSheetAlreadyHadDoesNotAskForReview(t *testing.T) {
	c, _, engine, meta := fixture(t)
	engine.notice = "unfinished-choice"
	input := model.Blank()
	if saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "first-save", Inputs: &input}); err != nil || saved.Status != "ready" {
		t.Fatalf("save: %+v %v", saved, err)
	}
	engine.generation = "engine-two"
	if loaded, err := invoke(t, c, meta, "load", Request{}); err != nil || loaded.RulesChanged || loaded.Adopted != nil {
		t.Fatalf("load: %+v %v", loaded, err)
	}
}
