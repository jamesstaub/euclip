import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import Icon from 'client-v2/components/icon';
import { SNAPSHOT_STRINGS as S } from 'client-v2/components/snapshots-strings';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import { transportTarget } from 'client-v2/midi/mapping';
import { MIDI_STRINGS } from 'client-v2/midi/strings';
import ownText from 'client-v2/modifiers/own-text';
import { BPM_MAX, BPM_MIN } from 'client-v2/project/operations';
import {
  RECORD_LABEL,
  RECORD_TIME_LABEL,
} from 'client-v2/audio/recording/strings';
import { PROJECT_SCOPE, type Snapshot } from 'client-v2/project/schema';
import { snapshotLetter } from 'client-v2/project/snapshot-picture';
import type ArrangementService from 'client-v2/services/arrangement';
import type AudioService from 'client-v2/services/audio';
import type MidiMapService from 'client-v2/services/midi-map';
import type RecorderService from 'client-v2/services/recorder';
import type ProjectService from 'client-v2/services/project';
import type SnapshotsService from 'client-v2/services/snapshots';

export interface TransportSignature {
  Element: HTMLDivElement;
}

/** The transport, in the project bar as in v1: play, stop and the project's tempo. */
export default class Transport extends Component<TransportSignature> {
  @service declare audio: AudioService;
  @service declare arrangement: ArrangementService;
  @service declare project: ProjectService;
  @service declare snapshots: SnapshotsService;
  @service declare recorder: RecorderService;
  @service('midi-map') declare midiMap: MidiMapService;

  /** The MIDI menu of Play and Stop: from a right click on either (a long press, on a phone), or its button. */
  @tracked midiOpen = false;
  @tracked midiOnly: 'play' | 'stop' | null = null;

  get midiItems(): MenuItem[] {
    const only = this.midiOnly;
    return this.midiMap.sectionItems(
      (only ? [only] : (['play', 'stop'] as const)).map((action) => ({
        name: action === 'play' ? MIDI_STRINGS.play : MIDI_STRINGS.stop,
        target: transportTarget(action),
      })),
    );
  }

  openPlayMenu = (event: Event): void => {
    event.preventDefault();
    this.midiOnly = 'play';
    this.midiOpen = true;
  };

  openStopMenu = (event: Event): void => {
    event.preventDefault();
    this.midiOnly = 'stop';
    this.midiOpen = true;
  };

  setMidiOpen = (open: boolean): void => {
    this.midiOpen = open;
    if (!open) this.midiOnly = null;
  };

  get learnPlay(): boolean {
    return this.midiMap.isLearning(transportTarget('play'));
  }

  get learnStop(): boolean {
    return this.midiMap.isLearning(transportTarget('stop'));
  }

  // --- Play the song or loop: what Play plays (the arrangement walks the song; see services/arrangement.ts) ----

  S = S;

  get isSong(): boolean {
    return this.arrangement.arrangement.mode === 'song';
  }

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

  get currentLetter(): string {
    return this.current ? snapshotLetter(this.current.id) : S.stepNone;
  }

  get isChanged(): boolean {
    return !!this.current && this.snapshots.isChanged(this.current.id);
  }

  get currentLabel(): string {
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

  // play() is called straight from the click: that is where a browser lets audio start
  play = (): void => this.audio.play();
  stop = (): void => this.audio.stop();

  /**
   * The tempo is committed when the field is left or Enter is pressed (the browser's `change`): one
   * step to undo for what was typed, not one per key. While it is being typed the text is the
   * person's, empty or half-written as it may be (modifiers/own-text): nothing writes into the field.
   * What cannot be a tempo (nothing, or not a number) puts the stored tempo back; a number out of range
   * is brought into it.
   */
  setBpm = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    if (!Number.isNaN(input.valueAsNumber)) {
      this.project.apply({ type: 'setBpm', bpm: input.valueAsNumber });
    }
    // what was typed may have been out of range, or nothing: show what the project has
    input.value = String(this.project.doc.bpm);
  };

  /** Escape gives up what was typed. */
  onTempoKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    const input = event.target as HTMLInputElement;
    event.stopPropagation();
    input.value = String(this.project.doc.bpm);
    input.select();
  };

  <template>
    <div
      class="transport"
      role="group"
      aria-label="Transport"
      data-playing={{if this.audio.playing "true" "false"}}
      data-test-transport
      ...attributes
    >
      <PopupMenu
        class="midi-menu"
        @label={{MIDI_STRINGS.menuFor "Transport"}}
        @items={{this.midiItems}}
        @open={{this.midiOpen}}
        @onOpenChange={{this.setMidiOpen}}
      />
      {{! the deck: play, stop and record, one bordered group }}
      <div
        class="transport__deck"
        role="group"
        aria-label="Play, stop and record"
        data-test-transport-deck
      >
        <button
          type="button"
          class="icon-btn transport__btn"
          aria-label="Play"
          aria-pressed={{if this.audio.playing "true" "false"}}
          data-midi-learning={{if this.learnPlay "true"}}
          data-test-transport-play
          {{on "click" this.play}}
          {{on "contextmenu" this.openPlayMenu}}
        >
          <Icon @name="play" />
        </button>
        <button
          type="button"
          class="icon-btn transport__btn"
          aria-label="Stop"
          title="Stop"
          data-midi-learning={{if this.learnStop "true"}}
          data-test-transport-stop
          {{on "click" this.stop}}
          {{on "contextmenu" this.openStopMenu}}
        >
          <Icon @name="stop" />
        </button>
        <button
          type="button"
          class="icon-btn transport__btn transport__rec"
          aria-label={{RECORD_LABEL}}
          aria-pressed={{if this.recorder.busy "true" "false"}}
          aria-describedby={{if this.recorder.unavailable "transport-rec-why"}}
          disabled={{if this.recorder.canRecord false true}}
          data-state={{this.recorder.state}}
          data-test-transport-record
          {{on "click" this.recorder.toggle}}
        >
          <Icon @name="record" />
        </button>
        {{#if this.recorder.unavailable}}
          <span
            class="sr-only"
            id="transport-rec-why"
            data-test-record-why
          >{{this.recorder.unavailable}}</span>
        {{/if}}
      </div>
      <div class="transport__tempo">
        <input
          type="number"
          inputmode="numeric"
          min={{BPM_MIN}}
          max={{BPM_MAX}}
          step="1"
          aria-label="Tempo in beats per minute"
          data-test-transport-tempo
          {{ownText this.project.doc.bpm}}
          {{on "change" this.setBpm}}
          {{on "keydown" this.onTempoKey}}
        />
        <span class="transport__unit" aria-hidden="true">bpm</span>
      </div>
      {{! the mode toggle, where the song is (or the stepper), and the two camera buttons: one box, one width in every state }}
      <div
        class="transport__song-box"
        data-mode={{if this.songMode "song" "snapshot"}}
        data-test-transport-song-box
      >
        {{! one toggle, no word: on (song mode) Play walks the song's sections; off (snapshot mode) it loops the present state }}
        <button
          type="button"
          class="icon-btn transport__btn transport__song"
          aria-label={{this.toggleLabel}}
          title={{this.toggleLabel}}
          aria-pressed={{if this.songMode "true" "false"}}
          disabled={{if this.canSong false true}}
          data-test-play-song
          {{on "click" this.toggleSong}}
        >
          <Icon @name={{if this.songMode "playSong" "snapshotLoop"}} />
        </button>
        <div class="transport__spot">
          {{#if this.songMode}}
            {{! where the song is: not interactive }}
            <span
              class="transport__where"
              role="status"
              aria-label={{this.where.label}}
              data-test-song-where
            >{{this.where.text}}</span>
          {{else}}
            <div
              class="transport__stepper"
              role="group"
              aria-label={{S.stepperGroup}}
              data-test-snapshot-stepper
            >
              <button
                type="button"
                class="icon-btn transport__step transport__step--prev"
                aria-label={{S.stepPrevious}}
                title={{S.stepPrevious}}
                disabled={{if this.canPrev false true}}
                data-test-snapshot-prev
                {{on "click" this.previous}}
              >
                <Icon @name="chevron" />
              </button>
              <span
                class="transport__current"
                role="status"
                aria-label={{this.currentLabel}}
                data-changed={{if this.isChanged "true" "false"}}
                data-test-snapshot-current
              >
                <span
                  class="transport__letter"
                  data-test-snapshot-current-letter
                >{{this.currentLetter}}</span>
                <span
                  class="transport__changed"
                  aria-hidden="true"
                  data-test-snapshot-changed
                >{{S.stepChangedMark}}</span>
              </span>
              <button
                type="button"
                class="icon-btn transport__step"
                aria-label={{S.stepNext}}
                title={{S.stepNext}}
                disabled={{if this.canNext false true}}
                data-test-snapshot-next
                {{on "click" this.next}}
              >
                <Icon @name="chevron" />
              </button>
            </div>
            {{! a phone: the stepper and the camera buttons are this one button and its menu }}
            <PopupMenu
              class="transport__snap-menu"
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
          class="icon-btn transport__btn transport__cam"
          aria-label={{S.transportNewLabel}}
          title={{S.transportNewLabel}}
          disabled={{if this.songMode true false}}
          data-test-transport-snapshot-new
          {{on "click" this.takeSnapshot}}
        >
          <Icon @name="cameraPlus" />
        </button>
        <button
          type="button"
          class="icon-btn transport__btn transport__cam"
          aria-label={{this.updateLabel}}
          title={{this.updateLabel}}
          disabled={{if this.songMode true (if this.canUpdate false true)}}
          data-test-transport-snapshot-update
          {{on "click" this.updateSnapshot}}
        >
          <Icon @name="cameraUpdate" />
        </button>
      </div>
      {{! the take's time, at the row's end: this cell is there, empty, in every state, so nothing moves when it fills }}
      <span
        class="transport__time"
        role="timer"
        aria-label={{RECORD_TIME_LABEL}}
        data-test-transport-time
      >{{this.recorder.time}}</span>
    </div>
  </template>
}
