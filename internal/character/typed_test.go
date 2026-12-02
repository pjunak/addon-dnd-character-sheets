package character

import (
	model "github.com/pjunak/addon-dnd-engine/character"
)

// playCommand decodes a play command fixture written as a map.
// rulesCommand is one of the rules engine's play commands on its own.
func rulesCommand(fields map[string]any) *model.PlayCommand {
	return playCommand(fields).engine()
}

func playCommand(fields map[string]any) *PlayCommand {
	var command PlayCommand
	if err := command.UnmarshalJSON(raw(fields)); err != nil {
		panic(err)
	}
	return &command
}
