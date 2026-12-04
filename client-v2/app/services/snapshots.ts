import Service, { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { isDestroying } from '@ember/destroyable';
import { waitForPromise } from '@ember/test-waiters';
import { SNAPSHOT_STRINGS } from 'client-v2/components/snapshots-strings';
import {
  captureValues,
  differsFromPresent,
  findSnapshot,
  newSnapshotId,
  recallOperations,
  soundsOf,
  withEffective,
} from 'client-v2/project/snapshots';
import {
  PROJECT_SCOPE,
  type ProjectDocument,
  type Snapshot,
} from 'client-v2/project/schema';
import type ArrangementService from 'client-v2/services/arrangement';
import type AudioService from 'client-v2/services/audio';
import type ProjectService from 'client-v2/services/project';
import type ViewService from 'client-v2/services/view';

/**
 * When a recall happens: `auto` follows the Quantise setting (the bar, while playing), `bar` is the
 * next bar line whatever the setting (at once when stopped), `now` is at once.
 */
export type RecallWhen = 'auto' | 'bar' | 'now';

/** What a pad's mark says. `armed` is a recall waiting for the bar; `changed` is the current one, edited since. */
export type PadState = 'armed' | 'changed' | 'current' | null;

/**
 * Snapshots: taking the present values, and recalling them. The snapshots themselves are in the project
 * document (so they export, duplicate and undo with it); what is here belongs to this sitting: which
 * one was last recalled or saved ("current"), and which recall is waiting for the bar.
 *
 * `recall(id, 'bar')` is the one call an arrangement player makes to put a section's snapshot in at its
 * bar line.
 */
export default class SnapshotsService extends Service {
  @service declare project: ProjectService;
  @service declare audio: AudioService;
  @service declare arrangement: ArrangementService;
  @service declare view: ViewService;

  /** The snapshot last recalled or saved; null for none, and for a project just opened. */
  @tracked currentId: string | null = null;
  /** The snapshot whose recall waits for the next bar. */
  @tracked armedId: string | null = null;

  #cancelArm: (() => void) | null = null;
  #off: () => void;

  constructor(...args: ConstructorParameters<typeof Service>) {
    super(...args);
    this.#off = this.project.subscribe((change) => {
      // another project (or a load): nothing of the old one is current or waiting
      if (
        change.kind === 'replace' &&
        (change.reason === 'switch' || change.reason === 'load')
      ) {
        this.cancelArm();
        this.currentId = null;
      }
    });
  }

  willDestroy(): void {
    super.willDestroy();
    this.#off();
    this.#cancelArm?.();
  }

  /** The project as it stands to the ear: the stored values, and the scripts' own where nothing is stored. */
  get #present(): ProjectDocument {
    return withEffective(this.project.doc, (scope) =>
      this.audio.effectiveValues(scope),
    );
  }

  get all(): readonly Snapshot[] {
    return this.project.doc.snapshots;
  }

  // --- Taking ----------------------------------------------------------------------------------------

  /** Saves the present values as a new snapshot: all of them (PROJECT_SCOPE), or one track's. Resolves its id. */
  take(scope: string = PROJECT_SCOPE): string {
    this.project.flushAutomated(); // (what script code has set on its own is in the document first)
    const doc = this.project.doc;
    const taken = doc.snapshots.filter((s) => s.scope === scope).length;
    const track = doc.tracks.findIndex((candidate) => candidate.id === scope);
    const name =
      track < 0
        ? SNAPSHOT_STRINGS.defaultName(taken + 1)
        : SNAPSHOT_STRINGS.defaultTrackName(
            this.audio.trackName(doc.tracks[track]!, track + 1),
            taken + 1,
          );
    const id = newSnapshotId(doc);
    this.project.apply({
      type: 'addSnapshot',
      snapshot: {
        id,
        name,
        scope,
        values: captureValues(this.#present, scope),
        createdAt: new Date().toISOString(),
      },
    });
    this.currentId = id;
    return id;
  }

  /** Overwrites a snapshot's values with the present ones (a track's snapshot: that track's). */
  update(id: string): void {
    this.project.flushAutomated();
    const snapshot = findSnapshot(this.project.doc, id);
    if (!snapshot) return;
    this.project.apply({
      type: 'setSnapshotValues',
      id,
      values: captureValues(this.#present, snapshot.scope),
    });
    this.currentId = id;
  }

  rename(id: string, name: string): void {
    const trimmed = name.trim();
    if (trimmed === '') return;
    this.project.apply({ type: 'renameSnapshot', id, name: trimmed });
  }

  /** Deletes a snapshot: one undo step brings it back (no question asked). */
  remove(id: string): void {
    if (this.armedId === id) this.cancelArm();
    if (this.currentId === id) this.currentId = null;
    this.project.apply({ type: 'removeSnapshot', id });
  }

  // --- Recalling -------------------------------------------------------------------------------------

  /** Whether this is the current snapshot and the present values differ from it (an armed recall does not hide it). */
  isChanged(id: string): boolean {
    if (this.currentId !== id) return false;
    const snapshot = findSnapshot(this.project.doc, id);
    return (
      !!snapshot &&
      differsFromPresent(this.#present, snapshot, (scope, key) =>
        this.audio.declares(scope, key),
      )
    );
  }

  /** What a pad's mark shows for a snapshot. */
  stateOf(id: string): PadState {
    if (this.armedId === id) return 'armed';
    if (this.currentId !== id) return null;
    const snapshot = findSnapshot(this.project.doc, id);
    if (!snapshot) return null;
    return differsFromPresent(this.#present, snapshot, (scope, key) =>
      this.audio.declares(scope, key),
    )
      ? 'changed'
      : 'current';
  }

  /**
   * A pad was pressed: recalls it (as the Quantise setting says); the armed one, pressed again, is
   * cancelled; pressing another while one is armed replaces it.
   */
  press(id: string): void {
    if (this.armedId === id) this.cancelArm();
    else this.recall(id);
  }

  /** Pad N of the list (1 is the first): a digit key's recall. */
  pressNth(n: number): void {
    const snapshot = this.all[n - 1];
    if (snapshot) this.press(snapshot.id);
  }

  /** Starts loading the sounds a snapshot names, so that a recall at a bar line finds them ready. */
  preload(id: string): void {
    const snapshot = findSnapshot(this.project.doc, id);
    if (!snapshot) return;
    const names = soundsOf(this.project.doc, snapshot);
    if (!this.audio.soundsLoaded(names)) void this.audio.preloadSounds(names);
  }

  /** The sections of the arrangement that stand on a snapshot (what deleting it would take with it). */
  sectionsUsing(id: string): number {
    return this.project.doc.arrangement.sections.filter(
      (sec) => sec.snapshotId === id,
    ).length;
  }

  cancelArm(): void {
    this.#cancelArm?.();
    this.#cancelArm = null;
    this.armedId = null;
  }

  /**
   * Recalls a snapshot. Returns 'armed' when it waits for the bar, 'done' when it was started now (a
   * sound still loading is waited for first), 'missing' for an id that is no snapshot. Any recall
   * already waiting is replaced.
   */
  recall(
    id: string,
    when: RecallWhen = 'auto',
    /** a recall the song player makes: no undo step, the project is not marked changed (see `project.apply`) */
    { player = false, done }: { player?: boolean; done?: () => void } = {},
  ): 'armed' | 'done' | 'missing' {
    const snapshot = findSnapshot(this.project.doc, id);
    if (!snapshot) return 'missing';
    // (the player's recall at a bar line leaves a hand's armed recall alone: that one lands at the same
    // bar line, after it, and is what wins)
    if (!player) this.cancelArm();
    const quantised =
      when === 'bar' || (when === 'auto' && this.view.snapQuantise === 'bar');
    if (quantised && this.audio.playing) {
      // the sounds it names are loaded while it waits, so that the bar finds them ready
      const names = soundsOf(this.project.doc, snapshot);
      if (!this.audio.soundsLoaded(names)) void this.audio.preloadSounds(names);
      const cancel = this.audio.atNextBar(
        () => {
          this.#cancelArm = null;
          this.armedId = null;
          this.#recallNow(id, player);
        },
        () => {
          this.#cancelArm = null;
          this.armedId = null;
        },
      );
      if (cancel) {
        this.#cancelArm = cancel;
        this.armedId = id;
        return 'armed';
      }
    }
    this.#recallNow(id, player, done);
    return 'done';
  }

  /**
   * Swaps the values in: after the sounds it names have loaded, as one step to undo (none for the
   * player's). `done` is called once they are in.
   */
  #recallNow(id: string, player: boolean, done?: () => void): void {
    const snapshot = findSnapshot(this.project.doc, id);
    if (!snapshot) return done?.();
    const commit = (): void => {
      if (isDestroying(this)) return;
      // (looked at again: the project may have changed while a sound loaded)
      const latest = findSnapshot(this.project.doc, id);
      if (!latest) return done?.();
      this.project.flushAutomated(); // (a set held back must not land after the recalled value)
      const ops = recallOperations(this.#present, latest, (scope, key) =>
        this.audio.declares(scope, key),
      );
      if (ops.length > 0) {
        this.project.apply(
          { type: 'recallSnapshot', id, ops },
          player ? { silent: true } : {},
        );
      }
      this.currentId = id;
      // a snapshot recalled by hand is played by hand: the song is left, when the recall lands
      if (!player) this.arrangement.leaveSong();
      done?.();
    };
    const names = soundsOf(this.project.doc, snapshot);
    if (this.audio.soundsLoaded(names)) commit();
    else void waitForPromise(this.audio.preloadSounds(names).then(commit));
  }
}

declare module '@ember/service' {
  interface Registry {
    snapshots: SnapshotsService;
  }
}
