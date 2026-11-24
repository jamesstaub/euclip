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
import { snapshotLetter } from 'client-v2/project/snapshot-picture';
import type ArrangementService from 'client-v2/services/arrangement';
import type AudioService from 'client-v2/services/audio';
import type MidiMapService from 'client-v2/services/midi-map';
import type RecorderService from 'client-v2/services/recorder';
import type ProjectService from 'client-v2/services/project';

export interface TransportSignature {
  Element: HTMLDivElement;
}

/** The transport, in the project bar as in v1: play, stop and the project's tempo. */
export default class Transport extends Component<TransportSignature> {
  @service declare audio: AudioService;
  @service declare arrangement: ArrangementService;
  @service declare project: ProjectService;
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

  /** Pressed: Play follows the song. Not pressed: Play loops the present state. */
  toggleSong = (): void =>
    this.arrangement.setMode(this.isSong ? 'loop' : 'song');

  /**
   * The readout beside the toggle. Song and playing: the section and its bar ("B 2/4"); Song and stopped
   * (or about to join the next bar line): the section Play starts at; Loop, or nothing to play: empty.
   */
  get where(): { text: string; label: string } {
    const empty = { text: '', label: S.whereLabel };
    if (!this.isSong || !this.canSong) return empty;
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
      {{! the song toggle and where the song is, in one box }}
      <div class="transport__song-box" data-test-transport-song-box>
        {{! one toggle, no word: pressed, Play walks the song's sections; not pressed, it loops the present state }}
        <button
          type="button"
          class="icon-btn transport__btn transport__song"
          aria-label={{if
            this.canSong
            S.songToggleLabel
            S.songToggleUnavailableLabel
          }}
          aria-pressed={{if this.isSong "true" "false"}}
          disabled={{if this.canSong false true}}
          data-test-play-song
          {{on "click" this.toggleSong}}
        >
          <Icon @name="playSong" />
        </button>
        {{! where the song is: there, empty, in every state, so nothing moves when it fills }}
        <span
          class="transport__where"
          role="status"
          aria-label={{this.where.label}}
          data-test-song-where
        >{{this.where.text}}</span>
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
