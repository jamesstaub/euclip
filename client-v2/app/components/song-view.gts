import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { htmlSafe } from '@ember/template';
import { modifier } from 'ember-modifier';
import Icon from 'client-v2/components/icon';
import SnapshotCard from 'client-v2/components/snapshot-card';
import SnapshotPicture from 'client-v2/components/snapshot-picture';
import { SNAPSHOT_STRINGS as S } from 'client-v2/components/snapshots-strings';
import NumberEntry from 'client-v2/components/ui/number-entry';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import dragSource, { type DragWhat } from 'client-v2/modifiers/drag-source';
import { snapshotOfSection } from 'client-v2/project/arrangement';
import { tracked } from '@glimmer/tracking';
import {
  PROJECT_SCOPE,
  SECTION_BARS_MAX,
  type ArrangementSection,
  type Snapshot,
} from 'client-v2/project/schema';
import { snapshotLetter } from 'client-v2/project/snapshot-picture';
import type ArrangementService from 'client-v2/services/arrangement';
import type ProjectService from 'client-v2/services/project';
import type SnapshotsService from 'client-v2/services/snapshots';
import type SongDragService from 'client-v2/services/song-drag';
import type ViewService from 'client-v2/services/view';

/** Keeps the section that sounds (else the selected one) inside the timeline's window. */
const keepInView = modifier<{
  Element: HTMLElement;
  Args: {
    Positional: [playing: string | undefined, selected: string | undefined];
  };
}>((scroller, [playing, selected]) => {
  const id = playing ?? selected;
  if (id === undefined) return;
  const target = scroller.querySelector<HTMLElement>(
    `[data-test-section="${CSS.escape(id)}"]`,
  );
  if (!target) return;
  const box = scroller.getBoundingClientRect();
  const at = target.getBoundingClientRect();
  if (at.left < box.left) scroller.scrollLeft -= box.left - at.left;
  else if (at.right > box.right) scroller.scrollLeft += at.right - box.right;
});

/** Tells the drag service where the timeline is (and that it is gone, when it is). */
const dropZone = modifier<{
  Element: HTMLElement;
  Args: { Positional: [drag: SongDragService] };
}>((zone, [drag]) => {
  drag.register(zone);
  return () => drag.register(null);
});

let drags = 0;

/**
 * The selected section's right edge, dragged sideways to change its bars: each bar is one bar's width of
 * travel. One drag is one step to undo (the operations share a group). The keys have the − and + buttons.
 */
const dragEdge = modifier<{
  Element: HTMLElement;
  Args: {
    Positional: [commit: (id: string, bars: number, group: string) => void];
  };
}>((edge, [commit]) => {
  let start: { x: number; bars: number; barPx: number; group: string } | null =
    null;
  const down = (event: PointerEvent): void => {
    const section = edge.closest<HTMLElement>('[data-bars]');
    if (!section) return;
    const bars = Number(section.dataset['bars']);
    event.preventDefault();
    try {
      edge.setPointerCapture(event.pointerId);
    } catch {
      // (not a real pointer: events still arrive)
    }
    start = {
      x: event.clientX,
      bars,
      barPx: section.getBoundingClientRect().width / bars,
      group: `bars-drag-${++drags}`,
    };
  };
  const move = (event: PointerEvent): void => {
    if (!start) return;
    const bars = Math.min(
      SECTION_BARS_MAX,
      Math.max(
        1,
        Math.round(start.bars + (event.clientX - start.x) / start.barPx),
      ),
    );
    const id = edge.closest<HTMLElement>('[data-id]')?.dataset['id'];
    if (id !== undefined) commit(id, bars, start.group);
  };
  const up = (): void => {
    start = null;
  };
  edge.addEventListener('pointerdown', down);
  edge.addEventListener('pointermove', move);
  edge.addEventListener('pointerup', up);
  edge.addEventListener('pointercancel', up);
  return () => {
    edge.removeEventListener('pointerdown', down);
    edge.removeEventListener('pointermove', move);
    edge.removeEventListener('pointerup', up);
    edge.removeEventListener('pointercancel', up);
  };
});

export interface SongViewSignature {
  Element: HTMLElement;
}

/** One section with where it starts on the ruler. */
interface Placed {
  section: ArrangementSection;
  /** the bar it starts at, from 1 */
  start: number;
  /** the snapshot it stands on (undefined when it is gone) */
  snapshot: Snapshot | undefined;
  /** what dragging it carries: the section itself, to a new place */
  drag: DragWhat | null;
}

/**
 * The Song view: the project bar's third option, in place of the track rows. Two regions that look
 * different. The song at the top: a timeline (a bar ruler over blocks as wide as their bars, each block
 * its snapshot's letter and its bars) with the tools of the selected section in a strip that is always
 * there, and Repeat at the timeline's end. (What Play plays, Loop or Song, is the transport's switch.) The snapshots below: cards, each with a picture
 * of what it holds, and the track-scope ones under their own heading. See services/arrangement.ts and
 * services/snapshots.ts for what these do; this only draws and calls them.
 */
export default class SongView extends Component<SongViewSignature> {
  @service declare project: ProjectService;
  @service declare snapshots: SnapshotsService;
  @service declare arrangement: ArrangementService;
  @service declare view: ViewService;
  @service('song-drag') declare songDrag: SongDragService;

  @tracked settingsOpen = false;

  S = S;

  // --- the snapshots ---------------------------------------------------------------------------------

  get projectSnapshots(): readonly Snapshot[] {
    return this.project.doc.snapshots.filter(
      (snap) => snap.scope === PROJECT_SCOPE,
    );
  }

  get trackSnapshots(): readonly Snapshot[] {
    return this.project.doc.snapshots.filter(
      (snap) => snap.scope !== PROJECT_SCOPE,
    );
  }

  save = (): void => {
    this.snapshots.take(PROJECT_SCOPE);
  };

  setSettingsOpen = (open: boolean): void => {
    this.settingsOpen = open;
  };

  get settingsItems(): MenuItem[] {
    return [
      { label: S.quantise, id: 'heading', heading: true },
      {
        label: S.quantiseBar,
        id: 'bar',
        checked: this.view.snapQuantise === 'bar',
        onSelect: () => this.view.setSnapQuantise('bar'),
      },
      {
        label: S.quantiseOff,
        id: 'off',
        checked: this.view.snapQuantise === 'off',
        onSelect: () => this.view.setSnapQuantise('off'),
      },
    ];
  }

  // --- the song --------------------------------------------------------------------------------------

  get sections(): readonly ArrangementSection[] {
    return this.arrangement.sections;
  }

  get hasSections(): boolean {
    return this.sections.length > 0;
  }

  get placed(): Placed[] {
    let start = 1;
    return this.sections.map((section) => {
      const snapshot = snapshotOfSection(this.project.doc, section);
      const placed: Placed = {
        section,
        start,
        snapshot,
        drag: snapshot
          ? {
              source: { kind: 'section', id: section.id },
              letter: this.letterOf(section),
              name: snapshot.name,
            }
          : null,
      };
      start += section.bars;
      return placed;
    });
  }

  get repeats(): boolean {
    return this.arrangement.arrangement.loop;
  }

  toggleRepeat = (): void => this.arrangement.setRepeat(!this.repeats);

  letterOf = (section: ArrangementSection): string =>
    this.arrangement.hasSnapshot(section)
      ? snapshotLetter(section.snapshotId)
      : S.noSnapshot;

  barsOf = (section: ArrangementSection): string => S.barsText(section.bars);

  isPlaying = (section: ArrangementSection): boolean =>
    this.arrangement.position?.id === section.id;

  isSelected = (section: ArrangementSection): boolean =>
    this.arrangement.selected?.id === section.id;

  /** Whether Play starts here: the block clicked last (until one is clicked, the first is the start, but not marked). */
  isStart = (section: ArrangementSection): boolean =>
    this.arrangement.startId === section.id;

  /** `--bars` sizes the block; `--section-seconds` is how long its playhead takes across. */
  styleOf = (section: ArrangementSection): ReturnType<typeof htmlSafe> => {
    const seconds = (section.bars * 4 * 60) / this.project.doc.bpm;
    return htmlSafe(
      `--bars: ${section.bars}; --section-seconds: ${seconds.toFixed(3)}`,
    );
  };

  sectionLabelOf = (placed: Placed): string => {
    const { section } = placed;
    const position = this.arrangement.position;
    const playing = position?.id === section.id;
    return S.sectionLabel(
      this.letterOf(section),
      section.bars,
      this.sections.indexOf(section) + 1,
      this.sections.length,
      playing && position
        ? S.statePlaying(position.bar + 1, position.bars)
        : this.isSelected(section)
          ? this.isStart(section)
            ? S.stateSelectedStart
            : S.stateSelected
          : this.isStart(section)
            ? S.stateStart
            : null,
    );
  };

  /** A click on a block: where Play starts; while it plays, the song jumps there at the next bar line. */
  select = (section: ArrangementSection): void =>
    this.arrangement.pick(section.id);

  get playingId(): string | undefined {
    return this.arrangement.position?.id;
  }

  get selectedId(): string | undefined {
    return this.arrangement.selected?.id;
  }

  // --- the selected section's tools ------------------------------------------------------------------

  get selected(): ArrangementSection | undefined {
    return this.arrangement.selected;
  }

  get selectedLetter(): string {
    const section = this.selected;
    return section ? this.letterOf(section) : '';
  }

  get toolsLabel(): string {
    return this.selected ? S.toolsFor(this.selectedLetter) : S.tools;
  }

  get selectedIndex(): number {
    const section = this.selected;
    return section ? this.sections.indexOf(section) : -1;
  }

  get canMoveLeft(): boolean {
    return this.selectedIndex > 0;
  }

  get canMoveRight(): boolean {
    return (
      this.selectedIndex >= 0 && this.selectedIndex < this.sections.length - 1
    );
  }

  get canFewer(): boolean {
    return (this.selected?.bars ?? 1) > 1;
  }

  get canMore(): boolean {
    return (this.selected?.bars ?? SECTION_BARS_MAX) < SECTION_BARS_MAX;
  }

  get selectedBarsText(): string {
    const section = this.selected;
    return section ? S.barsText(section.bars) : '';
  }

  get barsField(): string {
    return S.barsField(this.selectedLetter);
  }

  /** What is typed for the bars: a whole number from 1 to the most a section holds, else the field stays open. */
  commitBars = (text: string): boolean => {
    const section = this.selected;
    const bars = Number(text.trim());
    if (
      !section ||
      !Number.isInteger(bars) ||
      bars < 1 ||
      bars > SECTION_BARS_MAX
    ) {
      return false;
    }
    this.arrangement.setBars(section.id, bars);
    return true;
  };

  digitsOnly = (text: string): string => text.replace(/\D/g, '');

  fewer = (): void => {
    const section = this.selected;
    if (section) this.arrangement.setBars(section.id, section.bars - 1);
  };

  more = (): void => {
    const section = this.selected;
    if (section) this.arrangement.setBars(section.id, section.bars + 1);
  };

  /** A drag of the edge: the bars, as one step to undo. */
  dragBars = (id: string, bars: number, group: string): void => {
    this.project.apply({ type: 'setSectionBars', id, bars }, { group });
  };

  moveLeft = (): void => {
    if (this.selected) this.arrangement.move(this.selected.id, -1);
  };

  moveRight = (): void => {
    if (this.selected) this.arrangement.move(this.selected.id, 1);
  };

  duplicate = (): void => {
    if (this.selected) this.arrangement.duplicate(this.selected.id);
  };

  removeSelected = (): void => {
    if (this.selected) this.arrangement.remove(this.selected.id);
  };

  // --- dragging onto the timeline -----------------------------------------------------------------

  get dragging(): boolean {
    return this.songDrag.dragging !== null;
  }

  /** A section's drop state while something is dragged over the timeline: replaced, or moving. */
  dropOn = (section: ArrangementSection): 'replace' | undefined => {
    const target = this.songDrag.target;
    return target?.kind === 'replace' && target.id === section.id
      ? 'replace'
      : undefined;
  };

  isMoving = (section: ArrangementSection): boolean => {
    const source = this.songDrag.dragging?.source;
    return source?.kind === 'section' && source.id === section.id;
  };

  /** Where the insertion marker stands, in bars from the start of the timeline; null when nothing is inserted. */
  get insertAt(): number | null {
    const target = this.songDrag.target;
    if (target?.kind !== 'insert') return null;
    let bars = 0;
    for (const section of this.sections.slice(0, target.index)) {
      bars += section.bars;
    }
    return bars;
  }

  get insertStyle(): ReturnType<typeof htmlSafe> | undefined {
    const at = this.insertAt;
    return at === null ? undefined : htmlSafe(`--at: ${at}`);
  }

  get ghostStyle(): ReturnType<typeof htmlSafe> | undefined {
    const ghost = this.songDrag.dragging;
    return ghost
      ? htmlSafe(`transform: translate(${ghost.x + 12}px, ${ghost.y + 12}px)`)
      : undefined;
  }

  get ghostText(): string {
    const ghost = this.songDrag.dragging;
    return ghost ? S.ghost(ghost.letter, ghost.name) : '';
  }

  <template>
    <main
      class="song scroll-y scroll--on-dark"
      aria-label={{S.song}}
      data-test-song
      ...attributes
    >
      <header class="song__top">
        <h2 class="song__heading song__heading--song">{{S.song}}</h2>
        <PopupMenu
          class="song__settings"
          @label={{S.settings}}
          @items={{this.settingsItems}}
          @open={{this.settingsOpen}}
          @onOpenChange={{this.setSettingsOpen}}
        />
      </header>

      <section class="song__song" data-test-arrangement>
        <div
          class="song__scroll scroll-x scroll--on-dark scroll--always"
          data-test-timeline
          data-dragging={{if this.dragging "true"}}
          {{keepInView this.playingId this.selectedId}}
          {{dropZone this.songDrag}}
        >
          <ol class="song__sections" aria-label={{S.timeline}}>
            {{#each this.placed key="section.id" as |placed|}}
              <li
                class="section"
                style={{this.styleOf placed.section}}
                data-bars={{placed.section.bars}}
                data-id={{placed.section.id}}
                data-drop={{this.dropOn placed.section}}
                data-moving={{if (this.isMoving placed.section) "true"}}
                data-test-section={{placed.section.id}}
              >
                <span class="section__ruler" aria-hidden="true">
                  <span class="section__start">{{S.barStart
                      placed.start
                    }}</span>
                </span>
                <button
                  type="button"
                  class="section__block"
                  aria-label={{this.sectionLabelOf placed}}
                  aria-pressed={{if
                    (this.isSelected placed.section)
                    "true"
                    "false"
                  }}
                  aria-current={{if (this.isPlaying placed.section) "true"}}
                  data-missing={{if
                    (this.arrangement.hasSnapshot placed.section)
                    "false"
                    "true"
                  }}
                  data-test-section-pick
                  {{dragSource this.songDrag placed.drag}}
                  {{on "click" (fn this.select placed.section)}}
                >
                  {{! the snapshot this section is an instance of: its letter, name and picture, as its card shows them }}
                  <span class="section__head-row">
                    <span
                      class="section__letter"
                      data-test-section-letter
                    >{{this.letterOf placed.section}}</span>
                    <span
                      class="section__name"
                      data-test-section-name
                    >{{placed.snapshot.name}}</span>
                  </span>
                  {{#if placed.snapshot}}
                    <SnapshotPicture
                      @snapshot={{placed.snapshot}}
                      class="section__picture"
                    />
                  {{else}}
                    <span class="section__picture"></span>
                  {{/if}}
                  <span
                    class="section__bars"
                    data-test-section-bars
                  >{{this.barsOf placed.section}}</span>
                </button>
                {{#if (this.isPlaying placed.section)}}
                  <span class="section__head" aria-hidden="true">
                    <span class="section__line" data-test-playhead></span>
                  </span>
                {{/if}}
                {{#if (this.isSelected placed.section)}}
                  <span
                    class="section__edge"
                    aria-hidden="true"
                    title={{S.dragEdge}}
                    data-test-section-edge
                    {{dragEdge this.dragBars}}
                  ></span>
                {{/if}}
              </li>
            {{else}}
              <li
                class="song__empty"
                aria-hidden="true"
                data-drop={{if this.dragging "ready"}}
              ></li>
            {{/each}}
            {{! the insertion marker: an overlay, it takes no room }}
            {{#if this.insertStyle}}
              <li
                class="song__marker"
                aria-hidden="true"
                style={{this.insertStyle}}
                data-test-drop-marker
              ></li>
            {{/if}}
            <li class="song__end">
              <button
                type="button"
                class="song__repeat"
                aria-label={{S.repeatLabel}}
                aria-pressed={{if this.repeats "true" "false"}}
                disabled={{if this.hasSections false true}}
                data-test-arrangement-repeat
                {{on "click" this.toggleRepeat}}
              >
                <Icon @name="repeat" />
                <span class="song__repeat-label">{{S.repeat}}</span>
              </button>
            </li>
          </ol>
        </div>

        {{! always there, at one height: empty when no section is selected, so nothing moves }}
        <div
          class="song__tools"
          role="group"
          aria-label={{this.toolsLabel}}
          data-test-section-tools
        >
          {{#if this.selected}}
            <div class="tools__bars" role="group" aria-label={{S.barsGroup}}>
              <button
                type="button"
                class="btn btn--s tools__step"
                aria-label={{S.fewerBars}}
                disabled={{if this.canFewer false true}}
                data-test-bars-fewer
                {{on "click" this.fewer}}
              ><Icon @name="minus" /></button>
              <NumberEntry
                class="tools__number"
                @text={{this.selectedBarsText}}
                @label={{this.barsField}}
                @inputmode="numeric"
                @maxlength={{2}}
                @sanitize={{this.digitsOnly}}
                @onCommit={{this.commitBars}}
              />
              <button
                type="button"
                class="btn btn--s tools__step"
                aria-label={{S.moreBars}}
                disabled={{if this.canMore false true}}
                data-test-bars-more
                {{on "click" this.more}}
              ><Icon @name="plus" /></button>
            </div>
            <button
              type="button"
              class="btn btn--s tools__btn"
              aria-label={{S.moveLeft}}
              disabled={{if this.canMoveLeft false true}}
              data-test-section-left
              {{on "click" this.moveLeft}}
            >
              <Icon @name="moveLeft" />
              <span class="tools__label">{{S.moveLeftShort}}</span>
            </button>
            <button
              type="button"
              class="btn btn--s tools__btn"
              aria-label={{S.moveRight}}
              disabled={{if this.canMoveRight false true}}
              data-test-section-right
              {{on "click" this.moveRight}}
            >
              <Icon @name="moveRight" />
              <span class="tools__label">{{S.moveRightShort}}</span>
            </button>
            <button
              type="button"
              class="btn btn--s tools__btn"
              aria-label={{S.duplicate}}
              data-test-section-duplicate
              {{on "click" this.duplicate}}
            >
              <Icon @name="duplicate" />
              <span class="tools__label">{{S.duplicate}}</span>
            </button>
            <button
              type="button"
              class="btn btn--s tools__btn"
              aria-label={{S.removeSection}}
              data-test-section-remove
              {{on "click" this.removeSelected}}
            >
              <Icon @name="removeNode" />
              <span class="tools__label">{{S.removeSection}}</span>
            </button>
          {{/if}}
        </div>
      </section>

      <section class="song__snapshots" aria-label={{S.snapshots}}>
        <h2 class="song__heading">{{S.snapshots}}</h2>
        <ul class="song__cards" data-test-snapshot-cards>
          <li class="card card--new">
            <button
              type="button"
              class="card__new"
              aria-label={{S.saveLabel}}
              data-test-snapshot-save
              {{on "click" this.save}}
            >
              <Icon @name="plus" class="card__new-icon" />
              <span>{{S.save}}</span>
            </button>
          </li>
          {{#each this.projectSnapshots key="id" as |snapshot|}}
            <SnapshotCard @snapshot={{snapshot}} />
          {{/each}}
        </ul>

        {{#if this.trackSnapshots.length}}
          <h2 class="song__heading">{{S.tracks}}</h2>
          <ul class="song__cards" data-test-track-snapshot-cards>
            {{#each this.trackSnapshots key="id" as |snapshot|}}
              <SnapshotCard @snapshot={{snapshot}} />
            {{/each}}
          </ul>
        {{/if}}
      </section>
    </main>
    {{#if this.songDrag.dragging}}
      <div
        class="song__ghost"
        aria-hidden="true"
        style={{this.ghostStyle}}
        data-test-drag-ghost
      >{{this.ghostText}}</div>
    {{/if}}
  </template>
}
