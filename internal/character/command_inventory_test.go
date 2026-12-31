package character

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	"github.com/pjunak/ttrpg-codex/sdk/go/workerrpc"

	model "github.com/pjunak/addon-dnd-engine/character"
)

// packed builds and saves a character with a backpack, a pinned potion and a
// wand that owns a use, a switch and a spell choice.
func packed(t *testing.T, c *Coordinator, meta *workerrpc.Meta) {
	t.Helper()
	input := model.Blank()
	input.Play.Containers = []model.Container{{ID: "pack", Name: "Backpack", ItemID: "backpack"}}
	input.Play.Inventory = []model.Item{
		{ID: "backpack", Name: "Backpack", Quantity: 1, Location: "carried"},
		{ID: "potion", Name: "Potion", Quantity: 2, Location: "carried", ContainerID: "pack"},
		{ID: "wand", Name: "Wand", Quantity: 1, Location: "equipped", Attuned: true, BodyPlacement: "hands", GrantID: "grant-wand"},
	}
	input.Play.QuickUse = []string{"potion", "wand"}
	input.Play.ResourceUses = map[string]int{"item:wand:charges": 2, "second-wind": 1}
	input.Play.ActiveFeatures = map[string]bool{"item:wand:glow": true, "rage": true}
	input.Build.Spells.GrantChoices = map[string][]string{"item:wand:spell": {"light"}, "feat:initiate": {"guidance"}}
	input.Build.Spells.CastingAbilities = map[string]string{"item:wand:spell": "INT"}
	if saved, err := invoke(t, c, meta, "save", Request{Operation: "adopt-rules", OperationID: "packed-character", Inputs: &input}); err != nil || saved.Status != "ready" {
		t.Fatalf("build: %+v %v", saved, err)
	}
}

func TestInventoryCommandsAddEditAndRemoveItems(t *testing.T) {
	c, data, _, meta := fixture(t)
	packed(t, c, meta)
	inventory := func() []model.Item { return data.state.Inputs.Play.Inventory }
	rope := map[string]any{"id": "rope", "name": "Rope", "quantity": 1, "location": "carried", "containerId": "pack", "attuned": false, "acquisition": "", "notes": ""}

	if answer := command(t, c, meta, "rope", map[string]any{"operation": "add-item", "item": rope}); answer.Status != "ready" || len(inventory()) != 4 || inventory()[3].ContainerID != "pack" {
		t.Fatalf("add: %+v %+v", answer, inventory())
	}
	// The same item again is already there; another under its ID is refused, and so is a DM grant's.
	writes := data.writes
	if again := command(t, c, meta, "rope-again", map[string]any{"operation": "add-item", "item": rope}); again.Status != "ready" || len(inventory()) != 4 {
		t.Fatalf("the same item twice: %+v", again)
	}
	other := map[string]any{"id": "rope", "name": "Chain", "quantity": 1, "location": "carried", "attuned": false, "acquisition": "", "notes": ""}
	granted := map[string]any{"id": "ring", "name": "Ring", "quantity": 1, "location": "carried", "attuned": false, "acquisition": "", "notes": "", "grantId": "grant-ring"}
	for id, item := range map[string]map[string]any{"taken": other, "granted": granted} {
		if answer := command(t, c, meta, id, map[string]any{"operation": "add-item", "item": item}); answer.Status != "invalid" || answer.MessageText == nil || len(inventory()) != 4 {
			t.Fatalf("%s: %+v", id, answer)
		}
	}
	if data.writes != writes+1 {
		t.Fatalf("refused items were saved: %d", data.writes-writes)
	}

	// An edit replaces what the player authored and keeps the count and the DM grant.
	edited := map[string]any{"id": "wand", "name": "Wand of Sparks", "quantity": 9, "location": "carried", "attuned": false, "acquisition": "", "notes": "Hums.", "grantId": "forged"}
	command(t, c, meta, "wand-edit", map[string]any{"operation": "edit-item", "item": edited})
	wand := inventory()[2]
	if wand.Name != "Wand of Sparks" || wand.Notes != "Hums." || wand.Location != "carried" || wand.Attuned || wand.BodyPlacement != "" || wand.Quantity != 1 || wand.GrantID != "grant-wand" {
		t.Fatalf("edited wand: %+v", wand)
	}
	missing := map[string]any{"id": "sword", "name": "Sword", "quantity": 1, "location": "carried", "attuned": false, "acquisition": "", "notes": ""}
	if answer := command(t, c, meta, "sword-edit", map[string]any{"operation": "edit-item", "item": missing}); answer.Status != "invalid" || answer.Message != "This item is no longer in the inventory." {
		t.Fatalf("editing a missing item: %+v", answer)
	}

	// A removed item takes its pin and what it gave with it; a container that was it stays.
	command(t, c, meta, "wand-gone", map[string]any{"operation": "remove-item", "itemId": "wand"})
	command(t, c, meta, "backpack-gone", map[string]any{"operation": "remove-item", "itemId": "backpack"})
	saved := data.state.Inputs
	if len(inventory()) != 2 || !slices.Equal(saved.Play.QuickUse, []string{"potion"}) ||
		!reflect.DeepEqual(saved.Play.ResourceUses, map[string]int{"second-wind": 1}) || !reflect.DeepEqual(saved.Play.ActiveFeatures, map[string]bool{"rage": true}) ||
		!reflect.DeepEqual(saved.Build.Spells.GrantChoices, map[string][]string{"feat:initiate": {"guidance"}}) || len(saved.Build.Spells.CastingAbilities) != 0 ||
		!slices.Equal(saved.Play.Containers, []model.Container{{ID: "pack", Name: "Backpack"}}) {
		t.Fatalf("after removal: %s", raw(saved))
	}
	if gone := command(t, c, meta, "wand-gone-again", map[string]any{"operation": "remove-item", "itemId": "wand"}); gone.Status != "ready" || len(inventory()) != 2 {
		t.Fatalf("removing a removed item: %+v", gone)
	}
}

func TestAnEmptiedEntryIsNeitherWornNorAttuned(t *testing.T) {
	c, data, _, meta := fixture(t)
	packed(t, c, meta)
	command(t, c, meta, "wand-spent", map[string]any{"operation": "change-item-quantity", "itemId": "wand", "amount": -1})
	if wand := data.state.Inputs.Play.Inventory[2]; wand.Quantity != 0 || wand.Attuned || wand.BodyPlacement != "" || wand.Location != "carried" {
		t.Fatalf("emptied wand: %+v", wand)
	}
}

func TestContainersPinsAndCoinWeightAreCommands(t *testing.T) {
	c, data, _, meta := fixture(t)
	packed(t, c, meta)
	play := func() model.Play { return data.state.Inputs.Play }

	command(t, c, meta, "chest", map[string]any{"operation": "put-container", "container": map[string]any{"id": "chest", "name": "Chest"}})
	command(t, c, meta, "pack-renamed", map[string]any{"operation": "put-container", "container": map[string]any{"id": "pack", "name": "Old pack", "itemId": "backpack"}})
	if got := play().Containers; !slices.Equal(got, []model.Container{{ID: "pack", Name: "Old pack", ItemID: "backpack"}, {ID: "chest", Name: "Chest"}}) {
		t.Fatalf("containers: %+v", got)
	}
	// What was in a removed container is left loose.
	command(t, c, meta, "pack-gone", map[string]any{"operation": "remove-container", "key": "pack"})
	if got := play(); !slices.Equal(got.Containers, []model.Container{{ID: "chest", Name: "Chest"}}) || got.Inventory[1].ContainerID != "" {
		t.Fatalf("after removing the pack: %+v %+v", got.Containers, got.Inventory[1])
	}
	command(t, c, meta, "chest-gone", map[string]any{"operation": "remove-container", "key": "chest"})
	if play().Containers != nil {
		t.Fatalf("no containers are saved as none: %+v", play().Containers)
	}

	command(t, c, meta, "pins", map[string]any{"operation": "set-quick-use", "itemIds": []string{"wand", "potion", "wand"}})
	if got := play().QuickUse; !slices.Equal(got, []string{"wand", "potion"}) {
		t.Fatalf("pins: %v", got)
	}
	command(t, c, meta, "no-pins", map[string]any{"operation": "set-quick-use", "itemIds": []string{}})
	if play().QuickUse != nil {
		t.Fatalf("no pins are saved as none: %v", play().QuickUse)
	}

	command(t, c, meta, "weightless", map[string]any{"operation": "set-coin-weight", "enabled": false})
	if weight := play().CoinWeight; weight == nil || *weight {
		t.Fatal("coins still count toward carried weight")
	}
	command(t, c, meta, "weighed", map[string]any{"operation": "set-coin-weight", "enabled": true})
	if play().CoinWeight != nil {
		t.Fatal("counted coins are saved as no value")
	}
}

func TestInventoryCommandsCarryExactlyTheirFields(t *testing.T) {
	item := `{"id":"rope","name":"Rope","quantity":1,"location":"carried","attuned":false,"acquisition":"","notes":""}`
	for _, body := range []string{
		`{"operation":"add-item"}`,
		`{"operation":"add-item","item":{"name":"Rope","quantity":1,"location":"carried","attuned":false,"acquisition":"","notes":""}}`,
		`{"operation":"add-item","item":{"id":"rope","colour":"red"}}`,
		`{"operation":"add-item","item":"rope"}`,
		`{"operation":"edit-item","item":` + item + `,"itemId":"rope"}`,
		`{"operation":"remove-item","itemId":""}`,
		`{"operation":"put-container","container":{"name":"Chest"}}`,
		`{"operation":"put-container","container":{"id":"chest","name":"Chest","weight":3}}`,
		`{"operation":"remove-container","itemId":"chest"}`,
		`{"operation":"set-quick-use","itemIds":["rope",""]}`,
		`{"operation":"set-quick-use","itemIds":null}`,
		`{"operation":"set-quick-use","itemIds":"rope"}`,
		`{"operation":"set-coin-weight","enabled":1}`,
	} {
		var decoded PlayCommand
		if err := json.Unmarshal([]byte(body), &decoded); err == nil {
			t.Fatalf("accepted %s as %+v", body, decoded)
		}
	}
	for _, body := range []string{
		`{"operation":"add-item","item":` + item + `}`,
		`{"operation":"edit-item","item":` + item + `}`,
		`{"operation":"remove-item","itemId":"rope"}`,
		`{"operation":"put-container","container":{"id":"chest","name":"Chest"}}`,
		`{"operation":"remove-container","key":"chest"}`,
		`{"operation":"set-quick-use","itemIds":["rope","torch"]}`,
		`{"operation":"set-quick-use","itemIds":[]}`,
		`{"operation":"set-coin-weight","enabled":false}`,
	} {
		var decoded PlayCommand
		if err := json.Unmarshal([]byte(body), &decoded); err != nil {
			t.Fatalf("%s: %v", body, err)
		}
		if encoded := string(raw(decoded)); encoded != body || !decoded.own() {
			t.Fatalf("%s came back as %s", body, encoded)
		}
	}
}
