// Package character coordinates authenticated current character state.
// All rules belong to the selected engine; this package owns persistence only.
package character

import (
	"encoding/json"
	"fmt"
	model "github.com/pjunak/addon-dnd-engine/character"
	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"
	"strconv"
	"time"
)

const Contract = "dnd5e.character"
const Version = "4.6.0"
const SchemaVersion = "6.3.0"

// previousSchemaVersion is the format this release still reads: 6.3.0 only
// added optional fields, such as an item's kind. Remove it in the next release
// (docs/RULES_EDGE_CASES.md#changing-the-stored-format).
const previousSchemaVersion = "6.2.0"

var reference = workerrpc.AddonDataReference{Kind: workerrpc.AddonDataRecordExtension, DataID: "dnd-sheets"}

type RulesContext struct {
	EngineID         string         `json:"engineId"`
	EngineVersion    string         `json:"engineVersion"`
	EngineGeneration string         `json:"engineGeneration"`
	Identity         map[string]any `json:"identity"`
}
type Projection struct {
	Sheet        model.Sheet                  `json:"sheet"`
	Explanations map[string]model.Explanation `json:"explanations"`
	Evidence     []model.Evidence             `json:"evidence"`
	Issues       []model.Issue                `json:"issues"`
}

// StoredSchema is the schema of the saved format, State. It leaves out the
// Engine's temporary effect marks and magic weapons' extra damage: every
// evaluation derives them anew, the worker never saves them (projectionOf), and
// so the stored format does not depend on them.
func StoredSchema() map[string]any {
	schema := model.Schema(State{})
	defs := schema["$defs"].(map[string]any)
	delete(defs["Sheet"].(map[string]any)["properties"].(map[string]any), "temporaryEffects")
	delete(defs["Attack"].(map[string]any)["properties"].(map[string]any), "extraDamage")
	for _, name := range []string{"TemporaryEffect", "EffectCause", "EffectChange", "ExtraDamage"} {
		delete(defs, name)
	}
	return schema
}

type State struct {
	SchemaVersion string       `json:"schemaVersion"`
	Inputs        model.Inputs `json:"inputs"`
	Projection    Projection   `json:"projection"`
	Rules         RulesContext `json:"rules"`
	OperationID   string       `json:"operationId"`
}
type Request struct {
	ContractVersion   string        `json:"contractVersion"`
	Key               string        `json:"key"`
	ExpectedRevision  int64         `json:"expectedRevision,omitempty"`
	Operation         string        `json:"operation,omitempty"`
	OperationID       string        `json:"operationId,omitempty"`
	Inputs            *model.Inputs `json:"inputs,omitempty"`
	Change            *PlayCommand  `json:"change,omitempty"`
	Grant             *model.Grant  `json:"grant,omitempty"`
	GrantID           string        `json:"grantId,omitempty"`
	Token             string        `json:"token,omitempty"`
	AdoptRules        bool          `json:"adoptRules,omitempty"`
	ReauthorizeGrants bool          `json:"reauthorizeGrants,omitempty"`
	// View asks for the play answer: the play view and the authored inputs
	// instead of the saved state and the evaluation.
	View bool `json:"view,omitempty"`
}
type Response struct {
	ContractVersion string `json:"contractVersion"`
	Status          string `json:"status"`
	Message         string `json:"message"`
	// MessageText is Message with its catalog key when it has one.
	MessageText *MessageText  `json:"messageText,omitempty"`
	Key         string        `json:"key"`
	Revision    int64         `json:"revision"`
	ActorID     string        `json:"actorId"`
	Role        string        `json:"role"`
	State       *State        `json:"state,omitempty"`
	Evaluation  *model.Result `json:"evaluation,omitempty"`
	// View and Inputs are the play answer of a request with View: the saved
	// character as a sheet shows it in play, and what the player authored.
	// They are absent for a character without a sheet.
	View         *View          `json:"view,omitempty"`
	Inputs       *model.Inputs  `json:"inputs,omitempty"`
	Policy       map[string]any `json:"policy,omitempty"`
	Changes      []Difference   `json:"changes,omitempty"`
	Token        string         `json:"token,omitempty"`
	ExpiresAt    string         `json:"expiresAt,omitempty"`
	RulesChanged bool           `json:"rulesChanged"`
	// Adopted lists the calculated sheet values that changed when changed
	// rules were adopted without review, because they left everything the
	// player authored as it was. The next save stores the adopted rules; until
	// then every answer repeats the list.
	Adopted []Difference `json:"adopted,omitempty"`
	// Withdrawn lists the saved selections this change removed because the
	// rules no longer allow them.
	Withdrawn []Difference `json:"withdrawn,omitempty"`
}

// MessageText is a message with its key in a message catalog, which the
// browser shows in the reader's language with i18n.message: a key of this
// add-on's catalog, or of the rules engine's catalog when Addon names it.
// Args fill the key's {0}-style placeholders; Text is already filled.
type MessageText struct {
	Text  string            `json:"text"`
	Key   string            `json:"key"`
	Args  map[string]string `json:"args,omitempty"`
	Addon string            `json:"addon,omitempty"`
}

// say sets the message from a template of this add-on's catalog.
func (response *Response) say(template string, args ...any) {
	text := model.NewText(template, args...)
	response.Message = text.Label
	response.MessageText = &MessageText{Text: text.Label, Key: template, Args: map[string]string{}}
	for index, value := range text.LabelArgs {
		response.MessageText.Args[strconv.Itoa(index)] = value
	}
	if len(response.MessageText.Args) == 0 {
		response.MessageText.Args = nil
	}
}

// blocked sets the message to the rules' reason an own command cannot be
// saved: the first blocking issue the saved character did not have.
func (response *Response) blocked(saved *State, result model.Result, engineID string) {
	known := map[string]bool{}
	if saved != nil {
		for _, issue := range saved.Projection.Issues {
			known[issue.ID] = true
		}
	}
	for _, issue := range result.Issues {
		if known[issue.ID] || issue.Severity != model.SeverityBlocker {
			continue
		}
		response.Message = issue.Message
		if issue.MessageKey != "" && engineID != "" {
			response.MessageText = &MessageText{Text: issue.Message, Key: issue.MessageKey, Addon: engineID}
			for index, value := range issue.MessageArgs {
				if response.MessageText.Args == nil {
					response.MessageText.Args = map[string]string{}
				}
				response.MessageText.Args[strconv.Itoa(index)] = value
			}
		}
		return
	}
}

// refused sets the message to a play change the rules engine refused. Its
// wording is keyed in that engine's catalog, which engineID names.
func (response *Response) refused(failure *workerrpc.RPCError, engineID string) {
	response.Message = failure.Message
	var details struct {
		IssueKey  string         `json:"issueKey"`
		IssueArgs map[string]any `json:"issueArgs"`
	}
	if engineID == "" || failure.Data == nil || json.Unmarshal(failure.Data.Details, &details) != nil || details.IssueKey == "" {
		return
	}
	args := map[string]string{}
	for name, value := range details.IssueArgs {
		args[name] = fmt.Sprint(value)
	}
	if len(args) == 0 {
		args = nil
	}
	response.MessageText = &MessageText{Text: failure.Message, Key: details.IssueKey, Args: args, Addon: engineID}
}

type Difference struct {
	Path   string `json:"path"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}
type evaluated struct {
	ContractVersion string         `json:"contractVersion"`
	Identity        map[string]any `json:"identity"`
	Evaluation      model.Result   `json:"evaluation"`
	Policy          map[string]any `json:"policy"`
}
type preview struct {
	Key, ActorID, Role, Generation, OperationID string
	Revision                                    int64
	Expires                                     time.Time
	State                                       State
}

func raw(value any) json.RawMessage { body, _ := json.Marshal(value); return body }
