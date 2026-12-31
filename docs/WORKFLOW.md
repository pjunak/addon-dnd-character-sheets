# Character building and play

The host owns profiles, portraits and campaign relationships. Character Sheets
adds a rules-calculated workspace. Compact uses a six-tab layout:
Sheet, Combat, Equipment, Spells, Builder and Tools in a left rail. Tools sits
at the bottom, with Builder just above it. Compact fits up to 1,360 px within the
host article; Classic retains its 1,120 px, five-tab arrangement. Compact places
attributes/skills on the right and inventory/currency in Equipment. The host
shows no visible character heading; the sheet shows the name instead. When
space is too narrow relative to text size, the vertical navigation stacks above
the sheet so enlarged text and recovery controls remain readable.

The Compact desktop frame fills the viewport below the host's header. Each tab
scrolls inside it and keeps its scroll position across saves and tab changes,
so the page height never changes with the tab. The visible panel stays mounted
during resize, preserving focus and native input state. Narrow screens use normal
document flow.

Both Combat layouts share saved condition controls, source-defined levels and
condition details. Speed includes supported restrictions; the separate D20
adjustment applies once to rolls and does not change printed bonuses or spell
save DCs. A long rest reduces conditions with source-defined recovery by one
level. Recalculation and short rests preserve tracked conditions. Their source
summaries, levels and adjustments remain readable in saved print/export without
rules. The [Sheets contract](RULES_EDGE_CASES.md#authored-conditions)
owns persistence and the remaining table-adjudication boundary.

<a id="character-model"></a>
<a id="f16-f19-and-f20-first-complete-play-slice"></a>
<a id="f18-rules-details-everywhere"></a>

## Building a character over a campaign

The Builder is the character's ordered progression. Character contains origin,
base abilities and origin choices. Compact puts Origin before ability scores.
Classic retains a separate Levels view. Each class
has its own tab for its levels and granted choices; the Add class tab offers
additional classes allowed by the rules. Earlier decisions can be changed later. DM given
has its own Builder tab. Progress starts expanded on the left; narrow screens
stack it above the form to preserve usable control widths.

All legal changes save automatically, including an unfinished build. Completion
is a separate rules gate for dependent play actions. Point-buy and granted
ability budgets show used and remaining points immediately; steppers enforce
bounds. Searchable dropdowns offer rule-eligible choices, exclude duplicate
selections and show nonblocking descriptions while browsing.

Changing an origin or level recalculates dependent results. Previously granted
choices withdrawn by that edit are removed; illegal new selections are rejected.
Reducing maximum HP clamps current HP; raising it does not heal. Other authored
play state is preserved. Sheet and Combat share an authored Inspiration checkbox,
with automatic saving even for legal unfinished builds. Rest and recalculation
preserve it; saved print/export includes its current availability. Quick use
pins owned inventory entries in a shared Sheet/Combat panel. Use one spends the
actual quantity through an atomic worker command, without applying item effects.
Stored/depleted entries and their pins survive; unpinning keeps inventory,
while deleting an entry also removes its pin. Print/export retains those values.
Named storage containers group carried/stored instances, including depleted
entries. The Backpack editor creates, renames and removes groups; inventory and
the existing item picker share destination options. Removing a group keeps its
items, and equipping explicitly clears membership. These groups add no physical
items or carrying-capacity rules. Their names and contents remain readable in
saved output and print without a rules provider. Compact's Equipment tab opens
Backpack as a floating dialog with search, compartment filtering and sorting.
The shared item picker preserves that context on return. New instances are the
default; explicitly selecting an existing carried stack changes only its
quantity. All five coin fields stay at the bottom of Equipment.

Body placement is an optional per-instance assignment in inventory, using live
Engine source options and the shared native field. It adds no mechanical slots
or bonuses. Stowing, zero quantity and final-unit consumption clear placement
atomically; ordinary stowing preserves attunement. Old characters gain no
default assignments, and saved display, print/export and replacement imports
retain the field without a provider. The mannequin exposes ten placements with
source-backed candidates; Other worn is a dynamic list. Compact's Equipment
tab joins both in one **Worn and held** list: wearing an item from a line, from
**Wear or hold something** or from its Backpack row equips it and gives it its
first source-backed place, and the figure changes that place.

Sheet and Combat share owned main/off-hand selectors and a two-handed grip
toggle. Eligibility and effects come from the Engine; Combat also shows saved
attack/damage details. Two-handing temporarily carries the exact off-hand item
and suppresses its active equipment effects while preserving attunement. It
stays visibly suspended. Releasing the grip restores only an unchanged and still
eligible instance; otherwise the hand stays free with an explanation. Reload,
provider-free reading, print and transfer preserve those identities. No turn or
action costs are tracked. The controls use shared host fields, button styling,
focus keys and saved-rule details in both layouts. Compact's Equipment tab
sends the same hand commands from its Main hand and Off hand lines and from
**Hold**; under a two-handed grip the Off hand line offers nothing.

Compact gives each tab a context bar led by the character's name; Builder
shows the name atop its progress card, Tools leads its toolbar with it and
Classic gives it a line of its own. Sheet and Combat share the HP block;
current HP is directly rewritable or takes `-N`, `+N` and `=N` instructions,
and temporary HP remains editable. Conditions, the D20 adjustment and rests
share the bar's status row. Combat shows ability modifiers and saves in its
small row, its weapons as a table, and casting numbers beneath them. Rests, the
body figure, Backpack and prepared spells open as non-modal floating windows
(their buttons carry ⤢). Sheet shows features, chosen options, feats and class
choices with short summaries, the text of each active magic item, and training,
senses, size, defenses and Advantage as one list. Granted spells cast at will, as rituals only, or by
spending their feature's uses where the Engine says so.

Inventory,
equipment, currency, HP, spells and resources remain editable in their ordinary
tabs, without an edit-mode toggle. Character notes belong to the host profile;
the sheet neither stores nor prints them.

<a id="transfer-and-printing"></a>
<a id="authoritative-mutation-path"></a>

## Saving and transfer

There are no character history, undo, restore, draft, or manual save controls.
The native worker provides `dnd5e.character` 4.4.0 to the add-on's own UI
(through the host's `services.own`) and writes only current schema-6.2.0 state. The host's `workerOnly` extension policy keeps browsers from
bypassing authenticated commands without retaining snapshots.

The engine remains stateless. `guidance.canSave` distinguishes a legal incomplete
build from an illegal value; `guidance.saveIssues` explains actual save blockers
without listing every unfinished choice. `ready` requires completion for play. Source
identity, saved projections and evidence remain explicit. DM grants require the
current DM's authority, and amendments/revocations replace/remove the current
grant instead of accumulating superseded entries.

Autosave coalesces input and serializes writes. An edit of what the character
does and carries in play (conditions, Inspiration, spent uses, coins, items,
containers, quick-use pins, hit points, prepared spells) is saved as play
commands, which the worker makes on the character as it is now, so a change
someone else saved meanwhile is kept and coins or uses both sides changed add
up. An edit of the build saves the build alone and never touches play. Build
edits of different things by two people merge; edits of the same thing stay
pending with a visible conflict, and play is still saved. The same holds for a
build the rules refuse: it stays on the page with its save blockers while hit
points or coins are saved. A value that is not one yet, such as half a coin
while it is typed, waits on the page with its reason. Save feedback and retry actions remain
inside the active inventory/picker dialog when one is open, so the modal never
hides recovery controls. Retry reuses the exact uncertain request
before submitting newer edits. If another save displaced the receipt of a play
edit, the sheet keeps that edit pending. Reload and check the saved character
before repeating the edit. Reload asks before discarding pending input.
Network failures never claim a successful save. Pending input stays in the open
page and the host navigation guard remains active until it is saved or explicitly
discarded. No device draft is written.

If a play action, DM grant or approved import loses its reply, further changes
pause and the same navigation guard stays active. Retry sends the exact action
again without duplicating its saved effect; imports keep their original approved
review. **Check saved character** asks before ending the retry, then reloads the
saved result without undoing any action. A failed check keeps recovery available.
When the rules refuse an action, nothing is saved and editing continues: the
action's button is outlined in red with an **Against the rules** note whose
reason shows on hover or keyboard focus, and the save status repeats the reason.
A save blocked by the rules marks the affected sheet sections the same way.
A play action is made on the character as it is now, whoever changed it since
the page read it. Only an action sent again after a lost reply names the
revision it was made on; when another editor has changed the character since,
the sheet reloads the saved character and the action can be repeated if it is
still needed.
A retry receipt can confirm the saved action without returning an evaluation.
In that case, **Saved** confirms persistence while a separate read restores
current play guidance; mechanical controls stay disabled until it arrives.

Empty inventory cannot remain equipped or attuned. Setting quantity to zero in
Sheets moves equipped items to carried and clears attunement in the same save.
The Engine owns eligibility, including active DM mechanics and grant expiry.
New attunement selections require equipped items. Existing carried/stored
allocations stay visible, count toward capacity, and survive ordinary moves.
**Stow & unattune** moves the same instance to Stored and releases its allocation
in one autosave; it preserves quantity, provenance, grants and notes.

Tools contains the only export option, plus reviewed import, printing, layout,
and rules status. A transfer contains the current character only. Import
requires exact replacement confirmation and reauthorization of imported DM
grants; their acquired choices, spells, spent counters and item links retain the
same values under fresh authenticated identities. File and paste use the same
limits, with correctable local errors kept inside the dialog. Print uses the
saved projection and includes origin, class/level and currency by default.

Without compatible rules, saved values, printing and export remain usable.
Changed rules that leave the character as the player made it are adopted by
themselves: the sheet stays usable, Tools lists the calculated values that
changed, and the next save stores the new rules. That holds when the character
can still be saved under the new rules, they raise nothing it did not already
have (a withdrawn selection, a new required choice) and every authored value
stays as it was. Any other change requires explicit adoption in Tools before
anything is saved.
Builder and other edits stay open meanwhile, so a character the new rules reject
can be repaired; a DM can also revoke or amend existing grants. Play actions and
new DM grants wait for the adoption. When an autosave discovers the change,
**Review changed rules** opens that action without discarding the pending input.
**Adopt rules and save pending changes** saves both deliberately, using the
opening revision; another editor's changes still produce a conflict. Adoption
removes saved selections the new rules no longer allow and lists them in the
status. A successful acknowledgment re-enables play, and a lost acknowledgment
retries the exact adoption rather than a fresh save.

<a id="implementation-sequence-and-ownership"></a>
<a id="verification-result"></a>

## Installation and validation

A package that changes the closed schema hash installs through the host's
guided update confirmation; choose **Heal and update** to keep existing
characters unchanged ([schema updates](RULES_EDGE_CASES.md#schema-updates)).

See the [sheet save contract](RULES_EDGE_CASES.md) and the Engine's
[service contract](https://github.com/pjunak/addon-dnd-engine/blob/main/contract/README.md).
This repository's tests cover the worker coordinator, saving, transfer and
inventory rules. The host's installed add-on smoke test installs the real
package with the Engine and Compendium, then builds a character from a blank
sheet, saves it automatically, plays, transfers and prints it.
