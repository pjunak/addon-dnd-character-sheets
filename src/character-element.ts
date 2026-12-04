import { changeGrant, grantForm } from "./character-grant.js";
import { comparisonView } from "./character-comparison.js";
import { translator } from "./character-locale.js";
import { feedbackMessage } from "./character-feedback.js";
import type { Wording } from "./character-locale.js";
import { playActions } from "./character-play.js";
import { quickUse } from "./character-quick-use.js";
import { conditions } from "./character-conditions.js";
import { handControls } from "./character-hands.js";
import {
  compactEquipment,
  compactNavigation,
  compactSheet,
  compactSpellBar,
  concentrationChip,
  figureWindow,
  restWindow,
  type CompactActions,
} from "./character-compact.js";
import { floatWindow, type WindowGeometry } from "./character-window.js";
import { backpackDialog, newBackpackState, type BackpackState } from "./character-backpack.js";
import { CompactFrame } from "./character-frame.js";
import {
  abilityRail,
  backpack,
  characterName,
  combatDetails,
  preferredLayout,
  vitals,
  type Layout,
  type SheetView,
} from "./character-sheet.js";
import {
  appendEquipment,
  attuneEquipment,
  equipmentReason,
  equipmentSlot,
  moveEquipment,
  type EquipmentSlot,
} from "./character-inventory.js";
import { equipmentPicker } from "./character-equipment.js";
import {
  builderDestination,
  builderShell,
  focusBuilderTarget,
  type BuilderNavigation,
} from "./character-builder-nav.js";
import type { AddonContext, ContributionContext } from "./sdk.js";
import type { Grant, Inputs, Response, Result, SpellOptions, State } from "./character-model.js";
import {
  spellPicker,
  spellSourceLabel,
  spellbookHeading,
  unassignedSpellState,
  savedSpellBook,
  type PlayFilterState,
  type SpellPickerState,
} from "./character-spells.js";
import {
  CharacterClient,
  exportCharacter,
  newId,
  object,
  parseCharacter,
  rows,
  strings,
  text,
  type CatalogRecord,
  type CharacterRequest,
  catalogRecord,
} from "./character-client.js";
import { CharacterSession, type SavedCharacter } from "./character-session.js";
import { buildView, type BuildView } from "./character-build.js";
import { printCharacter } from "./character-projection.js";
import {
  builderTarget,
  button,
  checkbox,
  download,
  el,
  field,
  human,
  label,
  panel,
  restoreControlFocus,
  rule,
  select,
  styled,
  tabStrip,
  textInput,
} from "./character-ui.js";
import { sheetAccess, type CharacterTab as Tab } from "./character-pending.js";
import { rulesTarget, showRuleNotes } from "./character-rule-notes.js";
import { withMarks } from "./character-marks.js";

const runtimes = new Map<
  string,
  { client: CharacterClient; enhance: AddonContext["ui"]["enhance"]; i18n: AddonContext["i18n"] }
>();
export function defineCharacterElement(
  generation: string,
  client: CharacterClient,
  enhance: AddonContext["ui"]["enhance"],
  i18n: AddonContext["i18n"],
): string {
  const runtime = { client, enhance, i18n };
  runtimes.set(generation, runtime);
  client.signal.addEventListener(
    "abort",
    () => {
      if (runtimes.get(generation) === runtime) runtimes.delete(generation);
    },
    { once: true },
  );
  const tag = `dnd-character-${generation}`;
  if (customElements.get(tag)) return tag;
  class CharacterElement extends HTMLElement {
    // A cached custom-element definition outlives an SDK activation. Each new
    // instance takes the current runtime; old instances keep their expired one.
    readonly #runtime = runtimes.get(generation)!;
    readonly #session = new CharacterSession({
      call: (method, request, signal) => this.#runtime.client.call(method, request, signal),
      signal: this.#runtime.client.signal,
      view: {
        canEdit: () => this.#context?.host.canEdit === true,
        typing: () => {
          const focused = document.activeElement;
          return (
            focused instanceof HTMLTextAreaElement ||
            (focused instanceof HTMLInputElement &&
              focused.type === "text" &&
              focused.getAttribute("role") !== "combobox")
          );
        },
        render: () => this.#render(),
        status: () => this.#status(),
        publish: () => this.#publish(),
        busy: () => this.#busyStarted(),
        focusStatus: () => this.querySelector<HTMLElement>("[data-character-status]")?.focus(),
      },
    });
    #controls: ReturnType<AddonContext["ui"]["enhance"]> | undefined;
    #context: ContributionContext | undefined;
    #tab: Tab = "sheet";
    #catalogs = new Map<string, CatalogRecord[]>();
    #dialog: HTMLDialogElement | undefined;
    #layout: Layout = "compact";
    #builderNav: BuilderNavigation = { tab: "character", target: "", open: true };
    #spellPickers = new Map<string, SpellPickerState>();
    #playFilter: PlayFilterState = { query: "", level: "", kind: "" };
    #spellManagementOpen = false;
    #pack: BackpackState = newBackpackState();
    #packReturnFocus = "storage/open";
    #dialogContent: (() => Node[]) | undefined;
    #dialogBack: (() => void) | undefined;
    #details = new Map<string, boolean>();
    #windows = new Map<string, WindowGeometry>();
    #figurePlace: string | undefined;
    readonly #frame = new CompactFrame();
    #t = (key: string, values?: readonly unknown[]): string =>
      translator(this.#context?.host.locale ?? "en")(key, values);
    #feedback = (message: Wording): string =>
      feedbackMessage(message, this.#context?.host.locale ?? "en");
    #unsubscribe: (() => void) | undefined;
    #stopTexts: (() => void) | undefined;
    #refreshTimer: ReturnType<typeof setTimeout> | undefined;
    set codexContribution(value: ContributionContext) {
      const previous = this.#context;
      this.#context = value;
      if (previous?.host.key !== value.host.key) {
        this.#spellPickers.clear();
        this.#playFilter = { query: "", level: "", kind: "" };
        this.#spellManagementOpen = false;
        this.#pack = newBackpackState();
        this.#packReturnFocus = "storage/open";
        this.#details.clear();
        this.#windows.clear();
        this.#figurePlace = undefined;
        this.#frame.reset();
      }
      if (this.isConnected && previous?.host.key !== value.host.key) {
        this.#session.reset();
        this.#catalogs.clear();
        this.#dialog?.close();
        void this.#load();
      } else this.#render();
    }
    connectedCallback(): void {
      this.#controls = this.#runtime.enhance(this);
      this.#session.connect(this.#context?.edits.handoff?.take());
      this.classList.add("addon-dnd-character", "addon-dnd-sheets");
      // Catalogs for a new language arrive after the switch.
      this.#stopTexts = this.#runtime.i18n.onChange(() => this.#render(), {
        signal: this.#runtime.client.signal,
      });
      this.#unsubscribe = this.#runtime.client.subscribe(() => {
        clearTimeout(this.#refreshTimer);
        this.#refreshTimer = setTimeout(() => {
          void this.#session.refresh();
        }, 250);
      });
      void this.#load();
    }
    disconnectedCallback(): void {
      this.#frame.disconnect();
      this.#controls?.dispose();
      this.#controls = undefined;
      this.#session.disconnect();
      this.#unsubscribe?.();
      this.#stopTexts?.();
      this.#stopTexts = undefined;
      clearTimeout(this.#refreshTimer);
      this.#dialog?.close();
      this.#context?.edits.set({ dirty: false, saving: false });
    }
    get #key(): string {
      return this.#context?.host.key ?? "";
    }
    get #saved(): SavedCharacter | undefined {
      return this.#session.state.saved;
    }
    get #input(): Inputs {
      return this.#session.state.input;
    }
    get #evaluation(): Result | undefined {
      return this.#session.state.evaluation;
    }
    get #editable(): boolean {
      const { busy, command } = this.#session.state;
      return this.#context?.host.canEdit === true && !busy && !command;
    }
    get #name(): string {
      return text(object(this.#context?.host.value)["name"], "Character");
    }
    /** A session request started: disable the controls until it ends. */
    #busyStarted(): () => void {
      const focused =
        document.activeElement instanceof HTMLElement && this.contains(document.activeElement)
          ? document.activeElement
          : undefined;
      const focusKey = focused?.dataset["focusKey"];
      this.setAttribute("aria-busy", "true");
      this.#publish();
      this.#status();
      this.#syncBusyButtons();
      if (!this.#saved) this.#render();
      return () => {
        // Native disabling can blur the initiating control. Restore its stable
        // target only when focus was lost, never after the user moved elsewhere.
        const lostFocus = document.activeElement === document.body;
        this.removeAttribute("aria-busy");
        this.#publish();
        this.#syncBusyButtons();
        this.#render();
        if (lostFocus && focusKey && !this.#session.state.command)
          restoreControlFocus(
            this.querySelector<HTMLElement>('[data-focus-key="' + CSS.escape(focusKey) + '"]') ??
              undefined,
          );
      };
    }
    #syncBusyButtons(): void {
      const { busy } = this.#session.state;
      for (const control of this.querySelectorAll<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement
      >("button,input,select,textarea")) {
        if (busy && !control.disabled) {
          control.dataset["characterBusy"] = "";
          control.disabled = true;
        } else if (!busy && control.hasAttribute("data-character-busy")) {
          delete control.dataset["characterBusy"];
          control.disabled = false;
        }
      }
    }
    async #load(): Promise<void> {
      if (!this.#key) return;
      const view = this.#session.begin(this.#key);
      let recovered = false;
      await this.#session.guard(async () => {
        const loaded = await this.#session.read();
        this.#layout = preferredLayout(localStorage, loaded.saved.actorId, this.#key);
        if (!loaded.saved.state) this.#tab = "builder";
        if (loaded.recovered) {
          recovered = true;
          this.#tab = loaded.recovered.tab;
          this.#builderNav = loaded.recovered.builder;
        }
        // Unavailable rules leave the saved projection authoritative; catalog failures must not replace that explanation.
        if (loaded.saved.status === "unavailable") {
          this.#catalogs.clear();
          return;
        }
        const kinds = [
          "class",
          "species",
          "background",
          "subclass",
          "feat",
          "armor",
          "weapon",
          "magic-item",
          "gear",
          "spell",
        ];
        this.#render();
        const results = await Promise.allSettled(
          kinds.map((kind) => this.#runtime.client.catalog(kind, view.signal)),
        );
        if (!view.current()) return;
        results.forEach((result, index) => {
          if (result.status === "fulfilled") this.#catalogs.set(kinds[index]!, result.value);
        });
        if (results.some((result) => result.status === "rejected") && !recovered)
          this.#session.inform(
            "Some source catalogs could not be loaded. The saved character remains available; reload to retry.",
          );
      });
      if (recovered && view.current())
        this.querySelector<HTMLElement>("[data-character-status]")?.focus();
    }
    #publish(): void {
      const edits = this.#context?.edits,
        { dirty, saving, pending } = this.#session.checkpoint(this.#tab, this.#builderNav);
      edits?.set({ dirty, saving });
      edits?.handoff?.checkpoint(pending);
    }
    #changed = (): void => this.#session.changed();
    #status(): void {
      const node = this.querySelector<HTMLElement>("[data-character-status]");
      if (!node) return;
      this.#saveFeedback(node);
      const shell = this.querySelector<HTMLElement>(":scope > .dnd-sheet-shell");
      if (shell && !node.closest(".character-dialog")) this.#placeStatus(node, shell);
    }
    // "Saving…" and "Saved" float above the sheet's top corner and take no room;
    // anything that needs reading or a decision takes the line above the tab.
    // A floating status leaves the workspace, which scrolls and clips.
    #placeStatus(node: HTMLElement, shell: HTMLElement): void {
      const workspace = shell.querySelector<HTMLElement>(".dnd-sheet-workspace")!;
      if (node.dataset["quiet"] === "true") {
        if (node.parentElement !== shell) shell.append(node);
      } else if (node.parentElement !== workspace) workspace.prepend(node);
    }
    #saveFeedback(node: HTMLElement): void {
      const { message, command, busy, blocked, dirty, attempt, saveIssues, ruleNotes, withdrawn } =
        this.#session.state;
      node.replaceChildren(el("span", this.#feedback(message)));
      node.dataset["saveState"] = command
        ? busy
          ? "loading"
          : "error"
        : blocked || ruleNotes.length
          ? "error"
          : dirty
            ? "loading"
            : "success";
      if (command && !busy) {
        node.append(
          el(
            "p",
            this.#t(
              "The action may already be saved. Further changes are paused until its outcome is resolved.",
            ),
          ),
        );
        if (command.request.grant)
          node.append(el("p", command.request.grant.name + " · " + command.request.grant.reason));
        if (command.retry)
          node.append(
            button(this.#t("Retry"), async () => {
              await this.#session.resend();
            }),
          );
        node.append(
          el(
            "p",
            this.#t(
              command.retry
                ? "Retry sends the same action safely. Checking the saved character ends this retry and does not undo any saved action."
                : "Check the saved character before deciding whether to repeat the action.",
            ),
          ),
          button(this.#t("Check saved character"), () => this.#reloadSaved()),
        );
      } else if (blocked && dirty) {
        node.append(
          el(
            "p",
            this.#t("Your changes are still on this page and have not been confirmed saved."),
          ),
        );
        if (saveIssues.length)
          node.append(el("ul", ...saveIssues.map((issue) => el("li", this.#feedback(issue)))));
        if (this.#saved?.rulesChanged && !attempt)
          node.append(button(this.#t("Review changed rules"), () => this.#reviewRules()));
        else node.append(button(this.#t("Retry"), () => this.#session.retry()));
        node.append(button(this.#t("Reload saved character"), () => this.#reloadSaved()));
      } else if (this.#saved?.rulesChanged && this.#editable) {
        // Every play control waits for the new rules; say so on every tab,
        // not only in Tools where they are adopted.
        node.dataset["saveState"] = "info";
        node.replaceChildren(
          el("span", this.#t("The rules changed. Adopt them to save edits and use play actions.")),
        );
        if (this.#tab !== "tools")
          node.append(button(this.#t("Review changed rules"), () => this.#reviewRules()));
      } else if (withdrawn.length && !dirty) {
        node.append(
          el(
            "p",
            this.#t(
              "The current rules no longer allow these saved selections, so they were removed:",
            ),
          ),
          comparisonView(withdrawn, undefined, this.#context?.host.locale),
        );
      }
      const state = node.dataset["saveState"],
        quiet =
          node.childElementCount === 1 &&
          typeof message === "string" &&
          ["", "Saved", "Saving…"].includes(message) &&
          (state === "success" || state === "loading");
      node.dataset["quiet"] = String(quiet);
      // "Saving…" and "Saved" are plain corner text; anything else is a shared notice.
      if (quiet) delete node.dataset["uiState"];
      else node.dataset["uiState"] = state;
    }
    #reviewRules(): void {
      this.#dialog?.close();
      this.#tab = "tools";
      this.#render();
      this.querySelector<HTMLElement>('[data-focus-key="adopt-rules"]')?.focus();
    }
    async #reloadSaved(): Promise<void> {
      const { busy, saving, command, dirty } = this.#session.state;
      if (busy || saving) return;
      if (
        command &&
        !confirm(
          this.#t(
            "Check the saved character and end this retry? Any action already saved will remain. Review the result before repeating it.",
          ),
        )
      )
        return;
      if (
        dirty &&
        !confirm(this.#t("Discard the unsaved character changes and reload the saved character?"))
      )
        return;
      await this.#load();
    }
    #view(): BuildView {
      return {
        compact: this.#layout === "compact",
        locale: this.#context?.host.locale ?? "en",
        input: this.#input,
        evaluation: this.#evaluation,
        policy: this.#session.state.policy,
        catalogs: this.#catalogs,
        changed: this.#changed,
        navigate: (tab) => {
          this.#builderNav.tab = tab;
        },
        refresh: () => this.#render(),
        act: (change) => this.#perform({ ...this.#session.request("play"), change }),
      };
    }
    #render(): void {
      this.#frame.disconnect();
      this.lang = this.#context?.host.locale ?? "en";
      if (!this.isConnected || !this.#context) return;
      for (const details of this.querySelectorAll<HTMLDetailsElement>("details[data-details-key]"))
        this.#details.set(details.dataset["detailsKey"]!, details.open);
      const dialog = this.#dialog?.open ? this.#dialog : undefined;
      for (const picker of this.querySelectorAll<HTMLDetailsElement>("[data-spell-picker]")) {
        const state = this.#spellPickers.get(picker.dataset["spellPicker"]!);
        if (state) state.open = picker.open;
      }
      const management = this.querySelector<HTMLDetailsElement>("[data-spell-management]");
      if (management) this.#spellManagementOpen = management.open;
      const rail = this.querySelector<HTMLDetailsElement>(".dse-build-rail");
      if (rail) this.#builderNav.open = rail.open;
      const focused =
        document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      const focusKey = focused?.dataset["focusKey"],
        focusId = focused?.id;
      const selection =
        focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement
          ? { start: focused.selectionStart, end: focused.selectionEnd }
          : undefined;
      const root = styled("section", "dnd-sheet-shell dse-layout-" + this.#layout);
      this.dataset["layout"] = this.#layout;
      if (!this.#saved) {
        const { message, busy } = this.#session.state;
        const status = el("p", this.#feedback(message || "Loading character…"));
        status.setAttribute("role", "status");
        root.append(status);
        if (!busy) root.append(button(this.#t("Reload saved character"), () => this.#load()));
        for (const child of Array.from(this.children)) if (child !== dialog) child.remove();
        this.prepend(root);
        return;
      }
      if (this.#layout === "classic" && this.#tab === "equipment") this.#tab = "sheet";
      const options = [
        "sheet",
        "combat",
        ...(this.#layout === "compact" ? ["equipment"] : []),
        "spells",
        "builder",
        "tools",
      ].map((id) => ({
        id,
        label: this.#t(
          (
            {
              sheet: "Sheet",
              combat: "Combat",
              equipment: "Equipment",
              spells: "Spells",
              builder: "Builder",
              tools: "Tools",
            } as Record<string, string>
          )[id]!,
        ),
      }));
      const nav = tabStrip(
        this.#t("Character views"),
        options,
        this.#tab,
        (id) => {
          this.#tab = id as Tab;
          this.#render();
        },
        "dnd",
        "vertical",
      );
      nav.classList.add("dnd-sheet-tabs");
      if (this.#layout === "compact") compactNavigation(nav);
      const status = styled("div", "dnd-save-status");
      status.dataset["characterStatus"] = "";
      status.dataset["focusKey"] = "save-status";
      status.setAttribute("role", "status");
      status.tabIndex = -1;
      this.#saveFeedback(status);
      const content = this.#tabPanel(this.#tab);
      content.id = "dnd-panel-" + this.#tab;
      content.setAttribute("role", "tabpanel");
      content.setAttribute("aria-labelledby", "dnd-tab-" + this.#tab);
      root.append(nav, styled("div", "dnd-sheet-workspace", content));
      if (dialog) {
        dialog.querySelector("[data-character-status]")?.remove();
        dialog.insertBefore(status, dialog.querySelector("[data-dialog-body]"));
      } else this.#placeStatus(status, root);
      for (const child of Array.from(this.children)) if (child !== dialog) child.remove();
      this.prepend(root);
      this.#syncBusyButtons();
      this.#controls?.refresh();
      this.#publish();
      this.#refreshDialog();
      for (const details of this.querySelectorAll<HTMLDetailsElement>("details[data-details-key]"))
        if (this.#details.has(details.dataset["detailsKey"]!))
          details.open = this.#details.get(details.dataset["detailsKey"]!)!;
      // A field's controls are found again by its key and their place in it,
      // never by their (translated) names.
      for (const field of root.querySelectorAll<HTMLElement>(".character-field"))
        field
          .querySelectorAll<HTMLElement>("input,select,textarea,button")
          .forEach((control, index) => {
            control.dataset["focusKey"] ??= field.dataset["uiKey"] + "/" + index;
          });
      // Action buttons get a key from their section and label, so focus and a
      // rules refusal can find the same button after the next render.
      for (const control of root.querySelectorAll<HTMLButtonElement>(
        "button:not([data-focus-key])",
      )) {
        const section = control.closest("section, fieldset")?.querySelector("h2, h3, legend");
        control.dataset["focusKey"] =
          "action/" +
          (section?.textContent ?? "") +
          "/" +
          (control.getAttribute("aria-label") ?? control.textContent ?? "");
      }
      const restore = focusKey
        ? root.querySelector<HTMLElement>('[data-focus-key="' + CSS.escape(focusKey) + '"]')
        : focusId
          ? root.querySelector<HTMLElement>("#" + CSS.escape(focusId))
          : undefined;
      // A control inside closed details is shown again; a summary is visible
      // whether or not its own details are open.
      for (
        let parent = restore?.matches("summary")
          ? restore.parentElement?.parentElement
          : restore?.parentElement;
        parent && parent !== root;
        parent = parent.parentElement
      )
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      restoreControlFocus(restore);
      if (!restore && focused && !focused.isConnected && !dialog && this.#tab === "builder")
        root
          .querySelector<HTMLElement>('.dnd-builder-tabs [aria-selected="true"]')
          ?.focus({ preventScroll: true });
      if (
        selection?.start !== null &&
        selection?.start !== undefined &&
        selection.end !== null &&
        (restore instanceof HTMLTextAreaElement || restore instanceof HTMLInputElement)
      )
        restore.setSelectionRange(selection.start, selection.end);
      showRuleNotes(
        this,
        this.#session.state.ruleNotes,
        this.#t("Against the rules"),
        this.#feedback,
      );
      if (this.#layout === "compact") this.#frame.connect(root, this.#tab);
    }
    #tabPanel(tab: Tab): HTMLElement {
      const view = this.#sheetView(),
        content = styled("div", "dnd-sheet-panel"),
        actions: CompactActions = {
          backpack: (container) => this.#backpack(container),
          figure: () => this.#figure(),
          rest: (kind) => this.#rest(kind),
          prepare: () => this.#prepare(),
        };
      if (tab === "builder") content.append(this.#builder());
      else if (tab === "tools") content.append(this.#tools());
      else if (tab === "spells")
        content.append(
          this.#layout === "classic"
            ? vitals(view)
            : compactSpellBar(view, this.#saved?.state ? actions.prepare : undefined),
          this.#spells(),
        );
      else if (tab === "equipment") content.append(compactEquipment(view, actions));
      else if (this.#layout === "compact")
        content.append(compactSheet(view, tab === "combat", actions));
      else {
        const main = styled("div", "dse-cols-main", vitals(view));
        if (!this.#saved?.state)
          main.append(
            panel(
              this.#t("Create your character"),
              el("p", this.#t("Choose your origin, abilities and first class to start building.")),
              button(this.#t("Open Builder"), () => {
                this.#tab = "builder";
                this.#render();
              }),
            ),
          );
        main.append(
          handControls(view, tab === "combat"),
          quickUse(view),
          tab === "combat" ? this.#combat() : backpack(view),
        );
        content.append(styled("div", "dse-cols", abilityRail(view), main));
      }
      // Builder and Tools lead their own first row with the name; Classic tabs
      // have no top bar, so the name gets a line of its own.
      if (this.#layout === "classic" && tab !== "builder" && tab !== "tools")
        content.prepend(characterName(view));
      return content;
    }
    get #access(): { edit: boolean; command: boolean } {
      return sheetAccess(this.#editable, this.#saved);
    }
    #sheetView(): SheetView {
      const { edit: editing, command: commands } = this.#access;
      const canPlay = commands && this.#evaluation?.ready === true && !!this.#saved?.state;
      return {
        locale: this.#context?.host.locale ?? "en",
        layout: this.#layout,
        name: this.#name,
        input: this.#input,
        projection: withMarks(this.#saved?.state?.projection, this.#evaluation),
        catalogs: this.#catalogs,
        equipment:
          this.#saved?.status === "unavailable"
            ? {}
            : object(this.#evaluation?.guidance["equipment"]),
        editing,
        canPlay,
        canEditHands:
          commands &&
          !!this.#saved?.state &&
          object(this.#evaluation?.guidance["authoredPlay"])["hands"] === true,
        hands: commands ? object(this.#evaluation?.guidance["hands"]) : {},
        canEditInspiration:
          editing && object(this.#evaluation?.guidance["authoredPlay"])["inspiration"] === true,
        canEditConditions:
          editing && object(this.#evaluation?.guidance["authoredPlay"])["conditions"] === true,
        conditions: editing ? object(this.#evaluation?.guidance["conditions"]) : {},
        canEditQuickUse:
          editing && object(this.#evaluation?.guidance["authoredPlay"])["quickUse"] === true,
        quickUse: editing ? object(this.#evaluation?.guidance["quickUse"]) : {},
        canEditPlacement:
          editing && object(this.#evaluation?.guidance["authoredPlay"])["bodyPlacement"] === true,
        canEditStorage:
          editing && object(this.#evaluation?.guidance["authoredPlay"])["storage"] === true,
        storage: object(this.#evaluation?.guidance["storage"]),
        // A rejected HP value must remain correctable while other play actions are blocked.
        canEditHP:
          editing &&
          !!this.#saved?.state &&
          (canPlay ||
            (this.#session.state.dirty &&
              rows(this.#evaluation?.guidance["saveIssues"]).some(
                (issue) => issue["target"] === "hp",
              ))),
        change: this.#changed,
        refresh: () => this.#render(),
        addItem: () => this.#equipment(),
        fillSlot: (slot) => this.#slot(slot),
        act: (change) => this.#perform({ ...this.#session.request("play"), change }),
      };
    }
    #equipment(): void {
      this.#open(this.#t("Add equipment"), [
        equipmentPicker(
          this.#catalogs,
          this.#context?.host.locale ?? "en",
          (items, stacks) => {
            if (!appendEquipment(this.#input, items, stacks)) {
              this.#session.inform(
                this.#t(
                  "The selected stack changed. Close and reopen Add item to choose its current destination.",
                ),
              );
              return;
            }
            this.#changed();
            this.#dialog?.close();
            this.#render();
          },
          this.#sheetView().canEditStorage ? (this.#input.play.containers ?? []) : [],
          "",
          this.#input.play.inventory,
        ),
      ]);
    }
    #backpack(container?: string): void {
      if (!this.#dialog?.open)
        this.#packReturnFocus =
          (document.activeElement instanceof HTMLElement
            ? document.activeElement.dataset["focusKey"]
            : undefined) ?? "storage/open";
      if (container !== undefined) this.#pack.container = container;
      const add = (): void => this.#equipmentFromBackpack();
      this.#openDynamic(
        this.#t("Backpack"),
        () => [backpackDialog(this.#sheetView(), this.#pack, add)],
        this.#packReturnFocus,
        "backpack",
      );
    }
    #equipmentFromBackpack(): void {
      const back = (): void => {
        this.#backpack();
        this.#dialog?.querySelector<HTMLElement>('[data-focus-key="pack/add"]')?.focus();
      };
      this.#open(
        this.#t("Add equipment"),
        [
          equipmentPicker(
            this.#catalogs,
            this.#context?.host.locale ?? "en",
            (items, stacks) => {
              if (!appendEquipment(this.#input, items, stacks)) {
                this.#session.inform(
                  this.#t(
                    "The selected stack changed. Close and reopen Add item to choose its current destination.",
                  ),
                );
                return;
              }
              // The first added entry opens in the window's editor.
              if (items[0]) this.#pack.selected = items[0].id;
              this.#changed();
              back();
              this.#render();
            },
            this.#sheetView().canEditStorage ? (this.#input.play.containers ?? []) : [],
            this.#pack.container,
            this.#input.play.inventory,
          ),
        ],
        "control",
        "pack/add",
        "backpack",
      );
      this.#dialogBack = back;
    }
    #figure(): void {
      this.#openDynamic(
        this.#t("Worn and held"),
        () => [
          figureWindow(this.#sheetView(), this.#figurePlace, (next) => {
            this.#figurePlace = next;
            this.#refreshDialog();
          }),
        ],
        "placement/open",
        "figure",
      );
    }
    #rest(kind: "short" | "long"): void {
      const recovery = (): HTMLElement | undefined => {
        if (kind !== "short" || !this.#evaluation) return undefined;
        const view = this.#sheetView(),
          fields = el("fieldset");
        fields.disabled = !view.canPlay;
        fields.append(
          playActions(
            this.#input,
            this.#evaluation,
            this.#catalogs.get("spell") ?? [],
            (change) => view.act(change),
            view.locale,
            "recovery",
          ),
        );
        return fields;
      };
      this.#openDynamic(
        this.#t(kind === "short" ? "Short rest" : "Long rest"),
        () => [
          restWindow(this.#sheetView(), kind, recovery(), async () => {
            await this.#sheetView().act({ operation: "rest", rest: kind });
            // A refused or uncertain rest keeps its window, where the note points.
            const { command, ruleNotes } = this.#session.state;
            if (!command && !ruleNotes.length) this.#dialog?.close();
          }),
        ],
        "rest/" + kind,
        "rest",
      );
    }
    #prepare(): void {
      this.#openDynamic(
        this.#t("Change prepared spells"),
        () => {
          const fields = el("fieldset");
          fields.disabled = !this.#access.edit;
          fields.append(this.#spellChoices(this.#spellPickers));
          return [fields];
        },
        "spells/prepare",
        "prepare",
      );
    }
    #openDynamic(
      title: string,
      content: () => Node[],
      returnFocusKey: string,
      window?: string,
    ): void {
      this.#open(title, content(), "heading", returnFocusKey, window);
      this.#dialogContent = content;
    }
    #refreshDialog(): void {
      if (!this.#dialog?.open || !this.#dialogContent) return;
      const focused =
        document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      const key = focused?.dataset["focusKey"],
        selection =
          focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement
            ? [focused.selectionStart, focused.selectionEnd]
            : undefined;
      this.#dialog.querySelector("[data-dialog-body]")!.replaceChildren(...this.#dialogContent());
      this.#controls?.refresh();
      this.#syncBusyButtons();
      const target = key
        ? this.#dialog.querySelector<HTMLElement>('[data-focus-key="' + CSS.escape(key) + '"]')
        : undefined;
      restoreControlFocus(target);
      if (
        selection?.[0] != null &&
        selection[1] != null &&
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
      )
        target.setSelectionRange(selection[0], selection[1]);
    }
    #slot(slot: EquipmentSlot): void {
      const view = this.#sheetView(),
        attuning = slot === "attuned";
      const choices = this.#input.play.inventory.filter(
        (item) =>
          item.quantity > 0 &&
          (attuning
            ? item.location === "equipped" &&
              !item.attuned &&
              object(view.equipment[item.id])["attuneReason"] !== "not-required"
            : item.location !== "equipped" &&
              equipmentSlot(item, view.equipment, view.projection) === slot),
      );
      const picker = styled("div", "dnd-slot-picker");
      for (const item of choices) {
        const guidance = object(view.equipment[item.id]),
          allowed = guidance[attuning ? "canAttune" : "canEquip"] === true;
        const action = button(
          item.name,
          () => {
            const changed = attuning
              ? attuneEquipment(item, true, view.equipment)
              : moveEquipment(
                  this.#input.play.inventory,
                  item.id,
                  "equipped",
                  view.equipment,
                  view.projection,
                );
            if (changed) {
              this.#changed();
              this.#dialog?.close();
              this.#render();
            }
          },
          !allowed,
        );
        const row = styled("div", "dnd-equipment-choice", action),
          reason = equipmentReason(
            guidance[attuning ? "attuneReason" : "equipReason"],
            view.locale,
          );
        if (!allowed && reason) {
          const description = el("p", reason);
          description.id = "equipment-reason-" + encodeURIComponent(item.id);
          action.setAttribute("aria-describedby", description.id);
          row.append(description);
        }
        picker.append(row);
      }
      this.#open(
        attuning ? this.#t("Attune an item") : this.#t("Choose {0}", [this.#t(label(slot))]),
        [
          picker,
          ...(attuning
            ? [
                el(
                  "p",
                  this.#t(
                    "Equip an item before selecting it here. Moving an attuned item keeps its attunement until you explicitly end it.",
                  ),
                ),
              ]
            : []),
          ...(!choices.length
            ? [
                el(
                  "p",
                  this.#t(
                    this.#input.play.inventory.length
                      ? "No other items are available for this slot."
                      : "Add an item to your backpack first.",
                  ),
                ),
              ]
            : []),
          button(this.#t("Add item"), () => this.#equipment()),
        ],
        "heading",
      );
    }
    #builder(navigation = this.#builderNav, pickers = this.#spellPickers): HTMLElement {
      const body = el("fieldset");
      body.disabled = !this.#access.edit;
      const view = this.#view();
      navigation.tab = builderDestination(view, navigation.tab, navigation.target);
      if (
        ![
          "character",
          "levels",
          "spells",
          "add-class",
          "dm-given",
          ...this.#input.build.levels.map((level) => level.classId),
        ].includes(navigation.tab)
      )
        navigation.tab = "character";
      if (navigation.tab === "dm-given") body.append(this.#grants());
      else if (navigation.tab === "spells") body.append(this.#spellChoices(pickers));
      else body.append(buildView(view, navigation.tab));
      return builderShell(
        view,
        navigation,
        body,
        (tab, target = "") => {
          this.#builderNav.tab = builderDestination(view, tab, target);
          this.#builderNav.target = target;
          this.#render();
          if (target) focusBuilderTarget(this, target);
        },
        characterName({ name: this.#name }),
      );
    }
    #combat(): HTMLElement {
      const view = this.#sheetView(),
        root = styled("div", "dse-combat"),
        rest = styled("div", "dnd-rest-controls");
      for (const value of ["short", "long"] as const)
        rest.append(
          button(
            this.#t("{0} rest", [this.#t(label(value))]),
            () => view.act({ operation: "rest", rest: value }),
            !view.canPlay,
          ),
        );
      root.append(rest);
      const concentration = concentrationChip(view);
      if (concentration) root.append(concentration);
      root.append(conditions(view), combatDetails(view));
      if (this.#evaluation) {
        const recovery = el("fieldset");
        recovery.disabled = !view.canPlay;
        recovery.append(
          playActions(
            this.#input,
            this.#evaluation,
            this.#catalogs.get("spell") ?? [],
            (change) => view.act(change),
            view.locale,
            "recovery",
          ),
        );
        root.append(recovery);
      }
      return root;
    }
    #spells(pickers = this.#spellPickers): HTMLElement {
      const root = styled("div", "dnd-spell-browser"),
        view = this.#sheetView();
      const controls = el("fieldset");
      controls.disabled = !view.canPlay;
      if (this.#evaluation)
        controls.append(
          playActions(
            this.#input,
            this.#evaluation,
            this.#catalogs.get("spell") ?? [],
            (change) => view.act(change),
            view.locale,
            "spells",
            this.#playFilter,
          ),
        );
      else {
        controls.disabled = false;
        controls.append(savedSpellBook(this.#input, view.projection, view.locale));
      }
      // Compact changes prepared spells in a window opened from the spell bar.
      if (this.#layout === "compact") {
        root.append(controls);
        return root;
      }
      const choices = el("details", el("summary", this.#t("Manage spells"))),
        fields = el("fieldset");
      fields.disabled = !this.#access.edit;
      choices.dataset["spellManagement"] = "";
      choices.open = this.#spellManagementOpen;
      fields.append(this.#spellChoices(pickers));
      choices.append(fields);
      root.append(controls, choices);
      return root;
    }
    #tools(): HTMLElement {
      const tools = styled(
        "div",
        "character-toolbar",
        characterName({ name: this.#name }),
        field(
          "tools/layout",
          this.#t("Sheet layout"),
          select(
            this.#layout,
            [
              { id: "compact", label: this.#t("Compact") },
              { id: "classic", label: this.#t("Classic") },
            ],
            (value) => {
              if (!value) return;
              this.#layout = value as Layout;
              try {
                localStorage.setItem(
                  "dnd-character-layout:" + this.#saved?.actorId + ":" + this.#key,
                  value,
                );
              } catch {
                /* Session-only preference. */
              }
              this.#render();
            },
            this.#t,
            { required: true },
          ),
        ),
      );
      if (this.#saved?.state)
        tools.append(
          button(
            this.#t("Export character"),
            () => download(this.#key + ".character.json", exportCharacter(this.#saved!.state!)),
            false,
            "export-character",
          ),
          button(
            this.#t("Print / PDF"),
            () => this.#print(this.#saved!.state!),
            false,
            "print-character",
          ),
        );
      tools.append(
        button(
          this.#t("Import character"),
          () => this.#import(),
          !this.#editable,
          "import-character",
        ),
        button(
          this.#t("Reload character"),
          () => this.#reloadSaved(),
          this.#session.state.busy || this.#session.state.saving,
          "reload-character",
        ),
      );
      const provider = panel(
        this.#t("Rules"),
        el(
          "p",
          this.#t(
            this.#saved?.status === "unavailable"
              ? "Compatible rules are unavailable. Saved values and notes remain accessible."
              : this.#saved?.rulesChanged
                ? "The rules changed. Adopt them to save edits and use play actions."
                : "Rules are connected.",
          ),
        ),
      );
      // Rules that left the character as it was are adopted without a review;
      // say which calculated values they changed.
      if (this.#saved?.adopted.length)
        provider.append(
          el(
            "p",
            this.#t(
              "The rules were updated. Nothing you chose changed; these calculated values did:",
            ),
          ),
          comparisonView(this.#saved.adopted, undefined, this.#context?.host.locale),
        );
      if (this.#saved?.rulesChanged) {
        const { dirty, attempt } = this.#session.state;
        if (dirty)
          provider.append(el("p", this.#t("Adopting rules will also save your pending changes.")));
        const adopt = button(
          this.#t(dirty ? "Adopt rules and save pending changes" : "Adopt current rules"),
          () =>
            this.#perform({
              ...this.#session.request("adopt-rules"),
              inputs: structuredClone(this.#input),
              adoptRules: true,
            }),
          !this.#editable || !!attempt,
        );
        adopt.dataset["focusKey"] = "adopt-rules";
        provider.append(adopt);
      }
      return el("div", tools, provider);
    }
    #spellChoices(pickers = this.#spellPickers): HTMLElement {
      const root = rulesTarget(panel(this.#t("Spells")), "spells"),
        options = this.#evaluation?.spellOptions ?? ({} as Partial<SpellOptions>),
        casting = object(this.#evaluation?.sheet["spellcasting"]),
        spells = this.#catalogs.get("spell") ?? [];
      root.append(
        ...unassignedSpellState(
          this.#input,
          this.#evaluation,
          () => {
            this.#changed();
            this.#render();
            void this.#session.flush();
          },
          this.#context?.host.locale ?? "en",
        ),
      );
      const picks = (
        title: string,
        ids: string[],
        current: string[],
        set: (ids: string[]) => void,
        maximum: number,
        target: string,
      ): HTMLElement => {
        let state = pickers.get(target);
        if (!state) {
          state = { open: false, query: "", level: "" };
          pickers.set(target, state);
        }
        return spellPicker(
          title,
          target,
          ids,
          current,
          maximum,
          spells,
          state,
          this.#context?.host.locale ?? "en",
          (value) => {
            set(value);
            this.#changed();
          },
        );
      };
      for (const classOptions of rows(options["classes"])) {
        const id = String(classOptions["classId"]),
          caster = rows(casting["perClass"]).find((row) => row["classId"] === id) ?? {},
          eligible = strings(classOptions["spellIds"]),
          zero = eligible.filter((id) => Number(catalogRecord(spells, id)?.value["level"]) === 0),
          leveled = eligible.filter((id) => !zero.includes(id));
        root.append(
          picks(
            this.#t("{0} cantrips · {1} allowed", [
              this.#t(label(id)),
              human(caster["cantripsKnown"]),
            ]),
            zero,
            this.#input.build.spells.cantrips[id] ?? [],
            (value) => {
              this.#input.build.spells.cantrips[id] = value;
            },
            Number(caster["cantripsKnown"]),
            "cantrips:" + id,
          ),
        );
        if (caster["prepares"] === "spellbook")
          root.append(
            picks(
              spellbookHeading(
                this.#t(label(id)),
                caster,
                this.#context?.host.locale,
                this.#evaluation?.evidence,
              ),
              leveled,
              this.#input.build.spells.spellbook[id] ?? [],
              (value) => {
                this.#input.build.spells.spellbook[id] = value;
              },
              Number(caster["spellbookCapacity"] ?? caster["spellbookKnown"]),
              "spellbook:" + id,
            ),
          );
        if (caster["prepares"] === "spellbook") {
          const order = el(
            "details",
            el("summary", this.#t("Spellbook acquisition order")),
            el(
              "p",
              this.#t(
                "Level-granted spells use slots in this order. Copied spells keep their separate paid acquisition.",
              ),
            ),
          );
          const selected = this.#input.build.spells.spellbook[id] ?? [];
          for (const [index, spell] of selected.entries()) {
            const gain = rows(options["acquisitionLevels"]).find(
              (row) => row["classId"] === id && row["id"] === spell,
            );
            const move = (offset: number): void => {
              const next = [...selected];
              [next[index], next[index + offset]] = [next[index + offset]!, next[index]!];
              this.#input.build.spells.spellbook[id] = next;
              this.#changed();
              this.#render();
              void this.#session.flush();
            };
            order.append(
              el(
                "div",
                rule(text(spells.find((record) => record.id === spell)?.value["name"], spell), {
                  kind: "spell",
                  id: spell,
                }),
                el(
                  "span",
                  gain
                    ? this.#t("Character level {0}", [gain["level"]])
                    : this.#t("Copied or awaiting evaluation"),
                ),
                button(this.#t("Move earlier"), () => move(-1), index === 0),
                button(this.#t("Move later"), () => move(1), index === selected.length - 1),
              ),
            );
          }
          root.append(order);
        }
        root.append(
          picks(
            this.#t("{0} prepared spells · {1} allowed", [
              this.#t(label(id)),
              human(caster["preparedLimit"]),
            ]),
            caster["prepares"] === "spellbook"
              ? (this.#input.build.spells.spellbook[id] ?? [])
              : leveled,
            this.#input.play.preparedSpells[id] ?? [],
            (value) => {
              this.#input.play.preparedSpells[id] = value;
            },
            Number(caster["preparedLimit"]),
            "prepared:" + id,
          ),
        );
      }
      for (const choice of rows(options["pendingChoices"])) {
        const key = String(choice["key"]);
        root.append(
          picks(
            spellSourceLabel(
              choice["source"],
              this.#context?.host.locale,
              this.#evaluation?.evidence,
            ) +
              " · " +
              this.#t("Granted spells · choose {0}", [choice["choose"]]),
            strings(choice["eligibleSpellIds"]),
            this.#input.build.spells.grantChoices[key] ?? [],
            (value) => {
              this.#input.build.spells.grantChoices[key] = value;
            },
            Number(choice["choose"]),
            key,
          ),
        );
      }
      for (const choice of rows(options["castingAbilityChoices"])) {
        const key = String(choice["key"]);
        root.append(
          builderTarget(
            key,
            field(
              "spells/casting-ability/" + key,
              spellSourceLabel(
                choice["source"],
                this.#context?.host.locale,
                this.#evaluation?.evidence,
              ) +
                " · " +
                this.#t("Granted spellcasting ability"),
              select(
                this.#input.build.spells.castingAbilities[key] ?? "",
                strings(choice["options"]).map((id) => ({ id, label: id })),
                (value) => {
                  this.#input.build.spells.castingAbilities[key] = value;
                  this.#changed();
                },
                this.#t,
              ),
            ),
          ),
        );
      }
      return root;
    }
    #grants(): HTMLElement {
      const root = rulesTarget(panel(this.#t("DM given")), "grants");
      // Like play commands, a new grant waits until changed rules are adopted.
      // Existing grants can still be revoked or amended to repair the character.
      const { edit, command } = this.#access;
      for (const grant of this.#input.grants) {
        root.append(el("p", grant.name + " · " + grant.reason));
        if (grant.active && this.#saved?.role === "dm")
          root.append(
            button(this.#t("Amend {0}", [grant.name]), () => this.#grant(grant), !edit),
            button(this.#t("Revoke {0}", [grant.name]), () => this.#revoke(grant), !edit),
          );
      }
      if (this.#saved?.role === "dm")
        root.append(button(this.#t("Give a DM grant"), () => this.#grant(), !command));
      return root;
    }
    #revoke(grant: Grant): void {
      // Under changed rules the revocation waits with the other edits; adopting
      // the rules saves it.
      if (this.#saved?.rulesChanged) {
        if (changeGrant(this.#input, grant.id)) {
          this.#changed();
          this.#render();
        }
        return;
      }
      void this.#perform({
        ...this.#session.request("revoke-grant"),
        grantId: grant.id,
        inputs: structuredClone(this.#input),
      });
    }
    #grant(previous?: Grant): void {
      this.#open(
        previous ? this.#t("Amend {0}", [previous.name]) : this.#t("DM given"),
        grantForm(
          this.#input,
          this.#evaluation,
          this.#catalogs.get("feat") ?? [],
          previous,
          async (grant) => {
            // Under changed rules an amendment waits with the other edits;
            // adopting the rules saves it.
            if (previous && this.#saved?.rulesChanged) {
              if (!changeGrant(this.#input, previous.id, grant))
                return this.#feedback("The active grant to amend was not found.");
              this.#changed();
              this.#dialog?.close();
              return "";
            }
            const request = {
              ...this.#session.request(previous ? "amend-grant" : "grant"),
              inputs: structuredClone(this.#input),
              grant,
              ...(previous ? { grantId: previous.id } : {}),
            };
            const blocker = await this.#session.ready(request);
            if (blocker) return this.#feedback(blocker);
            // A refused or uncertain grant keeps its dialog; the status says why.
            if (await this.#session.send(request)) this.#dialog?.close();
            return "";
          },
          this.#context?.host.locale,
        ),
      );
    }
    async #perform(request: CharacterRequest): Promise<void> {
      const trigger = document.activeElement;
      const focusKey =
        trigger instanceof HTMLElement && this.contains(trigger)
          ? trigger.dataset["focusKey"]
          : undefined;
      if (await this.#session.ready(request)) return;
      await this.#session.send(request, focusKey);
    }
    /**
     * Opens the replacement review for an import. Answers why it cannot be
     * reviewed instead, so the import dialog keeps the DM's input.
     */
    #previewImport(request: CharacterRequest): Promise<Wording[]> {
      return this.#session.preview(request, (review: Response) => {
        const content: Node[] = [
          el("p", this.#t("Replace this character with the imported build and play state?")),
          comparisonView(review.changes ?? [], review.evaluation, this.#context?.host.locale),
          button(this.#t("Replace character"), async () => {
            // A refused or uncertain replacement keeps the review; the status says why.
            if (await this.#session.commit(request, review)) this.#dialog?.close();
          }),
        ];
        this.#open(this.#t("Import character"), content, "heading", "import-character");
      });
    }
    #open(
      title: string,
      content: Node[],
      initialFocus: "control" | "heading" = "control",
      returnFocusKey?: string,
      window?: string,
    ): void {
      const status = this.querySelector<HTMLElement>("[data-character-status]");
      this.#dialogContent = undefined;
      this.#dialogBack = undefined;
      this.#dialog?.close();
      this.#dialog?.remove();
      const body = el("div", ...content);
      body.dataset["dialogBody"] = "";
      const heading = el("h2", title),
        dismiss = (): void => (this.#dialogBack ? this.#dialogBack() : dialog.close()),
        close = button(window ? "×" : this.#t("Close"), dismiss),
        dialog: HTMLDialogElement = window
          ? el(
              "dialog",
              styled("div", "character-window-head", heading, close),
              ...(status ? [status] : []),
              body,
            )
          : el("dialog", heading, ...(status ? [status] : []), body, close);
      dialog.className = window ? "character-dialog character-window" : "character-dialog";
      if (window) {
        close.setAttribute("aria-label", this.#t("Close"));
        close.classList.add("character-window-close");
        close.dataset["uiVariant"] = "quiet";
        dialog.dataset["window"] = window;
        // Non-modal windows have no native cancel; Escape closes the window.
        dialog.addEventListener("keydown", (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          dismiss();
        });
      }
      // Shared containment keeps Tab inside modals only; a floating window
      // leaves the sheet usable, so Tab may move on to it.
      if (!window) dialog.dataset["uiDialog"] = "";
      heading.id = `character-dialog-${newId()}`;
      dialog.setAttribute("aria-labelledby", heading.id);
      if (initialFocus === "heading") {
        heading.tabIndex = -1;
        heading.setAttribute("autofocus", "");
      }
      const trigger = document.activeElement,
        focusKey =
          returnFocusKey ??
          (trigger instanceof HTMLElement ? trigger.dataset["focusKey"] : undefined);
      dialog.addEventListener("close", () => {
        if (this.#dialog?.open && this.#dialog !== dialog) return;
        this.#dialogContent = undefined;
        this.#dialogBack = undefined;
        // Native close events are queued; preserve focus if the user has already
        // moved to another control before this dialog finishes its cleanup.
        const active = document.activeElement,
          restoreReturnFocus = !active || active === document.body || dialog.contains(active);
        this.#render();
        if (!restoreReturnFocus) return;
        const target = focusKey
          ? this.querySelector<HTMLElement>('[data-focus-key="' + CSS.escape(focusKey) + '"]')
          : trigger instanceof HTMLElement && trigger.isConnected
            ? trigger
            : undefined;
        restoreControlFocus(target);
      });
      dialog.addEventListener("cancel", (event) => {
        if (this.#dialogBack) {
          event.preventDefault();
          this.#dialogBack();
        }
      });
      this.#dialog = dialog;
      this.append(dialog);
      if (window) {
        floatWindow(
          dialog,
          dialog.querySelector<HTMLElement>(".character-window-head")!,
          this.#windows,
          window,
        );
        // show() does not move focus like showModal(); start where a modal would.
        (initialFocus === "heading"
          ? heading
          : (body.querySelector<HTMLElement>("input,select,textarea,button") ?? heading)
        ).focus();
      } else dialog.showModal();
      this.#syncBusyButtons();
    }
    #import(): void {
      let body = "",
        authorize = false;
      const area = textInput(
          body,
          (value) => {
            body = value;
          },
          true,
        ),
        file = el("input");
      file.type = "file";
      file.accept = ".json,application/json";
      const notice = el("div");
      notice.hidden = true;
      notice.tabIndex = -1;
      notice.dataset["uiState"] = "error";
      notice.setAttribute("role", "alert");
      const clearError = (): void => {
        notice.hidden = true;
        notice.replaceChildren();
      };
      // A refused review lists the rules' reasons under the service's message.
      const showError = (error: unknown): void => {
        const [message = "", ...reasons]: Wording[] = Array.isArray(error)
          ? (error as Wording[])
          : [error instanceof Error ? error.message : "Invalid character file."];
        notice.replaceChildren(el("p", this.#feedback(message)));
        if (reasons.length)
          notice.append(el("ul", ...reasons.map((reason) => el("li", this.#feedback(reason)))));
        notice.hidden = false;
        notice.focus();
      };
      area.addEventListener("input", clearError);
      area.maxLength = 1000000;
      area.spellcheck = false;
      area.autocapitalize = "off";
      area.autocomplete = "off";
      if (area instanceof HTMLTextAreaElement) area.wrap = "off";
      area.addEventListener("paste", (event) => {
        if (!(event instanceof ClipboardEvent)) return;
        const text = event.clipboardData?.getData("text/plain");
        if (text === undefined) return;
        event.preventDefault();
        const start = area.selectionStart ?? 0,
          end = area.selectionEnd ?? start;
        const next = area.value.slice(0, start) + text + area.value.slice(end);
        if (new TextEncoder().encode(next).length > 1000000) {
          showError(new Error("This character file exceeds the import limit."));
          return;
        }
        // Native multiline insertion can stall Chromium on large JSON archives.
        // One value update preserves selection semantics without partial input.
        area.value = next;
        body = next;
        clearError();
        area.setSelectionRange(start + text.length, start + text.length);
      });
      file.addEventListener("change", () => {
        const selected = file.files?.[0];
        if (selected)
          void this.#session.guard(async () => {
            try {
              if (selected.size > 1000000)
                throw new Error("This character file exceeds the import limit.");
              body = await selected.text();
              area.value = body;
              clearError();
            } catch (error) {
              showError(error);
            }
          });
      });
      this.#open(
        this.#t("Import character"),
        [
          field("import/file", this.#t("Choose a file"), file),
          field("import/paste", this.#t("Or paste the export"), area),
          ...(this.#saved?.role === "dm"
            ? [
                checkbox(
                  this.#t("Authorize imported DM grants as the current DM"),
                  false,
                  (value) => {
                    authorize = value;
                    clearError();
                  },
                ),
              ]
            : []),
          notice,
          button(this.#t("Review import"), async () => {
            try {
              clearError();
              const inputs = parseCharacter(body);
              if (inputs.grants.length && (this.#saved?.role !== "dm" || !authorize))
                throw new Error(
                  "Imported DM grants must be reviewed and authorized by the current DM.",
                );
              // The review replaces this dialog; until then it keeps the input.
              const problems = await this.#previewImport({
                ...this.#session.request("import"),
                inputs,
                reauthorizeGrants: authorize,
              });
              if (problems.length) showError(problems);
            } catch (error) {
              showError(error);
            }
          }),
        ],
        "control",
        "import-character",
      );
    }
    #print(state: State): void {
      const options = { spells: true, equipment: true, provenance: false };
      this.#open(this.#t("Print / PDF"), [
        el("p", this.#t("Choose Save as PDF in the browser print dialog for a PDF copy.")),
        ...Object.entries(options).map(([key, value]) =>
          checkbox(this.#t(label(key)), value, (enabled) => {
            options[key as keyof typeof options] = enabled;
          }),
        ),
        button(this.#t("Open print preview"), () => {
          try {
            printCharacter(state, this.#name, options, this.#context?.host.locale);
          } catch (error) {
            this.#session.inform(error instanceof Error ? error.message : "Printing failed.");
          }
        }),
      ]);
    }
  }
  customElements.define(tag, CharacterElement);
  return tag;
}
