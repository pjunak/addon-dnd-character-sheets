# D&D Character Sheets

Compact follows the final character-sheet mockup: **Sheet**, **Combat**,
**Equipment**, **Spells**, **Builder** and **Tools** sit in a left rail, with
Builder immediately above Tools at the bottom. Its frame fits up to 1,360 px
inside the host article. Classic retains its existing five-tab arrangement.
Both layouts share one engine-calculated
character. Authorized editors can change inventory, equipment, currency, HP,
resources and spells directly in their tabs. Sheet and Combat share an
**Inspiration** checkbox that saves the authored allocation automatically,
including for legal unfinished builds. Saved print/export keeps the value;
rest and recalculation do not award or spend it. New attunements select equipped
items; existing carried/stored attunements remain visible and count toward
capacity. **Stow & unattune** moves an item to Stored and releases its allocation
in one automatic save. Ordinary moves preserve attunement.
**Quick use** pins existing inventory entries in a shared Sheet/Combat panel.
**Use one** spends from the real quantity without applying item effects.
Stored/depleted pins and item notes stay visible; the ★ beside a pin unpins it
and keeps the item, and deleting an item removes its pin in the same save.
**Storage containers** organize carried/stored inventory into named groups.
Create, rename or remove a group and choose destinations in inventory or the
item picker. Removing a container leaves its items intact; equipping an item
clears only its membership. A container can be linked to the item it is (a
Backpack, a Bag of Holding); the Engine then gives its capacity and whether its
contents count. Saved reading, print and export retain organization without a
provider.
**Weight**: Compact's Equipment bar and Classic's stat tiles show carried
weight against capacity (Strength × 15 in the 2024 rules, times the size's
multiplier, a size larger with a feature such as Powerful Build) with the
Engine's breakdown on hover, and each Backpack group shows its weight, a
container its load against capacity. Stored items and Bag of Holding contents
are listed but not counted; coin weight can be turned off beside the coins in
either layout. Rules items take their weight from the Compendium;
custom items, and items the rules give no weight, take one in an item's
details. Nothing is enforced.
**Body placement** organizes equipped instances using Engine-provided source
choices. It does not add bonuses or equipment limits. Ordinary stowing clears
placement while preserving the item and its attunement; saved reading, print
and export retain assigned placements without a provider.
**Hands and grip** shares owned-item selectors and a two-handed toggle between
Sheet and Combat. The Engine supplies eligibility, damage and equipment effects.
Two-handing temporarily carries the exact off-hand item without releasing its
attunement; releasing the grip restores it only when unchanged and still eligible.
Changed or missing items leave the hand free with an explanation. Combat shows
saved attack/damage details; Sheet omits those numbers. Saved reading, print and
transfer retain the selected and suspended identities without a provider.
Character notes belong to the core
profile; the sheet stores none and prints none.

Common fields, searchable choices, actions, tabs and modal focus use the host's
required `ui.controls.v1` [shared UI contract](../ttrpg-codex/docs/reference/UI_FOUNDATIONS.md).
The host supplies interaction and theme tokens; this package retains build/play
semantics and automatic saving.

Each Compact tab opens with a context bar holding only what that tab needs,
led by the character's name in at most two lines that shrink as it grows.
Sheet and Combat share HP, temporary HP, AC, Speed, Proficiency and Inspiration;
Combat adds Initiative. The HP field takes a value or `-7` (damage), `+5`
(healing) or `=30` (set) followed by Enter; damage and healing go through the
rules. A status row lists concentration, conditions with their levels and
remove buttons, the separate D20 adjustment and Short/Long rest. Equipment shows AC, Speed,
attunement and carried weight; Spells names each caster's class and ability with when it may change
its prepared spells, then casting numbers, spell-slot pips and the prepared
count beside **Change**. Compact puts abilities and skills on the right,
starting at the top; untrained skills are dimmed. **Limited uses** shows remaining uses as pips (round
for spell slots and hit dice, diamonds for feature uses, a bar with steps for
large pools) and each resource's short/long rest recharge, after the class
table values and feature save DCs (a Monk's Focus, maneuvers). A magic item's
uses name the item and stay hidden while it is not active; rests still restore
them. Sheet lists features, chosen invocations and other options, feats and
class choices (Divine Order, Wild Shape forms) in a grid with short summaries,
then **Item properties**: the text of each active magic item, formatted, with
its rules links (such as a homebrew item's link to Temporary Hit Points)
opening the rule. Armor, weapon,
tool and language training, senses, size, defenses and what the character has
Advantage on, with the feature or item behind each, share one list. Fly, swim and climb speeds sit under Speed, and an
**A** marks saves, skills and Initiative with Advantage. Combat lists weapons
and feature attacks in a table (to hit, damage, reach or range, mastery, a
lowered critical range) with casting numbers beneath; a magic weapon or
armor's row notes its base and bonus ("Longsword, +1"). Spells sort by
level under headings with the remaining slots; each row shows casting time as an A, BA or R
tag, range, concentration and ritual from the source record. Chips above the
list narrow it to Action, Bonus action or Concentration spells, and the chosen
filters survive saves while the character stays open.

Panels follow the approved mockup: small-capital headings, editable values as
gold-underlined fields, and computed values as gold-tinted text that highlights
on hover and explains itself in a rule popover. Short side notes are ⓘ hints.
Range, preparation timing, prepared counts and coin worth come from the Engine;
an older Engine leaves them out.

Bigger editors open as floating windows: Backpack, the body figure, rests and
prepared spells. Windows are not modal; the sheet stays usable behind them, the
header moves them, the corner resizes them and Escape closes them. Their
position is a view preference for the open character, not saved data. A rest
window lists what each resource's recharge declares, offers hit-die spending on
a short rest and applies the rest only when finished; a refused rest stays open
beside its rule note.

**Equipment** shows each worn or held item once under **Worn and held**: Main
hand, Off hand and Armor always have a line, other places only while filled. A
line's name opens the backpack items that fit it, **Wear or hold something**
lists everything in the backpack that can go on, and Backpack rows carry
**Wear** or **Hold**. Where an item goes follows the Engine's hand, slot and
body-place facts, and a blocked item shows the Engine's reason. Hand lines use
the hand commands, so a two-handed weapon sets the off-hand item aside and
returns it. Attunement is a gem on the item wherever it is listed, and **Stow**
puts an item back. Below are all five currency denominations with their worth
in gold, and the Backpack summary at full height beside them. The
source-filtered body figure opens in its window from **Open figure**. **Backpack** opens a
window with every entry in a list beside an editor for the selected one. Search
covers names and notes; chips filter to equipped, loose or one container; the
list sorts by container, name, quantity or weight, with ★ pins and − + steppers
in each row. Selecting a container chip lets you rename it, link it to its item
or remove it, and **+ Container** adds one. The editor holds the item's name,
quantity, weight, acquisition, notes, location, attunement, body place and
container, and for a magic weapon or armor its base and bonus picks, with Quick use, Stow & unattune and Delete; Classic's inline rows
use the same controls. Add Item opens the catalog picker and returns to the
window with the new entry selected; it defaults to a new instance and offers
explicit addition to a carried stack. Existing item names, notes, grants and equipped copies survive.
The shared Add Item picker groups armor by its declared armor type, magic items
by their source item type and weapons by their source category. Unclassified
gear stays under Other; browse grouping never grants equipment eligibility.
Save feedback and retry actions move into the active dialog. Advanced mechanical
armor/shield/worn controls remain available separately from body placement.
Closing a dialog restores its return control when needed; delayed cleanup keeps
focus on another control if the user has already moved there.

On desktop the frame fills the viewport below the host's header: the rail stays
in view and each tab scrolls inside the frame, keeping its own scroll position,
so switching tabs never changes the page height. "Saving…" and "Saved" float
above the sheet's top-right corner and take no room; notices and errors take a
line above the tab. Only the selected editable view is mounted. Small screens
use normal document flow.
Compact navigation wraps whole labels into rows as space or text size changes.
It uses the host's tab controls: Up/Down for the desktop rail, Left/Right for
the narrow-screen rows, with the same selected tab and keyboard focus.

**Conditions** use the Compact status row or the Classic Combat panel. Select a
condition, adjust its source-defined level or remove it; changes save
automatically. Speed includes supported condition restrictions. A separate D20
roll adjustment is shown explicitly and is not folded into the displayed
bonuses or spell save DCs. Condition summaries survive provider loss, print and
export. A long rest reduces nonterminal Exhaustion by one level with the
updated 2024 rules. Review any exceptions at the table. Situational effects,
dropped items and death remain table decisions. Conditions that active items
give, such as Fate-Touched, show their level (the number of items) and the
items behind them; they last while the items are active and have no remove or
level control.

**Concentration** starts when you cast a spell that needs it and replaces the
previous one; the chip ◈ names the spell, and the spell list marks it
**active**. Taking damage shows the Engine's save DC on the chip: ✓ keeps
concentrating after a successful save and × ends it. A condition that ends
Concentration (Incapacitated and those that include it) dims the chip until you
end it. Rests keep it.

**ADV** and **DIS** tags mark rolls the Engine gives Advantage or Disadvantage
on, after it cancels opposite effects; hovering a tag names its sources. Marks
from features and armor (heavy armor on Stealth) always show. Marks that only a
condition causes stay hidden on the ability cards until you hover or focus that
condition, and always show on Combat's attacks, saves and Initiative.

A value that something temporary changes right now (a condition, a feature
switched on, a DM grant that expires) takes a colour: green-toned for a bonus,
red-toned for a penalty or Disadvantage, violet for both or neither, with a
soft glow and a small marker (up, down, diamond) so it never rests on colour
alone. Its explanation lists what changes it, such as "Exhaustion 2: -4 on the
roll, not in the number". The Engine decides which values and why; worn armor
and other permanent effects keep only their tags. The colours are the host
theme's own success, danger and mystery colours. Print shows plain values.

Valid changes save automatically. Build completion is separate from validity:
an unfinished character is saved as it is built, while rules-dependent play
requires outstanding choices to be completed. There are no device drafts,
manual save buttons, revision history, undo or restore commands.

Compact Builder separates **Character**, one tab per selected class, spell
choices and **DM given**. Add/remove levels in the owning class; their global
order and acquisition IDs remain unchanged. Compact repair links select the
owning class instead of a standalone Levels tab. Classic retains Levels.
Progress starts expanded in a left sidebar; narrow layouts stack
it above the form.
Use **+** to add an eligible class and the class tab to add or remove levels.
Point buy and granted ability increases show live used/remaining budgets with
bounded steppers. Searchable dropdowns display descriptions while browsing and
accept only offered options. The engine supplies class and feat eligibility;
duplicate granted selections are excluded. Spell selectors in Builder,
**Change prepared spells** (Compact) and **Manage spells** (Classic) share the same controls. Selecting or preparing spells preserves
keyboard focus, expanded groups and search/level filters through automatic saves
and tab changes. These view preferences belong to the open character, not its
saved rules state.

Combat and print share readable proficiency groups, including separate Expertise,
trained saving throws, equipment training and languages. Saved source details
remain usable without a rules provider; missing data stays distinct from an
empty group. Saving-throw shields show and name their saved training state.

**Tools** owns export, reviewed replacement import, printing, layout and rules
status. Transfers use `dnd-character.v5` / schema 6.2.0 and contain the current
character only; older `dnd-character.v4` / 6.1.0, `dnd-character.v3` / 6.0.0 and
`dnd-character.v2` / 5.0.0 exports still import. Changed
installed rules that leave the character as the player made it are adopted by
themselves, and Tools lists the calculated values they changed
([when](docs/RULES_EDGE_CASES.md#rules-and-transfer)). Any other change
requires explicit adoption. If an autosave discovers such changed
rules, **Review changed rules** opens Tools; explicit adoption can save the
pending edits together with the new rules, and removes (and lists) saved
selections those rules no longer allow. Builder edits and a DM's grant
revocations and amendments stay available until then, so the character can be
repaired first. Conflicts and uncertain requests retain their recovery guards.
Without compatible rules, saved values, export and printing remain usable.

The sheet is limited to 1,120 px. The host shows no visible character heading;
the sheet shows the name in each tab's top row. Compact uses tighter ability
cards, with the spell save DC and attack (`DC 13 · +5`, spelled out on hover)
beside the casting ability's name, and places currency directly below
inventory. When enlarged text leaves too little
room beside navigation, the rail stacks above the sheet and keeps its vertical
keyboard behavior. Ability cards stack their score and skill list when the
available width would squeeze enlarged skill names into narrow columns.

The host owns the core profile, portrait and relationships. The native worker
provides `dnd5e.character` 4.3.0, which the add-on's own UI reaches through the
host's `services.own`; no other add-on consumes it. Other clients, such as the
Android companion, reach it through the host, ask for the
[play view](docs/RULES_EDGE_CASES.md#play-view) instead of the saved state and
change the character with [play commands](docs/RULES_EDGE_CASES.md#play-commands). The worker is the only
writer of the `dnd-sheets` schema-5 extension. Its `workerOnly` declaration preserves authorization without
retaining character snapshots. A package that adds optional fields changes the
stored schema hash and goes through the host's
[guided saved-data review](docs/RULES_EDGE_CASES.md#schema-updates); existing
characters keep their exact inputs and saved projection. An incompatible format
change keeps sheets too: the worker upgrades older saved formats when it loads
them ([how](docs/RULES_EDGE_CASES.md#changing-the-stored-format)).

Autosave serializes requests and rebases disjoint concurrent edits. Rejected
edits stay on the page with a reason; Retry confirms an uncertain save before
sending newer changes. Reload asks before discarding pending edits. The host's
pending-edit guard protects navigation, but input is not stored in browser
storage and closing the page can lose unsaved changes.
DM grants remain authenticated; amending or removing a grant changes its current
entry. Ordered levels and mechanics-required spell acquisitions are character
facts rather than a log of edits.

The interface texts live in `message-catalog.v1` files (`locales/en.json`,
`locales/cs.json`) that the host serves and translates through `ui.i18n`; Czech
covers every control and the manifest's names. The rules engine's messages,
guidance, explanation labels and formulas carry keys into the Engine's own
catalog, which the sheet shows with `i18n.message`. Source prose, record names,
authored values and unknown provider diagnostics keep their original wording. See [save semantics](docs/RULES_EDGE_CASES.md), the
engine's [public contract](../addon-dnd-engine/contract/README.md), and the
[character workflow](docs/WORKFLOW.md).

## Code ownership

- `internal/character`: authentication, evaluation, current writes and import review.
- `src/character-client.ts`: service calls, current transfers and conflict merging.
- `src/character-session.ts`: the save session: automatic saves, commands, retries,
  the pending handoff and cancelling a view's loads.
- `src/character-element.ts`: workspace lifetime, rendering, dialogs and focus.
- `src/character-build.ts` and `character-builder-nav.ts`: Builder controls and tabs.
- `src/character-sheet.ts`: direct play controls and calculated display.
- Go types generate schemas; the owning build generates web assets.
- `src/character-locale.ts` and `character-feedback.ts`: the translator and the
  rules engine's wording; `npm run check:source` checks the catalogs.

## Development

Use Node.js 26 (`.nvmrc`) and the Go version in [go.mod](go.mod). The repository
builds from a plain clone: the host's worker SDK and the Engine's public
`character` model are ordinary Go module requirements (a build dependency only;
no engine is needed at runtime). To develop against unreleased host or Engine
changes, run `go work init . ../ttrpg-codex ../addon-dnd-engine` (the `go.work`
file is ignored).

```text
npm ci
npm run check:fast
npm run check
npm run package
```

`check:fast` rejects authored JavaScript, type-checks browser source, tools and
tests, runs typed Oxlint and Prettier checks, and performs the fast Go checks.
Use `npm run typecheck`, `npm run lint`, `npm run lint:fix`, `npm run format` or
`npm run format:check` for a focused iteration. Generated schemas, models
and package output stay under their owning generators and are excluded
from source formatting and linting.
Browser source and Node tools/tests have separate typed-lint passes. CI and
weekly maintenance also run `npm run check:dependencies` against the npm lockfile;
high or critical advisories fail this network check without applying fixes.
Use `npm run check:workflows` and `npm run check:vulnerabilities` to run the
matching workflow and reachable Go vulnerability checks locally.

Inspect the resulting ZIP with the host's inspector:
`go tool -modfile=go.tools.mod codex-addon-inspect dist/dnd-sheets-6.6.0.zip`.
The package command rebuilds web assets and native workers from source, including
when neither output directory exists. `web/`, `worker/` and `dist/` are ignored
build artifacts; public schemas and generated TypeScript models remain versioned.
CI checks that builds preserve tracked source. Tests type-check against `src/`
and import freshly built `web/` at runtime through `npm run check`; `npm test` is
a focused rerun after building. The source guard rejects tracked or untracked,
non-ignored JavaScript source while allowing ignored compiled output. Source checkout
edits become visible only after rebuilding and reviewed activation. The host's
installed add-on smoke test installs this package with the Engine and Compendium
and builds, saves, transfers and prints a character.


## Install and update from tested commits

Successful main builds publish the inspected ZIP to a permanent
[commit release](https://github.com/pjunak/addon-dnd-character-sheets/releases). Each release identifies
the source commit even when the package version is unchanged. CI uses GitHub's
automatic repository token; it does not deploy to anyone's server.

In your website, open **Settings → Add-ons → Add add-on → GitHub**, enter
`pjunak/addon-dnd-character-sheets` and use **Latest published package**. For an installed ZIP, use
**Update source** to link the same repository. **Check for updates** offers the
latest tested package; **Download and review** leads to explicit permission and
compatibility review before **Approve and activate**. Publishing never forces
an update on an installation.

Public release downloads do not require a GitHub token.

Existing Actions-build sources remain supported, but their artifacts expire.
Switch an existing source to **Latest published package** to use durable releases.
