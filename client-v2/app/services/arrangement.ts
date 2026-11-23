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
  ended: boolean;
  off: (() => void) | null;
  cancelStop: (() => void) | null;
}

/**
 * The arrangement: sections (snapshots placed in time, kept in the project document) and the player that
 * walks them in Song mode.
 *
 * Song playback: Play applies the first section's snapshot, then starts the transport. A bar-line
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

  /** The section Play starts at (pressed in the drawer). Not stored. */
  @tracked selectedId: string | null = null;
  /** Where the song is while it plays in Song mode; null otherwise (Loop mode, stopped). */
  @tracked position: SectionPosition | null = null;
  /** Called with the new position at each section boundary, on the scheduler's clock (ahead of the sound). */
  boundaryHook: ((position: SectionPosition) => void) | null = null;

  #run: Run | null = null;

  willDestroy(): void {
    super.willDestroy();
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

  setMode(mode: PlayMode): void {
    this.project.apply({ type: 'setPlayMode', mode });
  }

  setRepeat(loop: boolean): void {
    this.project.apply({ type: 'setArrangementLoop', loop });
  }

  /** A section for the current snapshot (the first when none is current), four bars, after the selected one. */
  add(): string | null {
    const choices = this.choices;
    const snapshot =
      choices.find((snap) => snap.id === this.snapshots.currentId) ??
      choices[0];
    if (!snapshot) return null;
    return this.#insert(snapshot.id, SECTION_BARS_DEFAULT);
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

  setSnapshot(id: string, snapshotId: string): void {
    this.project.apply({ type: 'setSectionSnapshot', id, snapshotId });
  }

  select(id: string): void {
    this.selectedId = id;
  }

  // --- Playing -------------------------------------------------------------------------------------

  /** Whether Play should walk the sections: Song mode with at least one section that has its snapshot. */
  wantsSong(): boolean {
    return (
      this.arrangement.mode === 'song' &&
      this.sections.some((sec) => this.hasSnapshot(sec))
    );
  }

  #startIndex(): number {
    const sections = this.sections;
    const selected = sections.findIndex((sec) => sec.id === this.selectedId);
    if (selected >= 0 && this.hasSnapshot(sections[selected]!)) {
      return selected;
    }
    return sections.findIndex((sec) => this.hasSnapshot(sec));
  }

  /** Starts a song at the selected section (or the first): its snapshot goes in, and then the transport starts. */
  playSong(): void {
    if (this.audio.playing) return;
    // (a run left over from a Stop pressed while sounds loaded)
    this.reset();
    const index = this.#startIndex();
    const section = this.sections[index];
    if (!section) {
      this.audio.playNow();
      return;
    }
    const run: Run = {
      id: section.id,
      index,
      bar: -1,
      ended: false,
      off: null,
      cancelStop: null,
    };
    this.#run = run;
    // registered while the transport is stopped: its first call is bar 0, at the start
    run.off = this.audio.everyBar((event) => this.#tick(run, event.time));
    this.#show(run, section, index, 0);
    run.bar = -1; // (shown at once; the first bar line is what starts counting)
    this.snapshots.recall(section.snapshotId, 'now', {
      player: true,
      done: () => {
        if (this.#run === run) this.audio.playNow();
      },
    });
    this.#preloadAfter(index);
  }

  /** Back to the start: what waits is cancelled, the position is gone. Playback is not stopped here (see audio.stop). */
  reset(): void {
    const run = this.#run;
    if (run) {
      this.#run = null;
      run.off?.();
      run.cancelStop?.();
      this.snapshots.cancelArm();
    }
    this.position = null;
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
    if (this.arrangement.mode !== 'song') {
      // switched to Loop while it played: the pattern plays on, the song is over
      this.reset();
      return;
    }
    const sections = this.sections;
    if (run.bar < 0) {
      // the start: the first section's snapshot is already in
      const index = sections.findIndex((sec) => sec.id === run.id);
      const section = sections[index];
      if (!section) return this.#advance(run, time, run.index - 1);
      this.boundaryHook?.(this.#show(run, section, index, 0));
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
