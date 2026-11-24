import Service, { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import {
  newSectionId,
  nextPlayable,
  snapshotOfSection,
} from 'client-v2/project/arrangement';
import {
  PROJECT_SCOPE,
  SECTION_BARS_DEFAULT,
  type Arrangement,
  type ArrangementSection,
  type PlayMode,
} from 'client-v2/project/schema';
import type AudioService from 'client-v2/services/audio';
import type ProjectService from 'client-v2/services/project';
import type SnapshotsService from 'client-v2/services/snapshots';

/** Where Song playback is: the section, and the bar within it (0 is its first). */
export interface SectionPosition {
  id: string;
  index: number;
  /** its snapshot's name */
  name: string;
  bars: number;
  bar: number;
}

/** What one run of a song keeps while it plays. */
interface Run {
  id: string;
  index: number;
  /** -1 until the first bar line */
  bar: number;
  /** whether the first section's snapshot is in (a song joined while playing puts it in at its first bar line) */
  applied: boolean;
  ended: boolean;
  off: (() => void) | null;
  cancelStop: (() => void) | null;
}

/**
 * The arrangement: sections (snapshots placed in time, kept in the project document) and the player that
 * walks them in Song mode.
 *
 * Song playback: Play applies the first section's snapshot, then starts the transport. (Song switched on
 * while the transport already plays: the walk joins at the next bar line, where the first section's snapshot
 * goes in. Switched off: the walk is over at once and the present state plays on. `sync` is where both are
 * decided; it does not depend on which view is open.) A bar-line
 * callback (`audio.everyBar`, the scheduler's clock and place in the order that `atNextBar`, and so a
 * quantised recall, uses) counts the bars; when a section's last bar is over it recalls the next
 * section's snapshot in that same call, before that bar's first step is read. The recalls are the
 * snapshots service's, made as the player's: no undo step, the project not marked changed.
 *
 * `position` is the tracked state for the UI, and `boundaryHook` is the one place that is called at every
 * section boundary (including the first section's start). Nothing script-facing hangs on it yet:
 * `section`, `onSection` and variables are undecided (docs/plans/euclip-v2-relaunch.md, "Scripts and sections").
 */
export default class ArrangementService extends Service {
  @service declare project: ProjectService;
  @service declare audio: AudioService;
  @service declare snapshots: SnapshotsService;

  /** The section the tools (bars, move, duplicate, remove) act on: what was last clicked, added or dropped. Not stored. */
  @tracked selectedId: string | null = null;
  /**
   * The section Play starts at, once one block has been clicked (`pick`); until then Play starts at the first
   * that plays. Adding, dropping or moving a section changes `selectedId` only. Not stored.
   */
  @tracked startId: string | null = null;
  /** Where the song is while it plays in Song mode; null otherwise (Loop mode, stopped). */
  @tracked position: SectionPosition | null = null;
  /** Called with the new position at each section boundary, on the scheduler's clock (ahead of the sound). */
  boundaryHook: ((position: SectionPosition) => void) | null = null;

  #run: Run | null = null;
  #off: () => void;

  constructor(...args: ConstructorParameters<typeof Service>) {
    super(...args);
    // the mode (or the sections) can change while it plays, from the switch, a key, MIDI or an undo
    this.#off = this.project.subscribe((change) => {
      if (change.kind === 'replace') {
        if (change.reason !== 'switch') this.sync();
        return;
      }
      if (
        !change.derived &&
        (change.op.type === 'setPlayMode' ||
          change.op.type === 'addSection' ||
          change.op.type === 'removeSection' ||
          change.op.type === 'setSectionSnapshot')
      ) {
        this.sync();
      }
    });
  }

  willDestroy(): void {
    super.willDestroy();
    this.#off();
    this.reset();
  }

  get arrangement(): Arrangement {
    return this.project.doc.arrangement;
  }

  get sections(): readonly ArrangementSection[] {
    return this.arrangement.sections;
  }

  /** The selected section, when it is still there. */
  get selected(): ArrangementSection | undefined {
    return this.sections.find((sec) => sec.id === this.selectedId);
  }

  /** Whether the section's snapshot is there (a section without one is skipped in playback). */
  hasSnapshot = (section: ArrangementSection): boolean =>
    snapshotOfSection(this.project.doc, section) !== undefined;

  nameOf = (section: ArrangementSection): string | null =>
    snapshotOfSection(this.project.doc, section)?.name ?? null;

  /** The project-scope snapshots a section can stand on. */
  get choices() {
    return this.project.doc.snapshots.filter(
      (snap) => snap.scope === PROJECT_SCOPE,
    );
  }

  // --- Editing -------------------------------------------------------------------------------------

  /** Song or Loop: saved with the project, but no step to undo (and undo never takes it back). */
  setMode(mode: PlayMode): void {
    this.project.apply({ type: 'setPlayMode', mode }, { untracked: true });
  }

  /** A snapshot was recalled by hand (a card, a key, MIDI, the stepper): the song is left, the present state loops. */
  leaveSong(): void {
    if (this.arrangement.mode === 'song') this.setMode('loop');
  }

  setRepeat(loop: boolean): void {
    this.project.apply({ type: 'setArrangementLoop', loop });
  }

  /**
   * A section for a snapshot (the current one, else the first, when none is given), four bars, after the
   * selected section, or at the end when none is selected. It becomes the selected one. Null when there is no
   * snapshot to stand on.
   */
  add(snapshotId?: string): string | null {
    const choices = this.choices;
    const snapshot = choices.find(
      (snap) => snap.id === (snapshotId ?? this.snapshots.currentId),
    );
    const chosen = snapshot ?? (snapshotId ? undefined : choices[0]);
    if (!chosen) return null;
    return this.#insert(chosen.id, SECTION_BARS_DEFAULT, this.selected?.id);
  }

  /** A section for a snapshot at a place in the list (a drop on the timeline); selected. One undo step. */
  insertAt(snapshotId: string, index: number): string | null {
    if (!this.choices.some((snap) => snap.id === snapshotId)) return null;
    const at = Math.min(Math.max(index, 0), this.sections.length);
    const id = newSectionId(this.project.doc);
    this.project.apply({
      type: 'addSection',
      section: { id, snapshotId, bars: SECTION_BARS_DEFAULT },
      index: at,
    });
    this.selectedId = id;
    return id;
  }

  /** A section moved to a place in the list (before the one now at `index`, counted before the move). */
  moveTo(id: string, index: number): void {
    const from = this.sections.findIndex((sec) => sec.id === id);
    if (from < 0) return;
    const to = index > from ? index - 1 : index;
    if (to === from) return;
    this.project.apply({ type: 'moveSection', id, to });
    this.selectedId = id;
  }

  duplicate(id: string): string | null {
    const section = this.sections.find((sec) => sec.id === id);
    return section ? this.#insert(section.snapshotId, section.bars, id) : null;
  }

  #insert(snapshotId: string, bars: number, after?: string): string {
    const doc = this.project.doc;
    const id = newSectionId(doc);
    const at = after ? this.sections.findIndex((sec) => sec.id === after) : -1;
    this.project.apply({
      type: 'addSection',
      section: { id, snapshotId, bars },
      ...(at >= 0 ? { index: at + 1 } : {}),
    });
    this.selectedId = id;
    return id;
  }

  remove(id: string): void {
    if (this.selectedId === id) this.selectedId = null;
    if (this.startId === id) this.startId = null;
    this.project.apply({ type: 'removeSection', id });
  }

  /** One place earlier (-1) or later (1) in the list. */
  move(id: string, by: -1 | 1): void {
    const index = this.sections.findIndex((sec) => sec.id === id);
    if (index < 0) return;
    this.project.apply({ type: 'moveSection', id, to: index + by });
  }

  setBars(id: string, bars: number): void {
    this.project.apply({ type: 'setSectionBars', id, bars });
  }

  /** The section stands on another snapshot (a snapshot dropped on it); selected. */
  setSnapshot(id: string, snapshotId: string): void {
    if (!this.choices.some((snap) => snap.id === snapshotId)) return;
    this.project.apply({ type: 'setSectionSnapshot', id, snapshotId });
    this.selectedId = id;
  }

  /** The tools act on this section; where Play starts is not changed. */
  select(id: string): void {
    this.selectedId = id;
  }

  /**
   * A click on a section block. Stopped: it is where Play starts. Playing in Song: the song jumps to it at the
   * next bar line. Playing in Loop: Song is switched on and joins at it at the next bar line.
   */
  pick(id: string): void {
    const section = this.sections.find((sec) => sec.id === id);
    if (!section) return;
    this.selectedId = id;
    this.startId = id;
    if (!this.audio.playing || !this.hasSnapshot(section)) return;
    if (this.arrangement.mode !== 'song') {
      this.setMode('song'); // (`sync` makes the run, at the start section just set)
      return;
    }
    // the section that sounds goes on showing until the bar line where the jump lands
    this.#drop();
    const run = this.#begin(false);
    if (run) this.snapshots.preload(section.snapshotId);
  }

  // --- Playing -------------------------------------------------------------------------------------

  /** Whether Play should walk the sections: Song mode with at least one section that has its snapshot. */
  wantsSong(): boolean {
    return (
      this.arrangement.mode === 'song' &&
      this.sections.some((sec) => this.hasSnapshot(sec))
    );
  }

  /** The section Play starts the song at (the one clicked, else the first that plays); undefined for none. */
  get startSection(): ArrangementSection | undefined {
    return this.sections[this.#startIndex()];
  }

  #startIndex(): number {
    const sections = this.sections;
    const selected = sections.findIndex((sec) => sec.id === this.startId);
    if (selected >= 0 && this.hasSnapshot(sections[selected]!)) {
      return selected;
    }
    return sections.findIndex((sec) => this.hasSnapshot(sec));
  }

  /** Starts a song at the selected section (or the first): its snapshot goes in, and then the transport starts. */
  playSong(): void {
    if (this.audio.playing) {
      this.sync();
      return;
    }
    // (a run left over from a Stop pressed while sounds loaded)
    this.reset();
    const run = this.#begin(true);
    if (!run) {
      this.audio.playNow();
      return;
    }
    const section = this.sections[run.index]!;
    this.#show(run, section, run.index, 0);
    run.bar = -1; // (shown at once; the first bar line is what starts counting)
    this.snapshots.recall(section.snapshotId, 'now', {
      player: true,
      done: () => {
        if (this.#run === run) this.audio.playNow();
      },
    });
    this.#preloadAfter(run.index);
  }

  /**
   * Makes the song agree with the mode while the transport plays: Song with something to play and no walk
   * going joins at the next bar line (its first section's snapshot goes in there); Loop with a walk going
   * ends it now, the present state plays on. Called when the mode or the sections change.
   */
  sync(): void {
    if (!this.audio.playing) return;
    if (this.arrangement.mode !== 'song') {
      if (this.#run) this.#end(false);
      return;
    }
    if (this.#run || !this.wantsSong()) return;
    const run = this.#begin(false);
    if (run) this.snapshots.preload(this.sections[run.index]!.snapshotId);
  }

  /** A run at the start section, counting bar lines from the next one (the transport's first, when stopped). */
  #begin(applied: boolean): Run | null {
    const index = this.#startIndex();
    const section = this.sections[index];
    if (!section) return null;
    const run: Run = {
      id: section.id,
      index,
      bar: -1,
      applied,
      ended: false,
      off: null,
      cancelStop: null,
    };
    this.#run = run;
    // registered while stopped, its first call is bar 0, at the start; while playing, the next bar line
    run.off = this.audio.everyBar((event) => this.#tick(run, event.time));
    return run;
  }

  /** Back to the start: what waits is cancelled, the position is gone. Playback is not stopped here (see audio.stop). */
  reset(): void {
    this.#end(true);
  }

  #end(cancelArm: boolean): void {
    const run = this.#drop();
    if (run && cancelArm) this.snapshots.cancelArm();
    this.position = null;
  }

  /** The run stops listening, and what it waited for (the end of the song) is cancelled; the position stays. */
  #drop(): Run | null {
    const run = this.#run;
    if (run) {
      this.#run = null;
      run.off?.();
      run.cancelStop?.();
    }
    return run;
  }

  #show(
    run: Run,
    section: ArrangementSection,
    index: number,
    bar: number,
  ): SectionPosition {
    run.id = section.id;
    run.index = index;
    run.bar = bar;
    const position: SectionPosition = {
      id: section.id,
      index,
      name: this.nameOf(section) ?? '',
      bars: section.bars,
      bar,
    };
    this.position = position;
    return position;
  }

  #preloadAfter(index: number): void {
    const next = nextPlayable(this.project.doc, index, this.arrangement.loop);
    const section = next === null ? undefined : this.sections[next];
    if (section) this.snapshots.preload(section.snapshotId);
  }

  /** A bar line: the bar counts on, and past a section's last bar the next section's snapshot goes in. */
  #tick(run: Run, time: number): void {
    if (this.#run !== run || run.ended) return;
    if (this.arrangement.mode !== 'song' || !this.wantsSong()) {
      // switched to Loop (or nothing is left to play) while it played: the pattern plays on, the song is over
      this.#end(false);
      return;
    }
    const sections = this.sections;
    if (run.bar < 0) {
      // the start: the first section's snapshot is already in, unless the song joined a transport that plays
      const index = sections.findIndex((sec) => sec.id === run.id);
      const section = sections[index];
      if (!section || !this.hasSnapshot(section)) {
        return this.#advance(run, time, index >= 0 ? index : run.index - 1);
      }
      if (!run.applied) {
        run.applied = true;
        this.snapshots.recall(section.snapshotId, 'now', { player: true });
        this.#preloadAfter(index);
      }
      // (shown first: `hook?.(show())` would not call show() when no hook is set, and the song would never count on)
      const position = this.#show(run, section, index, 0);
      this.boundaryHook?.(position);
      return;
    }
    const index = sections.findIndex((sec) => sec.id === run.id);
    const section = sections[index];
    if (section && run.bar + 1 < section.bars) {
      const position = this.#show(run, section, index, run.bar + 1);
      if (position.bar === position.bars - 1) this.#preloadAfter(index);
      return;
    }
    // the section is over (or was removed: whatever now stands at its place is next)
    this.#advance(run, time, index >= 0 ? index : run.index - 1);
  }

  #advance(run: Run, time: number, from: number): void {
    const doc = this.project.doc;
    const next = nextPlayable(doc, from, this.arrangement.loop);
    const section = next === null ? undefined : this.sections[next];
    if (next === null || !section) {
      // the end: it stops at this bar line, the position stays until it has
      run.ended = true;
      run.cancelStop = this.audio.stopAt(time);
      return;
    }
    // the recall is made now, in the bar line's own call, which runs before the bar's first step is read
    this.snapshots.recall(section.snapshotId, 'now', { player: true });
    const position = this.#show(run, section, next, 0);
    this.boundaryHook?.(position);
    this.#preloadAfter(next);
  }
}

declare module '@ember/service' {
  interface Registry {
    arrangement: ArrangementService;
  }
}
