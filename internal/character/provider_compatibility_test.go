package character

import (
	"bytes"
	"context"
	"errors"
	"testing"

	model "github.com/pjunak/addon-dnd-engine/character"
	"github.com/pjunak/ttrpg-codex/sdk/go/jsonexact"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
)

type providerCall func(context.Context, *workerrpc.Meta, workerrpc.ServiceCall) (workerrpc.ServiceResult, error)

func (call providerCall) Call(ctx context.Context, meta *workerrpc.Meta, request workerrpc.ServiceCall) (workerrpc.ServiceResult, error) {
	return call(ctx, meta, request)
}

func TestConditionRecoveryRequiresLongRestAndPreservesOrder(t *testing.T) {
	before := []model.Condition{{ID: "a", Level: 1}, {ID: "b", Level: 3}, {ID: "c", Level: 1}}
	after := []model.Condition{{ID: "b", Level: 2}, before[2]}
	for _, change := range []*model.PlayCommand{nil, {Operation: model.PlayRest, Rest: model.RestShort}, {Operation: model.PlayHeal}} {
		if preservesConditions(before, after, change) {
			t.Fatal("conditions changed outside a long rest")
		}
	}
	rest := &model.PlayCommand{Operation: model.PlayRest, Rest: model.RestLong}
	if !preservesConditions(before, after, rest) || !preservesConditions(before, before, rest) {
		t.Fatal("valid long rest refused")
	}
	for _, invalid := range [][]model.Condition{
		nil, {before[2], before[1]}, {{ID: "b", Level: 1}}, {{ID: "b", Level: 4}},
		{{ID: "a", Level: 0}, before[1]}, {before[1], {ID: "new", Level: 1}},
	} {
		if preservesConditions(before, invalid, rest) {
			t.Fatalf("accepted invalid recovery: %+v", invalid)
		}
	}
}

func TestIncompatibleProviderPreservesSavedReadingAndRejectsEdits(t *testing.T) {
	for _, scenario := range []string{"malformed-result", "response-version", "evaluation-version", "broker-validation", "broker-request", "dropped-inspiration", "changed-inspiration", "dropped-conditions", "changed-conditions", "dropped-quick-use", "changed-quick-use", "dropped-containers", "changed-containers", "dropped-membership", "changed-membership", "dropped-placement", "changed-placement"} {
		t.Run(scenario, func(t *testing.T) {
			c, data, engine, meta := fixture(t)
			input := model.Blank()
			inspiration := true
			input.Play.Inspiration = &inspiration
			input.Play.Conditions = []model.Condition{{ID: "fatigue", Level: 2}}
			input.Play.Inventory = []model.Item{{ID: "one", Name: "Supplies", Quantity: 1, Location: "carried"}, {ID: "two", Name: "Other supplies", Quantity: 2, Location: "carried"}}
			input.Play.QuickUse = []string{"one"}
			input.Play.Containers = []model.Container{{ID: "pack", Name: "Pack"}, {ID: "pouch", Name: "Pouch"}}
			input.Play.Inventory[0].ContainerID = "pack"
			input.Play.Inventory[1].Location = "equipped"
			input.Play.Inventory[1].BodyPlacement = "neck"
			saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "initial-character", Inputs: &input})
			if err != nil || saved.Status != "ready" {
				t.Fatalf("seed: %+v %v", saved, err)
			}
			before := raw(saved.State)
			c.engine = providerCall(func(ctx context.Context, meta *workerrpc.Meta, request workerrpc.ServiceCall) (workerrpc.ServiceResult, error) {
				if scenario == "broker-validation" || scenario == "broker-request" {
					kind := workerrpc.KindValidationFailed
					if scenario == "broker-request" {
						kind = workerrpc.KindInvalidRequest
					}
					return workerrpc.ServiceResult{}, failure(kind, "Provider contract rejected the call")
				}
				result, err := engine.Call(ctx, meta, request)
				if scenario == "malformed-result" {
					result.Result = []byte(`{"broken":true}`)
				} else {
					var value evaluated
					if err := jsonexact.Decode(result.Result, &value); err != nil {
						t.Fatal(err)
					}
					if scenario == "response-version" {
						value.ContractVersion = "rules-character-response.v99"
					} else if scenario == "dropped-conditions" {
						value.Evaluation.Inputs.Play.Conditions = nil
					} else if scenario == "changed-conditions" {
						value.Evaluation.Inputs.Play.Conditions[0].Level = 1
					} else if scenario == "dropped-quick-use" {
						value.Evaluation.Inputs.Play.QuickUse = nil
					} else if scenario == "changed-quick-use" {
						value.Evaluation.Inputs.Play.QuickUse = []string{"two"}
					} else if scenario == "dropped-containers" {
						value.Evaluation.Inputs.Play.Containers = nil
					} else if scenario == "changed-containers" {
						value.Evaluation.Inputs.Play.Containers[0].Name = "Rewritten"
					} else if scenario == "dropped-membership" {
						value.Evaluation.Inputs.Play.Inventory[0].ContainerID = ""
					} else if scenario == "changed-membership" {
						value.Evaluation.Inputs.Play.Inventory[0].ContainerID = "pouch"
					} else if scenario == "dropped-placement" {
						value.Evaluation.Inputs.Play.Inventory[1].BodyPlacement = ""
					} else if scenario == "changed-placement" {
						value.Evaluation.Inputs.Play.Inventory[1].BodyPlacement = "face"
					} else if scenario == "dropped-inspiration" {
						value.Evaluation.Inputs.Play.Inspiration = nil
					} else if scenario == "changed-inspiration" {
						spent := false
						value.Evaluation.Inputs.Play.Inspiration = &spent
					} else {
						value.Evaluation.ContractVersion = "character-inputs.v99"
					}
					result.Result = raw(value)
				}
				return result, err
			})
			loaded, err := invoke(t, c, meta, "load", Request{})
			if err != nil || loaded.Status != "unavailable" || loaded.Revision != saved.Revision || !bytes.Equal(raw(loaded.State), before) {
				t.Fatalf("incompatible provider hid or changed the saved character: %+v %v", loaded, err)
			}
			for _, method := range []string{"evaluate", "preview", "save"} {
				_, err := invoke(t, c, meta, method, Request{Operation: "build", OperationID: "rejected-character", ExpectedRevision: saved.Revision, Inputs: &input})
				var rpcError *workerrpc.RPCError
				if !errors.As(err, &rpcError) || rpcError.Data == nil ||
					(rpcError.Data.Kind != workerrpc.KindValidationFailed && rpcError.Data.Kind != workerrpc.KindInvalidRequest) {
					t.Fatalf("%s swallowed a provider validation error: %v", method, err)
				}
			}
			if data.writes != 1 || data.revision != saved.Revision || !bytes.Equal(raw(data.state), before) {
				t.Fatal("read or rejected edits changed persisted state")
			}
		})
	}
}
