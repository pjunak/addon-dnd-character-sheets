package character

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	model "github.com/pjunak/addon-dnd-engine/character"
	"github.com/santhosh-tekuri/jsonschema/v6"
)

// storedSchemaDigest pins the schema of the stored format SchemaVersion names.
// A change to the stored types needs a new SchemaVersion and a plan for the
// saved sheets; see docs/RULES_EDGE_CASES.md#changing-the-stored-format.
const storedSchemaDigest = "7c1b3ea35a6fd1f0563c33f9dc449b243bf217e46e72a624c26288bf015dc167"

func TestStoredSchemaChangesNeedANewVersion(t *testing.T) {
	// The digest does not depend on the schema's formatting.
	var schema any
	if err := json.Unmarshal(raw(StoredSchema()), &schema); err != nil {
		t.Fatal(err)
	}
	canonical, err := json.Marshal(schema)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(canonical)
	if current := hex.EncodeToString(sum[:]); current != storedSchemaDigest {
		t.Fatalf("the stored schema changed: bump SchemaVersion (now %s) and the manifest's schemaVersion, decide what happens to saved sheets (docs/RULES_EDGE_CASES.md#changing-the-stored-format), then set storedSchemaDigest to %s", SchemaVersion, current)
	}
	// The host tracks stored-format changes by the manifest's schemaVersion.
	body, err := os.ReadFile(filepath.Join("..", "..", "addon.json"))
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		RecordExtensions []struct {
			DataID        string `json:"id"`
			SchemaVersion string `json:"schemaVersion"`
		} `json:"recordExtensions"`
	}
	if err := json.Unmarshal(body, &manifest); err != nil {
		t.Fatal(err)
	}
	for _, extension := range manifest.RecordExtensions {
		if extension.DataID == reference.DataID && extension.SchemaVersion != SchemaVersion {
			t.Fatalf("addon.json declares schemaVersion %s for %s, the worker writes %s", extension.SchemaVersion, reference.DataID, SchemaVersion)
		}
	}
}

// testdata/sheet-state.json is a complete sheet saved in the previous format.
// It must keep loading, as the current one, and validating against the schema
// the host checks before every write.
func TestSavedSheetLoads(t *testing.T) {
	schemaBody, err := os.ReadFile(filepath.Join("..", "..", "contracts", "sheet-state.schema.json"))
	if err != nil {
		t.Fatal(err)
	}
	document, err := jsonschema.UnmarshalJSON(bytes.NewReader(schemaBody))
	if err != nil {
		t.Fatal(err)
	}
	compiler := jsonschema.NewCompiler()
	compiler.DefaultDraft(jsonschema.Draft2020)
	compiler.AssertFormat()
	if err := compiler.AddResource("file:///addon/contracts/sheet-state.schema.json", document); err != nil {
		t.Fatal(err)
	}
	schema, err := compiler.Compile("file:///addon/contracts/sheet-state.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join("testdata", "sheet-state.json"))
	if err != nil {
		t.Fatal(err)
	}
	state, err := decodeState(body)
	if err != nil {
		t.Fatal(err)
	}
	if state.SchemaVersion != SchemaVersion {
		t.Fatalf("the saved sheet loaded as %s", state.SchemaVersion)
	}
	if len(state.Inputs.Play.Inventory) == 0 || state.Projection.Sheet.Calculation == nil {
		t.Fatal("the saved sheet loaded incompletely")
	}
	for name, value := range map[string][]byte{"the saved sheet": body, "the sheet saved again": raw(state)} {
		instance, err := jsonschema.UnmarshalJSON(bytes.NewReader(value))
		if err != nil {
			t.Fatal(err)
		}
		if err := schema.Validate(instance); err != nil {
			t.Fatalf("%s does not match contracts/sheet-state.schema.json: %v", name, err)
		}
	}
}

func TestOnlyTheCurrentStoredFormatLoads(t *testing.T) {
	saved := func(change func(map[string]any)) []byte {
		var value map[string]any
		if err := json.Unmarshal(raw(State{SchemaVersion: SchemaVersion, Inputs: model.Blank()}), &value); err != nil {
			t.Fatal(err)
		}
		change(value)
		return raw(value)
	}
	if _, err := decodeState(saved(func(map[string]any) {})); err != nil {
		t.Fatal(err)
	}
	if _, err := decodeState(saved(func(value map[string]any) { value["unexpected"] = true })); err == nil {
		t.Fatal("an unknown field was accepted")
	}
	if _, err := decodeState(saved(func(value map[string]any) { value["schemaVersion"] = "6.1.0" })); err == nil {
		t.Fatal("an older stored format was accepted")
	}
}

func TestListsMissingFromASavedSheetLoadEmpty(t *testing.T) {
	body, err := os.ReadFile(filepath.Join("testdata", "sheet-state.json"))
	if err != nil {
		t.Fatal(err)
	}
	var value map[string]any
	if err := json.Unmarshal(body, &value); err != nil {
		t.Fatal(err)
	}
	sheet := value["projection"].(map[string]any)["sheet"].(map[string]any)
	delete(sheet["resources"].([]any)[0].(map[string]any), "recharge")
	state, err := decodeState(raw(value))
	if err != nil {
		t.Fatal(err)
	}
	if recharge := state.Projection.Sheet.Resources[0].Recharge; recharge == nil || len(recharge) != 0 {
		t.Fatalf("a resource saved without a recharge loaded %#v", recharge)
	}
}
