package character

import (
	"bytes"
	"encoding/json"
	"math"
	"slices"
	"sort"
	"unicode/utf8"

	model "github.com/pjunak/addon-dnd-engine/character"
)

// The worker's own play commands change what the player authors and the rules
// only check: conditions, Heroic Inspiration, spent uses, coins and item
// counts. The rules engine's play commands change what the rules decide.
// Counts are changed by an amount, never set, so a command made on an older
// view still means the same on the character as it is now.
const (
	PlaySetCondition       model.PlayOperation = "set-condition"
	PlaySetInspiration     model.PlayOperation = "set-inspiration"
	PlaySpendResource      model.PlayOperation = "spend-resource"
	PlayChangeCoins        model.PlayOperation = "change-coins"
	PlayChangeItemQuantity model.PlayOperation = "change-item-quantity"
)

// ownCommandFields lists each own command's fields, in the order they are
// checked. It is the only list of the worker's own play commands.
var ownCommandFields = map[model.PlayOperation][]string{
	// Level 0 removes the condition.
	PlaySetCondition:   {"key", "level"},
	PlaySetInspiration: {"enabled"},
	// Amount is how many more uses are spent; a negative amount gives uses back.
	PlaySpendResource:      {"key", "amount"},
	PlayChangeCoins:        {"coin", "amount"},
	PlayChangeItemQuantity: {"itemId", "amount"},
}

// PlayCommand is one change to a character in play: one of the rules engine's
// play commands, which it embeds, or one of the worker's own. Operation
// selects the fields it carries.
type PlayCommand struct {
	model.PlayCommand
	Level int    `json:"level,omitempty"`
	Coin  string `json:"coin,omitempty"`
}

func (PlayCommand) UnionVariants() (string, map[string][]string) {
	tag, variants := model.PlayCommand{}.UnionVariants()
	for operation, fields := range ownCommandFields {
		variants[string(operation)] = fields
	}
	return tag, variants
}

// own reports whether the worker applies the command itself.
func (command *PlayCommand) own() bool {
	if command == nil {
		return false
	}
	_, own := ownCommandFields[command.Operation]
	return own
}

// engine is the command for the rules engine; nil for one of the worker's own.
func (command *PlayCommand) engine() *model.PlayCommand {
	if command == nil || command.own() {
		return nil
	}
	return &command.PlayCommand
}

// UnmarshalJSON reads a command with exactly its operation's fields.
func (command *PlayCommand) UnmarshalJSON(body []byte) error {
	var probe struct {
		Operation model.PlayOperation `json:"operation"`
	}
	_ = json.Unmarshal(body, &probe)
	fields, own := ownCommandFields[probe.Operation]
	if !own {
		decoded, err := model.DecodePlayCommand(body)
		if err != nil {
			return err
		}
		*command = PlayCommand{PlayCommand: decoded}
		return nil
	}
	var members map[string]json.RawMessage
	if json.Unmarshal(body, &members) != nil || len(members) != len(fields)+1 {
		return model.Refuse("The play change has invalid fields.")
	}
	decoded := PlayCommand{PlayCommand: model.PlayCommand{Operation: probe.Operation}}
	text := map[string]*string{"key": &decoded.Key, "itemId": &decoded.ItemID, "coin": &decoded.Coin}
	whole := map[string]*int{"level": &decoded.Level, "amount": &decoded.Amount}
	for _, name := range fields {
		value, exists := members[name]
		if !exists {
			return model.Refuse("The play change is missing {0}.", name)
		}
		switch {
		case text[name] != nil:
			if json.Unmarshal(value, text[name]) != nil || *text[name] == "" || utf8.RuneCountInString(*text[name]) > 200 {
				return model.Refuse("{0} must be a valid string.", name)
			}
		case whole[name] != nil:
			var number float64
			// An amount of nothing changes nothing; a level of 0 removes.
			if json.Unmarshal(value, &number) != nil || number != math.Trunc(number) || math.Abs(number) > 1_000_000_000 || name == "amount" && number == 0 || name == "level" && number < 0 {
				return model.Refuse("{0} must be a whole number.", name)
			}
			*whole[name] = int(number)
		default:
			if json.Unmarshal(value, &decoded.Enabled) != nil || bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
				return model.Refuse("{0} must be a boolean.", name)
			}
		}
	}
	*command = decoded
	return nil
}

// MarshalJSON writes the operation and exactly its fields.
func (command PlayCommand) MarshalJSON() ([]byte, error) {
	fields, own := ownCommandFields[command.Operation]
	if !own {
		return command.PlayCommand.MarshalJSON()
	}
	values := map[string]any{"key": command.Key, "itemId": command.ItemID, "coin": command.Coin, "level": command.Level, "amount": command.Amount, "enabled": command.Enabled}
	var buffer bytes.Buffer
	buffer.WriteString(`{"operation":`)
	operation, _ := json.Marshal(command.Operation)
	buffer.Write(operation)
	for _, name := range fields {
		key, _ := json.Marshal(name)
		value, _ := json.Marshal(values[name])
		buffer.WriteByte(',')
		buffer.Write(key)
		buffer.WriteByte(':')
		buffer.Write(value)
	}
	buffer.WriteByte('}')
	return buffer.Bytes(), nil
}

// refusal is an own command the character as it is now does not allow. The
// answer says why and nothing is saved.
type refusal struct {
	template string
	args     []any
}

func (refused refusal) Error() string { return model.NewText(refused.template, refused.args...).Label }

// apply makes an own command's change to the authored inputs. The rules
// engine then checks the result as it checks any saved character: an unknown
// condition, a level above its maximum or more uses spent than there are
// refuse the command.
func (command PlayCommand) apply(input *model.Inputs) error {
	play := &input.Play
	switch command.Operation {
	case PlaySetCondition:
		at := slices.IndexFunc(play.Conditions, func(condition model.Condition) bool { return condition.ID == command.Key })
		switch {
		case command.Level == 0 && at >= 0:
			play.Conditions = slices.Delete(play.Conditions, at, at+1)
		case command.Level == 0:
			// Already gone, as the command wants it.
		case at >= 0:
			play.Conditions[at].Level = command.Level
		default:
			play.Conditions = append(play.Conditions, model.Condition{ID: command.Key, Level: command.Level})
		}
	case PlaySetInspiration:
		enabled := command.Enabled
		play.Inspiration = &enabled
	case PlaySpendResource:
		if play.ResourceUses == nil {
			play.ResourceUses = map[string]int{}
		}
		// Giving back more than is spent leaves none spent.
		play.ResourceUses[command.Key] = max(play.ResourceUses[command.Key]+command.Amount, 0)
	case PlayChangeCoins:
		if !slices.Contains(coinOrder, command.Coin) {
			return refusal{template: "Choose a supported coin."}
		}
		amount := play.Currency[command.Coin] + float64(command.Amount)
		if amount < 0 {
			return refusal{template: "The character does not have that many coins."}
		}
		if play.Currency == nil {
			play.Currency = map[string]float64{}
		}
		play.Currency[command.Coin] = amount
	case PlayChangeItemQuantity:
		at := slices.IndexFunc(play.Inventory, func(item model.Item) bool { return item.ID == command.ItemID })
		if at < 0 {
			return refusal{template: "This item is no longer in the inventory."}
		}
		if play.Inventory[at].Quantity+command.Amount < 0 {
			return refusal{template: "The character does not have that many of this item."}
		}
		play.Inventory[at].Quantity += command.Amount
	}
	return nil
}

// Operation names a play command in a view: one of the rules engine's or one
// of the worker's own.
type Operation string

func (Operation) EnumValues() []string {
	values := model.PlayOperation("").EnumValues()
	for operation := range ownCommandFields {
		values = append(values, string(operation))
	}
	sort.Strings(values)
	return values
}
