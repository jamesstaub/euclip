import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import Icon from 'client-v2/components/icon';
import { SNAPSHOT_STRINGS as S } from 'client-v2/components/snapshots-strings';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import { PROJECT_SCOPE, type Snapshot } from 'client-v2/project/schema';
import { snapshotLetter } from 'client-v2/project/snapshot-picture';
import type ArrangementService from 'client-v2/services/arrangement';
import type AudioService from 'client-v2/services/audio';
import type SnapshotsService from 'client-v2/services/snapshots';

export interface SongBoxSignature {
  Element: HTMLDivElement;
}

/**
 * The song box, at the right end of the stage tabs' bar: a mode toggle (on: song mode, Play walks the
 * sections; off: snapshot mode, the present state loops), where the song is (the readout, or in snapshot mode
 * a stepper through the project's snapshots), and two camera buttons (New snapshot, Update). One box of one
 * width in every state. Under the bar's breakpoint (a container query, see styles/song-box.css) the stepper
 * and the cameras are one button that opens a menu of the same things.
 */
export default class SongBox extends Component<SongBoxSignature> {
  @service declare audio: AudioService;
  @service declare arrangement: ArrangementService;
  @service declare snapshots: SnapshotsService;

  S = S;

  /** Whether the song has a section to play: Song is inert until it has. */
  get canSong(): boolean {
    return this.arrangement.sections.some(this.arrangement.hasSnapshot);
  }

  /**
   * Song mode: Play walks the sections. Otherwise snapshot mode: the present state loops, and snapshots are
   * recalled and saved by hand. (A project in Song with nothing to play is in snapshot mode, as Play treats it.)
   */
  get songMode(): boolean {
    return this.arrangement.wantsSong();
  }

  /** On: song mode. Off: snapshot mode. */
  toggleSong = (): void =>
    this.arrangement.setMode(this.songMode ? 'loop' : 'song');

  get toggleLabel(): string {
    if (this.songMode) return S.modeSongLabel;
    return this.canSong ? S.modeSnapshotLabel : S.modeUnavailableLabel;
  }

  /**
   * The readout in song mode: the section and its bar while it plays ("B 2/4"), or the section Play starts at.
   */
  get where(): { text: string; label: string } {
    const empty = { text: '', label: S.whereLabel };
    if (!this.songMode) return empty;
    const position = this.arrangement.position;
    if (position && this.audio.playing) {
      const section = this.arrangement.sections.find(
        (sec) => sec.id === position.id,
      );
      const letter = section ? snapshotLetter(section.snapshotId) : '';
      return {
        text: S.wherePlaying(letter, position.bar + 1, position.bars),
        label: S.whereLabelPlaying(letter, position.bar + 1, position.bars),
      };
    }
    const start = this.arrangement.startSection;
    if (!start) return empty;
    const letter = snapshotLetter(start.snapshotId);
    return {
      text: S.whereSection(letter),
      label: S.whereLabelSection(letter),
    };
  }

  // --- Snapshot mode: the stepper (and, on a phone, the menu), and the two camera buttons ----------------

  /** The project-scope snapshots, in order: what the stepper walks. */
  get steps(): readonly Snapshot[] {
    return this.snapshots.all.filter((snap) => snap.scope === PROJECT_SCOPE);
  }

  /** The current snapshot, when it is a project one. */
  get current(): Snapshot | undefined {
    return this.steps.find((snap) => snap.id === this.snapshots.currentId);
  }

  /** The project snapshot whose recall waits for the next bar line, when there is one. */
  get pending(): Snapshot | undefined {
    return this.steps.find((snap) => snap.id === this.snapshots.armedId);
  }

  /** What the stepper shows: the snapshot that is about to come in while one waits, else the current one. */
  get currentLetter(): string {
    const shown = this.pending ?? this.current;
    return shown ? snapshotLetter(shown.id) : S.stepNone;
  }

  get isChanged(): boolean {
    return (
      !this.pending &&
      !!this.current &&
      this.snapshots.isChanged(this.current.id)
    );
  }

  get currentLabel(): string {
    const pending = this.pending;
    if (pending) {
      return S.stepPendingLabel(snapshotLetter(pending.id), pending.name);
    }
    const current = this.current;
    return current
      ? S.stepCurrentLabel(
          snapshotLetter(current.id),
          current.name,
          this.isChanged,
        )
      : S.stepNoneLabel;
  }

  /** Where a step starts from: the recall that waits for the bar, else the current snapshot (-1 for none). */
  get stepFrom(): number {
    const steps = this.steps;
    const waiting = steps.findIndex(
      (snap) => snap.id === this.snapshots.armedId,
    );
    return waiting >= 0
      ? waiting
      : steps.findIndex((snap) => snap.id === this.snapshots.currentId);
  }

  get canPrev(): boolean {
    return this.stepFrom > 0;
  }

  get canNext(): boolean {
    return this.stepFrom < this.steps.length - 1;
  }

  /** A card's recall (the Quantise setting while it plays, at once when stopped), for the neighbour: no wrap. */
  #step(by: -1 | 1): void {
    const target = this.steps[this.stepFrom + by];
    if (target) this.snapshots.recall(target.id);
  }

  previous = (): void => this.#step(-1);
  next = (): void => this.#step(1);

  /** The same as the Song view's New snapshot. */
  takeSnapshot = (): void => {
    this.snapshots.take(PROJECT_SCOPE);
  };

  get canUpdate(): boolean {
    return !!this.current && this.isChanged;
  }

  updateSnapshot = (): void => {
    if (this.current) this.snapshots.update(this.current.id);
  };

  get updateLabel(): string {
    return this.current
      ? S.transportUpdateLabel(snapshotLetter(this.current.id))
      : S.transportUpdateNone;
  }

  // the phone's one button: the letter, and a menu of the same things
  @tracked snapOpen = false;

  setSnapOpen = (open: boolean): void => {
    this.snapOpen = open;
  };

  get snapText(): string {
    return `${this.currentLetter}${this.isChanged ? S.stepChangedMark : ''}`;
  }

  get snapItems(): MenuItem[] {
    const current = this.current;
    return [
      ...this.steps.map((snap): MenuItem => ({
        id: snap.id,
        label: S.menuSnapshot(snapshotLetter(snap.id), snap.name),
        checked: snap.id === current?.id,
        onSelect: () => this.snapshots.recall(snap.id),
      })),
      {
        id: 'new',
        label: S.save,
        separated: true,
        onSelect: this.takeSnapshot,
      },
      {
        id: 'update',
        label: current
          ? S.menuUpdateLetter(snapshotLetter(current.id))
          : S.menuUpdateNone,
        disabled: !this.canUpdate,
        onSelect: this.updateSnapshot,
      },
    ];
  }

  <template>
    {{! the mode toggle, where the song is (or the stepper), and the two camera buttons: one box, one width in every state, in the stage tabs' bar }}
    <div
      class="song-box"
      data-mode={{if this.songMode "song" "snapshot"}}
      data-test-transport-song-box
      ...attributes
    >
      {{! one toggle, no word: on (song mode) Play walks the song's sections; off (snapshot mode) it loops the present state }}
      <button
        type="button"
        class="icon-btn song-box__toggle"
        aria-label={{this.toggleLabel}}
        title={{this.toggleLabel}}
        aria-pressed={{if this.songMode "true" "false"}}
        disabled={{if this.canSong false true}}
        data-test-play-song
        {{on "click" this.toggleSong}}
      >
        <Icon @name="playSong" class="icon--m" />
      </button>
      <div class="song-box__spot">
        {{#if this.songMode}}
          {{! where the song is: not interactive, and not a live region (it changes every bar while the song plays, and a screen reader must not say each one); the words for it are there to be read }}
          <span
            class="song-box__where"
            aria-hidden="true"
            data-test-song-where
          >{{this.where.text}}</span>
          <span
            class="sr-only"
            data-test-song-where-label
          >{{this.where.label}}</span>
        {{else}}
          <div
            class="song-box__stepper"
            role="group"
            aria-label={{S.stepperGroup}}
            data-test-snapshot-stepper
          >
            <button
              type="button"
              class="icon-btn song-box__step song-box__step--prev"
              aria-label={{S.stepPrevious}}
              title={{S.stepPrevious}}
              disabled={{if this.canPrev false true}}
              data-test-snapshot-prev
              {{on "click" this.previous}}
            >
              <Icon @name="chevron" class="icon--m" />
            </button>
            <span
              class="song-box__current"
              role="status"
              aria-label={{this.currentLabel}}
              data-changed={{if this.isChanged "true" "false"}}
              data-pending={{if this.pending "true" "false"}}
              data-test-snapshot-current
            >
              <span
                class="song-box__letter"
                data-test-snapshot-current-letter
              >{{this.currentLetter}}</span>
              <span
                class="song-box__changed"
                aria-hidden="true"
                data-test-snapshot-changed
              >{{S.stepChangedMark}}</span>
            </span>
            <button
              type="button"
              class="icon-btn song-box__step"
              aria-label={{S.stepNext}}
              title={{S.stepNext}}
              disabled={{if this.canNext false true}}
              data-test-snapshot-next
              {{on "click" this.next}}
            >
              <Icon @name="chevron" class="icon--m" />
            </button>
          </div>
          {{! a phone: the stepper and the camera buttons are this one button and its menu }}
          <PopupMenu
            class="song-box__snap-menu"
            @label={{S.snapMenuLabel this.currentLabel}}
            @text={{this.snapText}}
            @items={{this.snapItems}}
            @open={{this.snapOpen}}
            @onOpenChange={{this.setSnapOpen}}
          />
        {{/if}}
      </div>
      <button
        type="button"
        class="icon-btn song-box__cam"
        aria-label={{S.transportNewLabel}}
        title={{S.transportNewLabel}}
        disabled={{if this.songMode true false}}
        data-test-transport-snapshot-new
        {{on "click" this.takeSnapshot}}
      >
        <Icon @name="cameraPlus" class="icon--m" />
      </button>
      <button
        type="button"
        class="icon-btn song-box__cam"
        aria-label={{this.updateLabel}}
        title={{this.updateLabel}}
        disabled={{if this.songMode true (if this.canUpdate false true)}}
        data-test-transport-snapshot-update
        {{on "click" this.updateSnapshot}}
      >
        <Icon @name="cameraUpdate" class="icon--m" />
      </button>
    </div>
  </template>
}
