import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import type { TOC } from '@ember/component/template-only';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import NumberEntry from 'client-v2/components/ui/number-entry';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import { SNAPSHOT_STRINGS as S } from 'client-v2/components/snapshots-strings';
import {
  PROJECT_SCOPE,
  SECTION_BARS_MAX,
  type ArrangementSection,
  type Snapshot,
} from 'client-v2/project/schema';
import type ArrangementService from 'client-v2/services/arrangement';
import type ProjectService from 'client-v2/services/project';
import type SnapshotsService from 'client-v2/services/snapshots';
import type { PadState } from 'client-v2/services/snapshots';
import type ViewService from 'client-v2/services/view';

/** The name field, shown in place of the pad's name while it is renamed: selected, so typing replaces. */
const focusSelect = modifier<{ Element: HTMLInputElement }>((input) => {
  input.focus();
  input.select();
});

function is(a: string, b: string): boolean {
  return a === b;
}

/** The phone's two-option switch between the drawer's rows. */
const ViewSwitch: TOC<{
  Args: {
    arrangement: boolean;
    choose: (view: 'snapshots' | 'arrangement') => void;
  };
}> = <template>
  <div
    class="snapshots__view"
    role="group"
    aria-label={{S.viewGroup}}
    data-test-drawer-view
  >
    <button
      type="button"
      class="btn btn--s"
      aria-pressed={{if @arrangement "false" "true"}}
      data-test-drawer-view-option="snapshots"
      {{on "click" (fn @choose "snapshots")}}
    >{{S.viewSnapshots}}</button>
    <button
      type="button"
      class="btn btn--s"
      aria-pressed={{if @arrangement "true" "false"}}
      data-test-drawer-view-option="arrangement"
      {{on "click" (fn @choose "arrangement")}}
    >{{S.viewArrangement}}</button>
  </div>
</template>;

export interface SnapshotsDrawerSignature {
  Element: HTMLElement;
}

/**
 * The snapshots drawer: under the project bar, over the track rows, opened by the bar's Snapshots
 * button. A fixed height whatever it holds (see styles/snapshots.css): one row of pads that scrolls
 * sideways, then + / Update / Quantise, which stay put. Under it, always there at a fixed height, the
 * arrangement: Loop / Song, Repeat, +, and the sections as blocks (see services/arrangement.ts). On the
 * phone the two rows are one, flipped by a switch.
 */
export default class SnapshotsDrawer extends Component<SnapshotsDrawerSignature> {
  @service declare project: ProjectService;
  @service declare snapshots: SnapshotsService;
  @service declare arrangement: ArrangementService;
  @service declare view: ViewService;

  @tracked menuFor: string | null = null;
  @tracked renaming: string | null = null;
  /** the pad whose deletion waits for an answer (sections stand on it) */
  @tracked confirming: string | null = null;
  @tracked sectionMenuFor: string | null = null;
  /** the phone's one row: the pads, or the arrangement */
  @tracked phoneView: 'snapshots' | 'arrangement' = 'snapshots';

  S = S;

  get pads(): readonly Snapshot[] {
    return this.project.doc.snapshots;
  }

  scopeOf = (snapshot: Snapshot): string => {
    if (snapshot.scope === PROJECT_SCOPE) return S.scopeProject;
    const order = this.project.tracks.findIndex((t) => t.id === snapshot.scope);
    return order < 0 ? S.scopeGone : S.scopeTrack(order + 1);
  };

  stateOf = (snapshot: Snapshot): PadState =>
    this.snapshots.stateOf(snapshot.id);

  markOf = (snapshot: Snapshot): string => {
    switch (this.stateOf(snapshot)) {
      case 'armed':
        return S.markArmed;
      case 'changed':
        return S.markChanged;
      case 'current':
        return S.markCurrent;
      default:
        return '';
    }
  };

  labelOf = (snapshot: Snapshot): string => {
    const state = this.stateOf(snapshot);
    return S.padLabel(
      snapshot.name,
      this.scopeOf(snapshot),
      state === 'armed'
        ? S.stateArmed
        : state === 'changed'
          ? S.stateChanged
          : state === 'current'
            ? S.stateCurrent
            : null,
    );
  };

  /** Update has something to say when the current snapshot has been changed since. */
  get canUpdate(): boolean {
    const id = this.snapshots.currentId;
    return id !== null && this.snapshots.stateOf(id) === 'changed';
  }

  press = (snapshot: Snapshot): void => this.snapshots.press(snapshot.id);

  save = (): void => {
    this.snapshots.take(PROJECT_SCOPE);
  };

  updateCurrent = (): void => {
    const id = this.snapshots.currentId;
    if (id !== null) this.snapshots.update(id);
  };

  setQuantise = (mode: 'bar' | 'off'): void => this.view.setSnapQuantise(mode);

  isRenaming = (id: string): boolean => this.renaming === id;

  isCurrent = (snapshot: Snapshot): boolean => {
    const state = this.stateOf(snapshot);
    return state === 'current' || state === 'changed';
  };

  isMenuOpen = (id: string): boolean => this.menuFor === id;

  setMenuOpen = (id: string, open: boolean): void => {
    this.menuFor = open ? id : this.menuFor === id ? null : this.menuFor;
  };

  itemsFor = (snapshot: Snapshot): MenuItem[] => [
    {
      label: S.rename,
      id: 'rename',
      onSelect: () => (this.renaming = snapshot.id),
    },
    {
      label: S.menuUpdate,
      id: 'update',
      onSelect: () => this.snapshots.update(snapshot.id),
    },
    {
      label: S.remove,
      id: 'delete',
      separated: true,
      onSelect: () => this.askDelete(snapshot),
    },
  ];

  /** Deleting asks first, in the pad, when sections stand on the snapshot; otherwise it is one undo step away. */
  askDelete = (snapshot: Snapshot): void => {
    if (this.snapshots.sectionsUsing(snapshot.id) > 0) {
      this.confirming = snapshot.id;
    } else {
      this.snapshots.remove(snapshot.id);
    }
  };

  isConfirming = (id: string): boolean => this.confirming === id;

  usedText = (snapshot: Snapshot): string =>
    S.deleteUsed(this.snapshots.sectionsUsing(snapshot.id));

  askLabel = (snapshot: Snapshot): string =>
    S.deleteAsk(snapshot.name, this.snapshots.sectionsUsing(snapshot.id));

  confirmDelete = (snapshot: Snapshot): void => {
    this.confirming = null;
    this.snapshots.remove(snapshot.id);
  };

  keep = (): void => {
    this.confirming = null;
  };

  onConfirmKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.confirming = null;
    }
  };

  // --- The arrangement -----------------------------------------------------------------------------

  get sections(): readonly ArrangementSection[] {
    return this.arrangement.sections;
  }

  get hasChoices(): boolean {
    return this.arrangement.choices.length > 0;
  }

  get isSong(): boolean {
    return this.arrangement.arrangement.mode === 'song';
  }

  get repeats(): boolean {
    return this.arrangement.arrangement.loop;
  }

  get inArrangement(): boolean {
    return this.phoneView === 'arrangement';
  }

  chooseView = (view: 'snapshots' | 'arrangement'): void => {
    this.phoneView = view;
  };

  setMode = (mode: 'loop' | 'song'): void => this.arrangement.setMode(mode);

  toggleRepeat = (): void => this.arrangement.setRepeat(!this.repeats);

  addSection = (): void => {
    this.arrangement.add();
  };

  /** The bar counter: a fixed cell, empty when no song plays. */
  get barText(): string {
    const position = this.arrangement.position;
    return position ? `${position.bar + 1}/${position.bars}` : '';
  }

  nameOfSection = (section: ArrangementSection): string =>
    this.arrangement.nameOf(section) ?? S.noSnapshot;

  isPlaying = (section: ArrangementSection): boolean =>
    this.arrangement.position?.id === section.id;

  isSelected = (section: ArrangementSection): boolean =>
    this.arrangement.selected?.id === section.id;

  barsOf = (section: ArrangementSection): string => S.barsText(section.bars);

  /** `--bars` sizes the block; `--section-seconds` is how long its playhead takes across. */
  styleOf = (section: ArrangementSection): ReturnType<typeof htmlSafe> => {
    const seconds = (section.bars * 4 * 60) / this.project.doc.bpm;
    return htmlSafe(
      `--bars: ${section.bars}; --section-seconds: ${seconds.toFixed(3)}`,
    );
  };

  sectionLabelOf = (section: ArrangementSection): string => {
    const position = this.arrangement.position;
    const playing = position?.id === section.id;
    return S.sectionLabel(
      this.nameOfSection(section),
      section.bars,
      this.sections.indexOf(section) + 1,
      this.sections.length,
      playing && position
        ? S.statePlaying(position.bar + 1, position.bars)
        : this.isSelected(section)
          ? S.stateSelected
          : null,
    );
  };

  selectSection = (section: ArrangementSection): void =>
    this.arrangement.select(section.id);

  barsFieldOf = (section: ArrangementSection): string =>
    S.barsField(this.nameOfSection(section));

  /** What is typed for the bars: a whole number from 1 to the most a section holds, else the field stays open. */
  commitBars = (section: ArrangementSection, text: string): boolean => {
    const bars = Number(text.trim());
    if (!Number.isInteger(bars) || bars < 1 || bars > SECTION_BARS_MAX) {
      return false;
    }
    this.arrangement.setBars(section.id, bars);
    return true;
  };

  digitsOnly = (text: string): string => text.replace(/\D/g, '');

  isSectionMenuOpen = (id: string): boolean => this.sectionMenuFor === id;

  setSectionMenuOpen = (id: string, open: boolean): void => {
    this.sectionMenuFor = open
      ? id
      : this.sectionMenuFor === id
        ? null
        : this.sectionMenuFor;
  };

  sectionItems = (section: ArrangementSection): MenuItem[] => {
    const index = this.sections.indexOf(section);
    return [
      { label: S.menuSnapshot, id: 'heading', heading: true },
      ...this.arrangement.choices.map((snap) => ({
        label: snap.name,
        id: `snapshot-${snap.id}`,
        checked: snap.id === section.snapshotId,
        onSelect: () => this.arrangement.setSnapshot(section.id, snap.id),
      })),
      {
        label: S.moveLeft,
        id: 'left',
        separated: true,
        disabled: index <= 0,
        onSelect: () => this.arrangement.move(section.id, -1),
      },
      {
        label: S.moveRight,
        id: 'right',
        disabled: index >= this.sections.length - 1,
        onSelect: () => this.arrangement.move(section.id, 1),
      },
      {
        label: S.duplicate,
        id: 'duplicate',
        onSelect: () => this.arrangement.duplicate(section.id),
      },
      {
        label: S.removeSection,
        id: 'remove',
        onSelect: () => this.arrangement.remove(section.id),
      },
    ];
  };

  commitRename = (snapshot: Snapshot, event: Event): void => {
    if (this.renaming !== snapshot.id) return;
    this.renaming = null;
    this.snapshots.rename(
      snapshot.id,
      (event.target as HTMLInputElement).value,
    );
  };

  onRenameKey = (snapshot: Snapshot, event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commitRename(snapshot, event);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      this.renaming = null;
    }
  };

  <template>
    <section
      class="snapshots"
      aria-label={{S.drawer}}
      data-view={{this.phoneView}}
      data-test-snapshots
      ...attributes
    >
      <div class="snapshots__row">
        <ul
          class="snapshots__pads scroll-x scroll--on-dark scroll--always"
          aria-label={{S.pads}}
        >
          {{#each this.pads key="id" as |snapshot|}}
            <li class="snapshots__slot" data-test-snapshot={{snapshot.id}}>
              {{#if (this.isRenaming snapshot.id)}}
                <input
                  class="snapshots__rename"
                  type="text"
                  aria-label={{S.renameField}}
                  value={{snapshot.name}}
                  data-test-snapshot-rename
                  {{focusSelect}}
                  {{on "keydown" (fn this.onRenameKey snapshot)}}
                  {{on "blur" (fn this.commitRename snapshot)}}
                />
              {{/if}}
              <button
                type="button"
                class="snapshots__pad"
                data-state={{this.stateOf snapshot}}
                aria-label={{this.labelOf snapshot}}
                aria-current={{if (this.isCurrent snapshot) "true"}}
                data-test-snapshot-pad
                {{on "click" (fn this.press snapshot)}}
              >
                <span class="snapshots__name">{{snapshot.name}}</span>
                <span class="snapshots__scope">{{this.scopeOf snapshot}}</span>
                <span
                  class="snapshots__mark"
                  data-test-snapshot-mark
                >{{this.markOf snapshot}}</span>
              </button>
              <PopupMenu
                class="snapshots__menu"
                @label={{S.menuFor snapshot.name}}
                @items={{this.itemsFor snapshot}}
                @open={{this.isMenuOpen snapshot.id}}
                @onOpenChange={{fn this.setMenuOpen snapshot.id}}
                @up={{true}}
              />
              {{#if (this.isConfirming snapshot.id)}}
                {{! the question is asked in the pad itself: no window, nothing moves }}
                {{! template-lint-disable no-invalid-interactive }}
                <div
                  class="snapshots__confirm"
                  role="group"
                  aria-label={{this.askLabel snapshot}}
                  data-test-snapshot-confirm
                  {{on "keydown" this.onConfirmKey}}
                >
                  <span class="snapshots__confirm-text">{{this.usedText
                      snapshot
                    }}</span>
                  <button
                    type="button"
                    class="btn btn--s"
                    data-test-snapshot-confirm-yes
                    {{on "click" (fn this.confirmDelete snapshot)}}
                  >{{S.deleteConfirm}}</button>
                  <button
                    type="button"
                    class="btn btn--s"
                    data-test-snapshot-confirm-no
                    {{on "click" this.keep}}
                  >{{S.deleteCancel}}</button>
                </div>
              {{/if}}
            </li>
          {{/each}}
        </ul>

        <div class="snapshots__tools">
          <ViewSwitch
            @arrangement={{this.inArrangement}}
            @choose={{this.chooseView}}
          />
          <button
            type="button"
            class="btn"
            aria-label={{S.save}}
            data-test-snapshot-save
            {{on "click" this.save}}
          >{{S.saveShort}}</button>
          <button
            type="button"
            class="btn"
            aria-label={{S.updateLabel}}
            disabled={{if this.canUpdate false true}}
            data-test-snapshot-update
            {{on "click" this.updateCurrent}}
          >{{S.update}}</button>
          <div
            class="snapshots__quantise"
            role="group"
            aria-label={{S.quantiseGroup}}
          >
            <span class="snapshots__quantise-label">{{S.quantise}}</span>
            <button
              type="button"
              class="btn btn--s"
              aria-pressed={{if
                (is this.view.snapQuantise "bar")
                "true"
                "false"
              }}
              data-test-snapshot-quantise="bar"
              {{on "click" (fn this.setQuantise "bar")}}
            >{{S.quantiseBar}}</button>
            <button
              type="button"
              class="btn btn--s"
              aria-pressed={{if
                (is this.view.snapQuantise "off")
                "true"
                "false"
              }}
              data-test-snapshot-quantise="off"
              {{on "click" (fn this.setQuantise "off")}}
            >{{S.quantiseOff}}</button>
          </div>
        </div>
      </div>
      <div
        class="snapshots__arrangement arrangement"
        role="group"
        aria-label={{S.arrangement}}
        data-test-arrangement
      >
        <ViewSwitch
          @arrangement={{this.inArrangement}}
          @choose={{this.chooseView}}
        />
        {{#if this.hasChoices}}
          <div class="arrangement__tools">
            <div
              class="arrangement__mode"
              role="group"
              aria-label={{S.playMode}}
            >
              <button
                type="button"
                class="btn btn--s"
                aria-label={{S.modeLoopLabel}}
                aria-pressed={{if this.isSong "false" "true"}}
                data-test-play-mode="loop"
                {{on "click" (fn this.setMode "loop")}}
              >{{S.modeLoop}}</button>
              <button
                type="button"
                class="btn btn--s"
                aria-label={{S.modeSongLabel}}
                aria-pressed={{if this.isSong "true" "false"}}
                data-test-play-mode="song"
                {{on "click" (fn this.setMode "song")}}
              >{{S.modeSong}}</button>
            </div>
            <button
              type="button"
              class="btn btn--s"
              aria-label={{S.repeatLabel}}
              aria-pressed={{if this.repeats "true" "false"}}
              data-test-arrangement-repeat
              {{on "click" this.toggleRepeat}}
            >{{S.repeat}}</button>
            <button
              type="button"
              class="btn"
              aria-label={{S.addSection}}
              data-test-section-add
              {{on "click" this.addSection}}
            >{{S.addSectionShort}}</button>
            <span
              class="arrangement__bar"
              aria-hidden="true"
              data-test-arrangement-bar
            >{{this.barText}}</span>
          </div>
          <ul
            class="arrangement__sections scroll-x scroll--on-dark scroll--always"
            aria-label={{S.sections}}
          >
            {{#each this.sections key="id" as |section|}}
              <li
                class="arrangement__block"
                style={{this.styleOf section}}
                data-test-section={{section.id}}
              >
                <button
                  type="button"
                  class="arrangement__pick"
                  aria-label={{this.sectionLabelOf section}}
                  aria-pressed={{if (this.isSelected section) "true" "false"}}
                  aria-current={{if (this.isPlaying section) "true"}}
                  data-missing={{if
                    (this.arrangement.hasSnapshot section)
                    "false"
                    "true"
                  }}
                  data-test-section-pick
                  {{on "click" (fn this.selectSection section)}}
                >
                  <span class="arrangement__name">{{this.nameOfSection
                      section
                    }}</span>
                </button>
                {{#if (this.isPlaying section)}}
                  <span class="arrangement__head" aria-hidden="true">
                    <span class="arrangement__line" data-test-playhead></span>
                  </span>
                {{/if}}
                <NumberEntry
                  class="arrangement__bars"
                  @text={{this.barsOf section}}
                  @label={{this.barsFieldOf section}}
                  @inputmode="numeric"
                  @maxlength={{2}}
                  @sanitize={{this.digitsOnly}}
                  @onCommit={{fn this.commitBars section}}
                />
                <PopupMenu
                  class="arrangement__menu"
                  @label={{S.sectionMenu (this.nameOfSection section)}}
                  @items={{this.sectionItems section}}
                  @open={{this.isSectionMenuOpen section.id}}
                  @onOpenChange={{fn this.setSectionMenuOpen section.id}}
                  @up={{true}}
                />
              </li>
            {{/each}}
          </ul>
        {{else}}
          <div class="arrangement__tools">
            <button
              type="button"
              class="btn"
              aria-label={{S.addSection}}
              disabled
              data-test-section-add
            >{{S.addSectionShort}}</button>
          </div>
        {{/if}}
      </div>
    </section>
  </template>
}
