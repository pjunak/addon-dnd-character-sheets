package character

import (
	"bytes"

	model "github.com/pjunak/addon-dnd-engine/character"
)

// quietChange reports whether changed rules leave the saved character as the
// player made it. baseline is the saved inputs evaluated, unchanged, under
// the new rules. The change is quiet when the character can still be saved,
// the rules raise no issue the saved sheet did not have (a withdrawn
// selection, a new required choice) and every authored value comes back as it
// was (lowered maximum hit points would clamp the current ones). A quiet
// change needs no review: the worker treats the new rules as adopted and the
// next save stores them. The differences are the calculated sheet values the
// new rules changed, for a note to the player.
func quietChange(saved *State, baseline model.Result) ([]Difference, bool) {
	if !saveable(baseline) {
		return nil, false
	}
	known := map[string]bool{}
	for _, issue := range saved.Projection.Issues {
		known[issue.ID] = true
	}
	for _, issue := range baseline.Issues {
		if !known[issue.ID] {
			return nil, false
		}
	}
	// The evaluation's time is not something the player authored.
	before, after := cloneInputs(saved.Inputs), cloneInputs(baseline.Inputs)
	after.Play.AsOf = before.Play.AsOf
	if !bytes.Equal(raw(before), raw(after)) {
		return nil, false
	}
	adopted := projectionOf(baseline)
	changes := diff(&State{Projection: Projection{Sheet: saved.Projection.Sheet}}, &State{Projection: Projection{Sheet: adopted.Sheet}})
	if len(changes) == 0 {
		changes = nil
	}
	return changes, true
}
