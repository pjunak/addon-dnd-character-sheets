package character

import (
	"context"
	"encoding/json"
	"errors"
	model "github.com/pjunak/addon-dnd-engine/character"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
	"reflect"
	"testing"
	"time"
)

type memoryData struct {
	// body, when set, is the saved document as stored, in any format.
	body      json.RawMessage
	state     *State
	revision  int64
	writes    int
	forbidden bool
}

func (data *memoryData) Get(_ context.Context, _ *workerrpc.Meta, _ workerrpc.AddonDataReference, key string) (workerrpc.AddonDataDocument, error) {
	if data.forbidden {
		return workerrpc.AddonDataDocument{}, failure(workerrpc.KindUnauthorized, "hidden character")
	}
	if data.state == nil && data.body == nil && data.revision > 0 {
		// Like the host, a removed document keeps its revision as a tombstone.
		return workerrpc.AddonDataDocument{}, workerrpc.NewRPCError(workerrpc.JSONRPCApplication, workerrpc.KindNotFound, "deleted", false, map[string]int64{"deletedRevision": data.revision})
	}
	if data.state == nil && data.body == nil {
		return workerrpc.AddonDataDocument{}, failure(workerrpc.KindNotFound, "missing")
	}
	if data.body != nil {
		return workerrpc.AddonDataDocument{Key: key, Revision: data.revision, Value: data.body}, nil
	}
	return workerrpc.AddonDataDocument{Key: key, Revision: data.revision, Value: raw(data.state)}, nil
}
func (data *memoryData) Transact(_ context.Context, _ *workerrpc.Meta, mutations []workerrpc.AddonDataMutation) (workerrpc.AddonDataCommit, error) {
	m := mutations[0]
	if m.ExpectedRevision != data.revision {
		return workerrpc.AddonDataCommit{}, failure(workerrpc.KindConflict, "changed")
	}
	state := m.Value.(State)
	data.state, data.body = &state, nil
	data.revision++
	data.writes++
	return workerrpc.AddonDataCommit{Results: []workerrpc.AddonDataMutationResult{{AfterRevision: data.revision}}}, nil
}

type fakeEngine struct {
	inspect     func(model.Inputs) []model.Issue
	derived     func(model.Inputs) int
	generation  string
	unavailable bool
	invalid     bool
	calls       int
	// unasked counts calls that did not ask for temporary effects.
	unasked int
	marks   []model.TemporaryEffect
	// notice is an issue the rules raise without refusing the character.
	notice string
}

func (engine *fakeEngine) Call(_ context.Context, _ *workerrpc.Meta, call workerrpc.ServiceCall) (workerrpc.ServiceResult, error) {
	engine.calls++
	if engine.unavailable {
		return workerrpc.ServiceResult{}, failure(workerrpc.KindUnavailable, "missing rules")
	}
	params := call.Params.(map[string]any)
	if params["temporaryEffects"] != true {
		engine.unasked++
	}
	input := params["inputs"].(model.Inputs)
	calculation := &model.Calculation{CurrencyWorth: &model.CurrencyWorth{Coin: "gp", Value: input.Play.Currency["gp"]}}
	if engine.derived != nil {
		// Like the Engine, a lowered maximum lowers current HP.
		calculation.Derived.MaxHP = engine.derived(input)
		input.Play.HP = min(input.Play.HP, calculation.Derived.MaxHP)
	}
	result := evaluated{ContractVersion: model.ResponseVersion, Identity: map[string]any{"rulesetId": "synthetic"}, Policy: map[string]any{}, Evaluation: model.Result{ContractVersion: model.ContractVersion, Inputs: input, Ready: !engine.invalid, Sheet: model.Sheet{Status: model.SheetCalculated, Calculation: calculation, Hands: model.SheetHands{Grip: model.GripOne}}, Evidence: []model.Evidence{}, Explanations: map[string]model.Explanation{}, Issues: []model.Issue{}}}
	// The Engine leaves no list null.
	model.FillEmpty(&result.Evaluation.Sheet)
	result.Evaluation.Sheet.TemporaryEffects = engine.marks
	if engine.inspect != nil {
		result.Evaluation.Issues = engine.inspect(input)
		result.Evaluation.Ready = len(result.Evaluation.Issues) == 0
	}
	if engine.notice != "" {
		result.Evaluation.Issues = append(result.Evaluation.Issues, model.Issue{ID: engine.notice, Severity: model.SeverityWarning})
	}
	return workerrpc.ServiceResult{ProviderAddonID: "synthetic-engine", ProviderContractVersion: "5.0.0", ProviderGeneration: engine.generation, Result: raw(result)}, nil
}
func fixture(t *testing.T) (*Coordinator, *memoryData, *fakeEngine, *workerrpc.Meta) {
	t.Helper()
	data := &memoryData{}
	engine := &fakeEngine{generation: "engine-one"}
	c := New(data, engine)
	c.now = func() time.Time { return time.Date(2026, 9, 11, 12, 0, 0, 0, time.UTC) }
	meta := &workerrpc.Meta{Actor: &workerrpc.Actor{ID: "player-one", Role: "player"}, Generation: "sheet-one"}
	return c, data, engine, meta
}
func invoke(t *testing.T, c *Coordinator, meta *workerrpc.Meta, method string, r Request) (Response, error) {
	t.Helper()
	r.ContractVersion = "character.v3"
	r.Key = "hero"
	value, err := c.HandleRPC(context.Background(), workerrpc.Request{Method: "service/" + Contract + "/" + method, Params: raw(r), Meta: meta})
	if err != nil {
		return Response{}, err
	}
	return value.(Response), nil
}
func review(t *testing.T, c *Coordinator, meta *workerrpc.Meta, r Request) Response {
	t.Helper()
	response, err := invoke(t, c, meta, "preview", r)
	if err != nil || response.Token == "" {
		t.Fatalf("preview: %+v %v", response, err)
	}
	return response
}

func TestReviewedCommitIsActorBoundAndRetrySafe(t *testing.T) {
	c, data, _, meta := fixture(t)
	input := model.Blank()
	input.Play.Currency = map[string]float64{"gp": 5}
	request := Request{Operation: "build", OperationID: "operation-one", Inputs: &input}
	p := review(t, c, meta, request)
	commit := Request{Token: p.Token, OperationID: request.OperationID}
	other := *meta
	actor := *meta.Actor
	actor.ID = "other-player"
	other.Actor = &actor
	if _, err := invoke(t, c, &other, "commit", commit); err == nil {
		t.Fatal("another actor committed a preview")
	}
	saved, err := invoke(t, c, meta, "commit", commit)
	if err != nil || saved.Revision != 1 {
		t.Fatalf("commit: %+v %v", saved, err)
	}
	again, err := invoke(t, c, meta, "commit", commit)
	if err != nil || again.Revision != 1 || data.writes != 1 {
		t.Fatal("retry duplicated revision")
	}

}

func TestDMAmendmentRecordsNewAuthorityAndExpiryInvalidatesReview(t *testing.T) {
	c, data, _, meta := fixture(t)
	meta.Actor.Role = "dm"
	input := model.Blank()
	base := review(t, c, meta, Request{Operation: "build", OperationID: "amend-create", Inputs: &input})
	if _, err := invoke(t, c, meta, "commit", Request{OperationID: "amend-create", Token: base.Token}); err != nil {
		t.Fatal(err)
	}
	grant := model.Grant{ID: "forged", ActorID: "forged", GrantedAt: "forged", Name: "Blessing", Reason: "Quest", Active: true, EffectiveLevel: 1, Condition: "always", Effects: []model.Effect{{Target: "maxHp", Mode: "add", Value: 2}}, Waivers: []string{}}
	p := review(t, c, meta, Request{ExpectedRevision: 1, Operation: "grant", OperationID: "amend-grant", Grant: &grant})
	if _, err := invoke(t, c, meta, "commit", Request{ExpectedRevision: 1, OperationID: "amend-grant", Token: p.Token}); err != nil {
		t.Fatal(err)
	}
	original := data.state.Inputs.Grants[0]
	grant = original
	grant.Reason = "Extend the reward"
	grant.Effects[0].Value = 3
	grant.ExpiresAt = c.now().Add(time.Minute).Format(time.RFC3339)
	p = review(t, c, meta, Request{ExpectedRevision: 2, Operation: "amend-grant", OperationID: "amend-reward", Grant: &grant, GrantID: original.ID})
	if _, err := invoke(t, c, meta, "commit", Request{ExpectedRevision: 2, OperationID: "amend-reward", Token: p.Token}); err != nil {
		t.Fatal(err)
	}
	if len(data.state.Inputs.Grants) != 1 || !data.state.Inputs.Grants[0].Active || data.state.Inputs.Grants[0].ID != original.ID || data.state.Inputs.Grants[0].ActorID != meta.Actor.ID {
		t.Fatal("amendment lost original authority or reward")
	}
	input = data.state.Inputs
	p = review(t, c, meta, Request{ExpectedRevision: 3, Operation: "build", OperationID: "expiry-review", Inputs: &input})
	before := c.now()
	c.now = func() time.Time { return before.Add(2 * time.Minute) }
	if _, err := invoke(t, c, meta, "commit", Request{ExpectedRevision: 3, OperationID: "expiry-review", Token: p.Token}); err == nil {
		t.Fatal("committed review after a grant expired")
	}
	if data.writes != 3 {
		t.Fatal("expiry failure wrote a revision")
	}
}
func TestGenericEditsCannotForgeDMGrants(t *testing.T) {
	c, data, _, meta := fixture(t)
	input := model.Blank()
	input.Grants = []model.Grant{{ID: "forged", ActorID: "dm", Active: true}}
	refused := func(operation, kind, message string) {
		t.Helper()
		request := Request{Operation: operation, OperationID: "forged-change", Grant: &input.Grants[0]}
		if carriesInputs(operation) {
			request.Inputs = &input
		}
		_, err := invoke(t, c, meta, "preview", request)
		var failure *workerrpc.RPCError
		if !errors.As(err, &failure) || failure.Data == nil || failure.Data.Kind != kind || failure.Data.Message != message {
			t.Fatalf("%s answered %v, want %s %q", operation, err, kind, message)
		}
	}
	refused("adopt-rules", workerrpc.KindUnauthorized, "DM grants require a DM grant command.")
	// Play changes by commands; there are no separate inventory or spell edits.
	for _, operation := range []string{"inventory", "spells", "notes"} {
		refused(operation, workerrpc.KindInvalidRequest, "Choose a supported character change.")
	}
	refused("grant", workerrpc.KindUnauthorized, "Only a DM can grant character exceptions.")
	if data.writes != 0 || len(c.previews) != 0 {
		t.Fatal("a refused edit was saved or reviewed")
	}
}
func TestRemovedSheetCanBeImportedAndEditedAgain(t *testing.T) {
	c, data, _, meta := fixture(t)
	data.revision = 30
	loaded, err := invoke(t, c, meta, "load", Request{})
	if err != nil || loaded.State != nil || loaded.Revision != 30 {
		t.Fatalf("load of a removed sheet: %+v %v", loaded, err)
	}
	input := model.Blank()
	input.Play.Currency = map[string]float64{"gp": 2}
	p := review(t, c, meta, Request{Operation: "import", OperationID: "import-removed", ExpectedRevision: loaded.Revision, Inputs: &input})
	saved, err := invoke(t, c, meta, "commit", Request{Token: p.Token, OperationID: "import-removed", ExpectedRevision: p.Revision})
	if err != nil || saved.Status != "ready" || saved.Revision != 31 || data.state == nil {
		t.Fatalf("import over a removed sheet: %+v %v", saved, err)
	}
	input.Play.Currency["gp"] = 3
	edited, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "edit-after-import", ExpectedRevision: saved.Revision, Inputs: &input})
	if err != nil || edited.Status != "ready" || edited.Revision != 32 {
		t.Fatalf("edit after import: %+v %v", edited, err)
	}
}

func TestDMGrantIsStampedByCoordinatorAndImportNeedsReauthorization(t *testing.T) {
	c, _, _, meta := fixture(t)
	meta.Actor.Role = "dm"
	meta.Actor.ID = "real-dm"
	grant := model.Grant{ID: "forged-id", ActorID: "forged-actor", Name: "Reward", Reason: "Quest completed", EffectiveLevel: 1, Condition: "always"}
	p := review(t, c, meta, Request{Operation: "grant", OperationID: "grant-request", Grant: &grant})
	if got := p.Evaluation.Inputs.Grants[0]; got.ActorID != "real-dm" || got.ID != "grant-grant-request" || got.GrantedAt == "" {
		t.Fatalf("untrusted provenance persisted: %+v", got)
	}
	input := model.Blank()
	input.Grants = []model.Grant{grant}
	if _, err := invoke(t, c, meta, "preview", Request{Operation: "import", OperationID: "import-request", Inputs: &input}); err == nil {
		t.Fatal("import silently trusted grants")
	}
	p = review(t, c, meta, Request{Operation: "import", OperationID: "import-request", Inputs: &input, ReauthorizeGrants: true})
	if p.Evaluation.Inputs.Grants[0].ActorID != "real-dm" {
		t.Fatal("import retained claimed actor")
	}
}
func TestReviewRejectsConcurrentAndRulesChangesAndMissingProviders(t *testing.T) {
	c, data, engine, meta := fixture(t)
	input := model.Blank()
	p := review(t, c, meta, Request{Operation: "build", OperationID: "operation-one", Inputs: &input})
	request := Request{Token: p.Token, OperationID: "operation-one"}
	engine.generation = "engine-two"
	response, err := invoke(t, c, meta, "commit", request)
	if err != nil || response.Status != "rules-changed" || data.writes != 0 {
		t.Fatalf("stale rules accepted: %+v %v", response, err)
	}
	engine.generation = "engine-one"
	data.revision = 1
	concurrent := c.previews[p.Token].State
	concurrent.OperationID = "another-operation"
	data.state = &concurrent
	response, err = invoke(t, c, meta, "commit", request)
	if err != nil || response.Status != "conflict" || data.writes != 0 {
		t.Fatal("stale revision accepted")
	}
	data.revision = 0
	data.state = nil
	engine.unavailable = true
	response, err = invoke(t, c, meta, "load", Request{})
	if err != nil || response.Status != "unavailable" {
		t.Fatal("missing provider did not preserve read-only state")
	}
}
func TestSaveAdoptsChangedRulesWithPendingInputAndClearsRecovery(t *testing.T) {
	c, data, engine, meta := fixture(t)
	input := model.Blank()
	created, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "initial-character", Inputs: &input})
	if err != nil || created.Status != "ready" {
		t.Fatalf("create: %+v %v", created, err)
	}
	input.Play.Currency = map[string]float64{"gp": 9}
	// Rules that raise something new about the character wait for review.
	engine.generation, engine.notice = "engine-two", "raised-by-the-new-rules"
	request := Request{Operation: "build", OperationID: "pending-character", ExpectedRevision: created.Revision, Inputs: &input}
	blocked, err := invoke(t, c, meta, "save", request)
	if err != nil || blocked.Status != "rules-changed" || !blocked.RulesChanged || data.writes != 1 || data.state.Inputs.Play.Currency["gp"] != 0 {
		t.Fatalf("changed rules did not block autosave: %+v %v", blocked, err)
	}
	request.Operation = "adopt-rules"
	request.OperationID = "adopt-current-rules"
	request.AdoptRules = true
	saved, err := invoke(t, c, meta, "save", request)
	if err != nil || saved.Status != "ready" || saved.RulesChanged || saved.Revision != created.Revision+1 {
		t.Fatalf("adoption did not clear recovery: %+v %v", saved, err)
	}
	if saved.State.Inputs.Play.Currency["gp"] != input.Play.Currency["gp"] || saved.State.Rules.EngineGeneration != engine.generation || data.writes != 2 {
		t.Fatalf("adoption lost input or rules identity: %+v", saved)
	}
	retried, err := invoke(t, c, meta, "save", request)
	if err != nil || retried.Revision != saved.Revision || retried.RulesChanged || data.writes != 2 {
		t.Fatalf("adoption retry wrote twice: %+v %v", retried, err)
	}
	request.OperationID = "stale-adoption-request"
	conflict, err := invoke(t, c, meta, "save", request)
	if err != nil || conflict.Status != "conflict" || data.writes != 2 {
		t.Fatalf("adoption bypassed the opening revision: %+v %v", conflict, err)
	}
}

func TestHiddenCoreAndUnknownFieldsRejected(t *testing.T) {
	c, data, _, meta := fixture(t)
	data.forbidden = true
	if _, err := invoke(t, c, meta, "load", Request{}); err == nil {
		t.Fatal("hidden core exposed")
	}
	_, err := c.HandleRPC(context.Background(), workerrpc.Request{Method: "service/" + Contract + "/preview", Meta: meta, Params: json.RawMessage(`{"contractVersion":"character.v3","key":"hero","admin":true}`)})
	if err == nil {
		t.Fatal("unknown request accepted")
	}
}

// A build carries the page's whole character, but what was authored in play
// and what a DM granted stay as they were saved.
func TestABuildReplacesOnlyTheBuild(t *testing.T) {
	c, data, _, meta := fixture(t)
	input := model.Blank()
	input.Build.Species = "dwarf"
	input.Play.Currency = map[string]float64{"gp": 99}
	input.Grants = []model.Grant{{ID: "forged", ActorID: "dm", Active: true}}
	created, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "first-build", Inputs: &input})
	if err != nil || created.Status != "ready" || data.state.Inputs.Build.Species != "dwarf" || len(data.state.Inputs.Play.Currency) != 0 || len(data.state.Inputs.Grants) != 0 {
		t.Fatalf("a new character took more than its build: %+v %v", created, err)
	}
	command(t, c, meta, "earned", map[string]any{"operation": "change-coins", "coin": "gp", "amount": 5})
	input.Build.Species = "elf"
	saved, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "second-build", ExpectedRevision: data.revision, Inputs: &input})
	if err != nil || saved.Status != "ready" || data.state.Inputs.Build.Species != "elf" || data.state.Inputs.Play.Currency["gp"] != 5 {
		t.Fatalf("a build changed play: %+v %v", data.state.Inputs, err)
	}
	// No other change carries inputs.
	if _, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "play-with-inputs", Change: playCommand(map[string]any{"operation": "set-inspiration", "enabled": true}), Inputs: &input}); err == nil {
		t.Fatal("a play command brought inputs")
	}
}

func TestACommandDoesNotRecreateARemovedSheet(t *testing.T) {
	c, data, _, meta := fixture(t)
	change := map[string]any{"operation": "set-inspiration", "enabled": true}
	command(t, c, meta, "first", change)
	data.state = nil
	data.revision++
	if removed := command(t, c, meta, "late", change); removed.Status != "conflict" || removed.State != nil || data.state != nil {
		t.Fatalf("a command started an empty character: %+v", removed)
	}
	// Naming the removed sheet's revision starts it on purpose.
	started, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "start-again", ExpectedRevision: data.revision, Change: playCommand(change)})
	if err != nil || started.Status != "ready" || data.state == nil {
		t.Fatalf("start: %+v %v", started, err)
	}
}

func TestNewCharactersCannotForgePlayLedger(t *testing.T) {
	c, _, _, meta := fixture(t)
	for _, mutate := range []func(*model.Inputs){
		func(i *model.Inputs) { i.Play.Rolls = append(i.Play.Rolls, model.PlayRoll{ID: "claimed-roll"}) },
		func(i *model.Inputs) {
			i.Build.Spells.Acquisitions = append(i.Build.Spells.Acquisitions, model.SpellAcquisition{ID: "claimed-copy"})
		},
		func(i *model.Inputs) {
			i.Build.Spells.Swaps = append(i.Build.Spells.Swaps, model.SpellSwap{ClassID: "claimed-swap"})
		},
	} {
		input := model.Blank()
		mutate(&input)
		if _, err := invoke(t, c, meta, "preview", Request{Operation: "adopt-rules", OperationID: "claimed-operation", Inputs: &input}); err == nil {
			t.Fatal("creation forged a play ledger")
		}
	}
}

func TestImportedGrantItemReferencesAreRemapped(t *testing.T) {
	c, _, _, meta := fixture(t)
	meta.Actor.Role = "dm"
	input := model.Blank()
	input.Grants = []model.Grant{{ID: "external-grant", Name: "Reward", Reason: "Imported reward", Active: true, ItemID: "reward-item"}}
	input.Play.Inventory = []model.Item{{ID: "reward-item", GrantID: "external-grant"}}
	next, err := c.propose(context.Background(), meta, Request{Operation: "import", OperationID: "import-operation", Inputs: &input, ReauthorizeGrants: true}, nil, model.Blank())
	if err != nil || next.Play.Inventory[0].GrantID != next.Grants[0].ID || next.Grants[0].ActorID != meta.Actor.ID {
		t.Fatalf("imported grant lost ownership: %+v %v", next, err)
	}
}

func TestAutosaveUsesCurrentStateAndRejectsHistory(t *testing.T) {
	c, data, engine, meta := fixture(t)
	input := model.Blank()
	request := Request{Operation: "build", OperationID: "automatic-save", Inputs: &input}
	saved, err := invoke(t, c, meta, "save", request)
	if err != nil || saved.Revision != 1 || data.writes != 1 {
		t.Fatalf("save: %+v %v", saved, err)
	}
	again, err := invoke(t, c, meta, "save", request)
	if err != nil || again.Revision != 1 || data.writes != 1 {
		t.Fatal("retry repeated write", err)
	}
	for _, method := range []string{"history", "revision", "compare"} {
		if _, err := invoke(t, c, meta, method, Request{}); err == nil {
			t.Fatal("removed method remained callable", method)
		}
	}
	stale, err := invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "stale-save", Inputs: &input})
	if err != nil || stale.Status != "conflict" || data.writes != 1 {
		t.Fatal("stale save wrote", stale, err)
	}
	engine.invalid = true
	invalid, err := invoke(t, c, meta, "save", Request{Operation: "build", ExpectedRevision: 1, OperationID: "invalid-save", Inputs: &input})
	if err != nil || invalid.Status != "invalid" || data.writes != 1 {
		t.Fatal("invalid save wrote", invalid, err)
	}
	if _, err := invoke(t, c, meta, "save", Request{Operation: "restore", ExpectedRevision: 1, OperationID: "removed-restore"}); err == nil {
		t.Fatal("restore remained available")
	}
}

func TestRetroactiveOriginEditWithdrawsOnlyPreviouslySavedChoices(t *testing.T) {
	c, data, engine, meta := fixture(t)
	input := model.Blank()
	input.Build.Species = "old-origin"
	input.Build.Choices = []model.Choice{{ID: "origin-choice", Value: json.RawMessage(`"old-option"`)}}
	saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "original-origin", Inputs: &input})
	if err != nil || saved.Status != "ready" {
		t.Fatal(saved, err)
	}
	engine.inspect = func(input model.Inputs) []model.Issue {
		for _, choice := range input.Build.Choices {
			if choice.ID == "origin-choice" && input.Build.Species != "old-origin" {
				return []model.Issue{{ID: "unavailable-choice:origin-choice#0", Target: "origin-choice", Severity: "blocker"}}
			}
		}
		return nil
	}
	input.Build.Species = "new-origin"
	saved, err = invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "changed-origin", Inputs: &input, ExpectedRevision: 1})
	if err != nil || saved.Status != "ready" || len(data.state.Inputs.Build.Choices) != 0 {
		t.Fatal("withdrawn choice blocked retroactive edit", saved, err)
	}
	input = data.state.Inputs
	input.Build.Choices = []model.Choice{{ID: "origin-choice", Value: json.RawMessage(`"forged-option"`)}}
	saved, err = invoke(t, c, meta, "save", Request{Operation: "build", OperationID: "illegal-new-choice", Inputs: &input, ExpectedRevision: 2})
	if err != nil || saved.Status != "invalid" || data.writes != 2 {
		t.Fatal("new illegal choice was silently accepted", saved, err)
	}
}

func TestRejectedPlayActionAnswersWithTheRulesReason(t *testing.T) {
	c, data, engine, meta := fixture(t)
	input := model.Blank()
	saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "create-hero", Inputs: &input})
	if err != nil {
		t.Fatal(err)
	}
	c.engine = providerCall(func(ctx context.Context, meta *workerrpc.Meta, call workerrpc.ServiceCall) (workerrpc.ServiceResult, error) {
		if call.Method == "character-play" {
			issue := workerrpc.Localized("Copying this spell requires {0} GP.", "Copying this spell requires 50 GP.", map[string]any{"0": "50"})
			return workerrpc.ServiceResult{}, workerrpc.NewRPCError(workerrpc.JSONRPCInvalidParams, workerrpc.KindInvalidRequest, issue.Text, false, workerrpc.IssueDetails(issue))
		}
		return engine.Call(ctx, meta, call)
	})
	response, err := invoke(t, c, meta, "save", Request{Operation: "play", OperationID: "spend-resource", ExpectedRevision: saved.Revision, Change: playCommand(map[string]any{"operation": "rest", "rest": "short"})})
	if err != nil || response.Status != "invalid" || response.Message != "Copying this spell requires 50 GP." || data.writes != 1 {
		t.Fatalf("rejected play = %+v, %v, writes %d", response, err, data.writes)
	}
	// The refusal keeps the Engine's catalog key, so the sheet can translate it.
	want := &MessageText{Text: response.Message, Key: "Copying this spell requires {0} GP.", Args: map[string]string{"0": "50"}, Addon: saved.State.Rules.EngineID}
	if saved.State.Rules.EngineID == "" || !reflect.DeepEqual(response.MessageText, want) {
		t.Fatalf("refusal text = %+v, want %+v", response.MessageText, want)
	}
}
