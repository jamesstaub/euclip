import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { htmlSafe } from '@ember/template';
import Icon from 'client-v2/components/icon';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import { transportTarget } from 'client-v2/midi/mapping';
import { MIDI_STRINGS } from 'client-v2/midi/strings';
import ownText from 'client-v2/modifiers/own-text';
import { BPM_MAX, BPM_MIN } from 'client-v2/project/operations';
import {
  RECORD_LABEL,
  RECORD_TIME_LABEL,
} from 'client-v2/audio/recording/strings';
import { PLAY_LABEL, loadingSoundsLabel } from 'client-v2/audio/sounds-strings';
import { TRUST_TEXT } from 'client-v2/project/trust-text';
import type AudioService from 'client-v2/services/audio';
import type MidiClockService from 'client-v2/services/midi-clock';
import type MidiMapService from 'client-v2/services/midi-map';
import type RecorderService from 'client-v2/services/recorder';
import type ProjectService from 'client-v2/services/project';

export interface TransportSignature {
  Element: HTMLDivElement;
}

/** The transport, in the project bar as in v1: play, stop, record and the project's tempo. */
export default class Transport extends Component<TransportSignature> {
  @service declare audio: AudioService;
  @service declare project: ProjectService;
  @service declare recorder: RecorderService;
  @service('midi-map') declare midiMap: MidiMapService;
  @service('midi-clock') declare midiClock: MidiClockService;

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

  playTarget = transportTarget('play');
  stopTarget = transportTarget('stop');

  get learnPlay(): boolean {
    return this.midiMap.isLearning(transportTarget('play'));
  }

  get learnStop(): boolean {
    return this.midiMap.isLearning(transportTarget('stop'));
  }

  /** Sounds are on their way: Play (and Record) wait. Known at once; `loadingShown` is what is drawn, a moment later. */
  get loading(): boolean {
    return this.audio.soundsLoading;
  }

  /** The project came from a file and has not been trusted: Play cannot start it (see AudioService.canStart). */
  get held(): boolean {
    return this.audio.scriptsHeld;
  }

  /** Play does nothing now, and says why in its name. */
  get playBlocked(): boolean {
    return this.held || this.loading;
  }

  get playLabel(): string {
    if (this.held) return TRUST_TEXT.playLabel;
    return this.loading
      ? loadingSoundsLabel(
          this.audio.soundsTotal - this.audio.soundsPending,
          this.audio.soundsTotal,
        )
      : PLAY_LABEL;
  }

  /** How far the load has got, for the thin line along the deck's foot. */
  get progressStyle(): ReturnType<typeof htmlSafe> {
    const total = this.audio.soundsTotal;
    const done = total === 0 ? 0 : (total - this.audio.soundsPending) / total;
    return htmlSafe(`--loaded: ${done.toFixed(3)}`);
  }

  /**
   * Record waits for the sounds too, as Play does: its take starts with Play. While the transport runs
   * (a sound added then does not stop it), or a take is armed or running, it is left alone.
   */
  get recordDisabled(): boolean {
    return (
      !this.recorder.canRecord ||
      this.held ||
      (this.loading && this.recorder.state === 'idle' && !this.audio.playing)
    );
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
        data-loading={{if this.audio.loadingShown "true"}}
        data-held={{if this.held "true"}}
        data-test-transport-deck
      >
        <button
          type="button"
          class="icon-btn transport__btn"
          aria-label={{this.playLabel}}
          title={{if this.playBlocked this.playLabel}}
          aria-disabled={{if this.playBlocked "true"}}
          aria-pressed={{if this.audio.playing "true" "false"}}
          data-midi-learning={{if this.learnPlay "true"}}
          data-midi-target={{this.playTarget}}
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
          data-midi-target={{this.stopTarget}}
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
          disabled={{this.recordDisabled}}
          data-state={{this.recorder.state}}
          data-test-transport-record
          {{on "click" this.recorder.toggle}}
        >
          <Icon @name="record" />
        </button>
        {{! the load's progress along the deck's foot: drawn only after a moment, and out of the layout }}
        <span
          class="transport__loading"
          aria-hidden="true"
          style={{this.progressStyle}}
          data-test-transport-loading
        ></span>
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
          readonly={{this.midiClock.following}}
          data-following={{if this.midiClock.following "true"}}
          data-test-transport-tempo
          {{ownText this.project.doc.bpm}}
          {{on "change" this.setBpm}}
          {{on "keydown" this.onTempoKey}}
        />
        <span
          class="transport__unit"
          aria-hidden="true"
          data-test-transport-unit
        >{{if this.midiClock.following MIDI_STRINGS.externalTempo "bpm"}}</span>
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
