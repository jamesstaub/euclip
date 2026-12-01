import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { isDestroyed, isDestroying } from '@ember/destroyable';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { modifier } from 'ember-modifier';
import Icon from 'client-v2/components/icon';
import LaneButton from 'client-v2/components/lane-button';
import LaneSwitch from 'client-v2/components/lane-switch';
import SourceLane, {
  aimedControl,
  sourceLanes,
} from 'client-v2/components/source-lane';
import Hint from 'client-v2/components/ui/hint';
import { isAltBeat } from 'client-v2/components/widgets/step-grid-widget';
import type {
  ControlView,
  LaneView,
  StepGridView,
  SynthView,
} from 'client-v2/audio/runner';
import { endNote, pitchOfNote, startNote } from 'client-v2/audio/notes';
import { hzToNote, noteName } from 'client-v2/controls/modes';
import selectOptions from 'client-v2/modifiers/select-options';
import type AudioService from 'client-v2/services/audio';
import type SourceScopeService from 'client-v2/services/source-scope';
import type ViewService from 'client-v2/services/view';

export interface SynthEditorSignature {
  Element: HTMLElement;
  Args: {
    scopeId: string;
    synth: SynthView;
    /** every source editor of the script, when there are several to choose between */
    others?: readonly { key: string; label: string }[];
    onChoose?: (key: string) => void;
  };
}

/** Lowest and highest MIDI notes the keyboard can show (C0 to B8). */
const LOWEST = 12;
const HIGHEST = 119;
/** The white keys of an octave, as semitones above its C; the black keys sit after the white key before them. */
const WHITE = [0, 2, 4, 5, 7, 9, 11] as const;
const BLACK: readonly { at: number; semitone: number }[] = [
  { at: 1, semitone: 1 },
  { at: 2, semitone: 3 },
  { at: 4, semitone: 6 },
  { at: 5, semitone: 8 },
  { at: 6, semitone: 10 },
];
/** Narrower than this (rem) the keyboard shows one octave, not two. */
const TWO_OCTAVES_AT = 34;

/** Bars for the noise picture, made once: a fixed pseudo-random run, so it never changes. */
const NOISE_BARS: readonly { x: number; y: number; h: number }[] = (() => {
  let seed = 7;
  const bars: { x: number; y: number; h: number }[] = [];
  for (let i = 0; i < 48; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const h = 3 + (seed % 19);
    bars.push({ x: i * 2, y: (24 - h) / 2, h });
  }
  return bars;
})();

interface Key {
  midi: number;
  name: string;
  /** a C: its key says its octave */
  label: string | null;
}

/** One step of the sequence the pitch's lane follows, as the record strip draws it. */
interface RecordCell {
  index: number;
  /** a hit in the sequence: where a note is heard */
  on: boolean;
  /** in every other beat: shaded, as the step grid shades it */
  alt: boolean;
  /** the note the step holds of its own, or null (it plays the keyboard's) */
  note: string | null;
  /** the next key goes here */
  target: boolean;
  label: string;
}

interface Octave {
  base: number;
  white: Key[];
  black: (Key & { at: number })[];
}

function key(midi: number): Key {
  return {
    midi,
    name: noteName(midi),
    label: midi % 12 === 0 ? noteName(midi) : null,
  };
}

/** Draws the source's output on the canvas while the editor is on screen (services/source-scope.ts). */
const showScope = modifier<{
  Element: HTMLCanvasElement;
  Args: {
    Positional: [service: SourceScopeService, scopeId: string, nodeId: string];
  };
}>((canvas, [service, scopeId, nodeId]) =>
  service.register(canvas, scopeId, nodeId),
);

/** Tells the editor how wide its keyboard is, so it shows one octave or two. Once per size change. */
const measure = modifier<{
  Element: HTMLElement;
  Args: { Positional: [report: (octaves: number) => void] };
}>((element, [report]) => {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const look = (): void =>
    report(element.clientWidth / (rem || 16) >= TWO_OCTAVES_AT ? 2 : 1);
  look();
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(look);
  observer.observe(element);
  return () => observer.disconnect();
});

/**
 * The synth source editor: an oscilloscope of what the source makes, a keyboard that is another view of
 * its pitch control, and the controls the script declares for it (the standard rows).
 *
 * The keyboard sets the pitch control's single value in Hz, as the same control in note mode would, and
 * plays the note: an oscillator has its pitch set and is triggered (a closed gate opens, an envelope after
 * it opens), a synth macro is triggered with the note as its pitch; the note is released when the finger
 * or key goes up. A drag across keys glides through notes, all of it one undo step; so is each press.
 * With a value for every step on the pitch control the keyboard still sets the single value and says
 * so: the lane is not rewritten.
 */
export default class SynthEditor extends Component<SynthEditorSignature> {
  @service declare audio: AudioService;
  @service declare view: ViewService;
  @service('source-scope') declare scope: SourceScopeService;

  /**
   * The lowest C showing. Set once, when the editor first shows, so the pitch (or the first note of the
   * steps) is in view; after that only the octave buttons (and PageUp / PageDown on the keyboard)
   * change it. Setting a pitch never moves the view.
   */
  @tracked private shifted = 0;
  @tracked octaves = 2;
  /** the key a finger or key is holding down */
  @tracked down: number | null = null;
  /** a synth macro keeps no pitch: the note it was last played at */
  @tracked private lastPlayed: number | null = null;
  /** Record to steps: each key writes its note to a step of the pitch's lane, not to the single value */
  @tracked recording = false;
  /** stopped, the step the next key writes to; it moves on to the next hit after each note */
  @tracked cursor = 0;
  /** a recording writes to every step in turn, not only the sequence's hits (off: hits only) */
  @tracked recordAll = false;

  #held = false;
  /** the step the note being held was written to: a glide across keys rewrites it, and it moves on from it */
  #written: number | null = null;
  #group = 0;
  #gesture: string | undefined;
  #pointer: number | null = null;

  constructor(owner: unknown, args: SynthEditorSignature['Args']) {
    super(owner as never, args);
    const around = this.pitchNote ?? 48;
    this.shifted = clampBase(Math.floor(around / 12) * 12, this.octaves);
  }

  setOctaves = (octaves: number): void => {
    // (told while the keyboard is being drawn: the change waits until it has been)
    queueMicrotask(() => {
      if (isDestroying(this) || isDestroyed(this)) return;
      if (octaves !== this.octaves) this.octaves = octaves;
    });
  };

  // --- what the pitch is now -----------------------------------------------------------------------------------

  get hz(): number | null {
    const value = this.args.synth.pitch?.value;
    return typeof value === 'number' && value > 0 ? value : null;
  }

  /** The pitch as a note number, with the fraction: null when there is none. */
  get pitchNote(): number | null {
    if (this.args.synth.playsNote) return this.lastPlayed;
    const hz = this.hz;
    return hz === null ? null : hzToNote(hz);
  }

  /** What the keyboard marks: the pitch. */
  get exact(): number | null {
    return this.pitchNote;
  }

  get nearest(): number | null {
    const exact = this.exact;
    return exact === null ? null : Math.round(exact);
  }

  get cents(): number {
    const exact = this.exact;
    return exact === null ? 0 : Math.round((exact - Math.round(exact)) * 100);
  }

  /** `A4`, `A4 +13 ct`; for a pitch out of the audible range of notes, its Hz only. */
  get readout(): string {
    const nearest = this.nearest;
    if (nearest === null) return this.args.synth.playsNote ? 'No note yet' : '';
    const cents = this.cents;
    const text = `${noteName(nearest)}${cents === 0 ? '' : ` ${cents > 0 ? '+' : '−'}${Math.abs(cents)} ct`}`;
    const hz = this.hz;
    return hz === null || this.args.synth.playsNote
      ? text
      : `${text} · ${hz < 100 ? hz.toFixed(2) : hz.toFixed(1)} Hz`;
  }

  /** The control whose lane the lane switch shows: the one last touched, else the pitch. */
  get laneControl(): ControlView | undefined {
    const pitch = this.args.synth.pitch;
    return aimedControl(
      this.audio,
      this.view,
      this.args.scopeId,
      this.args.synth.nodeId,
      pitch ? [pitch.key] : [],
    );
  }

  get laneOpen(): boolean {
    return this.view.sourceLane(this.args.scopeId) !== null;
  }

  /** Some control of the synth has steps of their own: the steps button is blue. */
  get lanesSet(): boolean {
    return sourceLanes(
      this.audio,
      this.args.scopeId,
      this.args.synth.nodeId,
    ).some((lane) => lane.active);
  }

  showPicture = (): void => {
    this.view.setSourceLane(this.args.scopeId, null);
  };

  /** The steps in the keyboard's place: recording ends (the lane itself is the way to set them there). */
  showLanes = (): void => {
    this.recording = false;
    const control = this.laneControl;
    if (!this.laneOpen && control) {
      this.view.setSourceLane(this.args.scopeId, control.key);
    }
  };

  /** With no keyboard, one lane button: the lane under the controls, or none. */
  toggleLanes = (): void => {
    if (this.laneOpen) this.showPicture();
    else this.showLanes();
  };

  get hasKeyboard(): boolean {
    if (this.args.synth.noise) return false;
    return this.args.synth.pitch !== null || this.args.synth.playsNote;
  }

  /** Steps of the pitch's lane hold values of their own: the keyboard sets the others, and says so. */
  get perStep(): boolean {
    const lane = this.args.synth.pitch?.lane;
    return lane !== undefined && !lane.missing && lane.locked > 0;
  }

  get perStepText(): string | null {
    const lane = this.args.synth.pitch?.lane;
    if (!lane || lane.missing || lane.locked === 0) return null;
    return `${lane.locked} of ${lane.steps} steps hold a pitch of their own: the keys set the others.`;
  }

  // --- record to steps -----------------------------------------------------------------------------------------

  /** The lane of the pitch control, with its values: where recorded notes go. */
  get pitchLane(): LaneView | undefined {
    const pitch = this.args.synth.pitch;
    const lane = pitch?.lane;
    if (!pitch || !lane || lane.missing) return undefined;
    return this.audio
      .lanes(this.args.scopeId, lane.sequence)
      .find((candidate) => candidate.key === pitch.key);
  }

  /** The sequence the pitch's lane follows: its hits are the steps a note is recorded onto. */
  get recordGrid(): StepGridView | undefined {
    const sequence = this.args.synth.pitch?.lane?.sequence;
    return sequence === undefined
      ? undefined
      : this.audio
          .stepGrids(this.args.scopeId)
          .find((grid) => grid.name === sequence);
  }

  /** The keyboard can record into steps: its pitch is a control with a lane, in a sequence the script has. */
  get canRecord(): boolean {
    return (
      !this.args.synth.playsNote &&
      this.pitchLane !== undefined &&
      this.recordGrid !== undefined
    );
  }

  get recordLength(): number {
    return Math.min(
      this.pitchLane?.values.length ?? 0,
      this.recordGrid?.steps.length ?? 0,
    );
  }

  /** The steps a note is recorded onto: the sequence's hits, or every step when it has none. */
  get recordSteps(): number[] {
    const steps = this.recordGrid?.steps ?? [];
    const all = Array.from({ length: this.recordLength }, (_, index) => index);
    if (this.recordAll) return all;
    const hits = all.filter((index) => (steps[index] ?? 0) > 0);
    return hits.length > 0 ? hits : all;
  }

  /** Hits only (the default) or all steps: where a recording goes, and where it moves on to. */
  setRecordAll = (all: boolean): void => {
    this.recordAll = all;
  };

  /** Playing: the hit heard last (at or before the playhead), so a note punches in where it is heard. */
  get punchStep(): number | null {
    const playhead = this.recordGrid?.playhead;
    if (!this.audio.playing || playhead === null || playhead === undefined) {
      return null;
    }
    const steps = this.recordSteps;
    const before = steps.filter((index) => index <= playhead);
    return before.at(-1) ?? steps.at(-1) ?? null;
  }

  /** Where the next key writes: the step heard now while playing, else the cursor. */
  get recordTarget(): number | null {
    if (!this.isRecording) return null;
    const punch = this.punchStep;
    if (punch !== null) return punch;
    // (any step: a press on a rest in the strip aims there; after a note it moves on to the next hit)
    return this.cursor < this.recordLength
      ? this.cursor
      : (this.recordSteps[0] ?? null);
  }

  get recordCells(): RecordCell[] {
    const lane = this.pitchLane;
    const steps = this.recordGrid?.steps ?? [];
    const target = this.recordTarget;
    return Array.from({ length: this.recordLength }, (_, index) => {
      const on = (steps[index] ?? 0) > 0;
      const value = lane?.values[index];
      const note =
        lane?.locked[index] && typeof value === 'number' && value > 0
          ? noteName(Math.round(hzToNote(value)))
          : null;
      return {
        index,
        on,
        alt: isAltBeat(index, this.recordGrid?.step ?? null),
        note,
        target: index === target,
        label: `Step ${index + 1}${on ? '' : ', a rest'}${note ? `, ${note}` : ''}${index === target ? ', next' : ''}`,
      };
    });
  }

  get recordText(): string {
    if (this.punchStep !== null) {
      return this.recordAll
        ? 'Recording: a key writes its note to the step playing.'
        : 'Recording: a key writes its note to the hit playing.';
    }
    const target = this.recordTarget;
    return target === null
      ? ''
      : `Recording: a key writes its note to step ${target + 1}, then moves on to the next ${this.recordAll ? 'step' : 'hit'}. Backspace clears a step.`;
  }

  /** Recording, with the keys showing: the strip of steps is under them. */
  get showStrip(): boolean {
    return this.isRecording;
  }

  /** Recording is on, and can be: the keys are showing (never with the steps in their place). */
  get isRecording(): boolean {
    return this.recording && this.canRecord && !this.laneOpen;
  }

  /** The line under the keyboard: what recording does, else what the steps' own pitches mean. */
  get statusText(): string | null {
    return this.showStrip ? this.recordText : this.perStepText;
  }

  toggleRecording = (): void => {
    this.recording = !this.recording;
    if (this.recording) {
      // (from the first hit, unless the cursor is already on one)
      const steps = this.recordSteps;
      if (!steps.includes(this.cursor)) this.cursor = steps[0] ?? 0;
    }
  };

  /** A press on a step of the strip: the next key writes there. */
  aimStep = (index: number): void => {
    this.cursor = index;
  };

  /** The hit after a step, round to the first. */
  #nextStep(after: number): number {
    const steps = this.recordSteps;
    return steps.find((index) => index > after) ?? steps[0] ?? 0;
  }

  /** Writes a note (or, null, none) to a step of the pitch's lane, as part of the gesture. */
  #write(index: number, midi: number | null): void {
    const pitch = this.args.synth.pitch;
    if (!pitch) return;
    this.audio.setLaneValue(
      this.args.scopeId,
      pitch.key,
      index,
      midi === null ? null : pitchOfNote(this.args.synth, midi),
      this.#gesture,
    );
  }

  /** Backspace while recording: the step goes back to the keyboard's pitch, and the cursor moves on. */
  #clearStep(): void {
    const target = this.recordTarget;
    if (target === null) return;
    this.#gesture = `note-${++this.#group}`;
    this.#write(target, null);
    if (this.punchStep === null) this.cursor = this.#nextStep(target);
    this.#gesture = undefined;
  }

  // --- the keys ------------------------------------------------------------------------------------------------

  get base(): number {
    return clampBase(this.shifted, this.octaves);
  }

  get span(): number {
    return this.octaves * 12;
  }

  /** The keys showing, as the octave control writes it: C2–B3. */
  get range(): string {
    return `${noteName(this.base)}–${noteName(this.base + this.span - 1)}`;
  }

  /** The same, as it is said: C2 to B3. */
  get rangeSaid(): string {
    return `Octave: ${noteName(this.base)} to ${noteName(this.base + this.span - 1)}`;
  }

  get octavesShown(): Octave[] {
    const list: Octave[] = [];
    for (let at = 0; at < this.octaves; at++) {
      const base = this.base + at * 12;
      list.push({
        base,
        white: WHITE.map((semitone) => key(base + semitone)),
        black: BLACK.map((black) => ({
          ...key(base + black.semitone),
          at: black.at,
        })),
      });
    }
    return list;
  }

  get canDown(): boolean {
    return this.base > LOWEST;
  }

  get canUp(): boolean {
    return this.base + 12 + this.span <= HIGHEST + 1;
  }

  shift = (by: number): void => {
    this.shifted = clampBase(this.base + by * 12, this.octaves);
  };

  isCurrent = (midi: number): boolean => this.nearest === midi;

  isDown = (midi: number): boolean => this.down === midi;

  // --- playing and setting -------------------------------------------------------------------------------------

  /** Sets the pitch to a note (when the source has a pitch control) and plays it (audio/notes.ts, which MIDI input uses too). */
  #play(midi: number): void {
    this.down = midi;
    this.lastPlayed = midi;
    this.#held = true;
    // recording: the note goes to a step (the one already written to, while a drag glides on)
    const recording = this.isRecording;
    if (recording) {
      const index = this.#written ?? this.recordTarget;
      if (index !== null) {
        this.#written = index;
        this.#write(index, midi);
      }
    }
    startNote(
      this.audio,
      this.args.scopeId,
      this.args.synth,
      midi,
      this.#gesture,
      () => this.#held,
      !recording,
    );
  }

  #stop(): void {
    this.#held = false;
    this.down = null;
    this.#gesture = undefined;
    // stopped, the next note goes to the next hit (playing, wherever the playhead is then)
    const written = this.#written;
    this.#written = null;
    if (written !== null && this.punchStep === null) {
      this.cursor = this.#nextStep(written);
    }
    endNote(this.audio, this.args.scopeId, this.args.synth);
  }

  #midiAt(event: PointerEvent): number | null {
    const found = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-midi]');
    const midi = found ? Number(found.dataset['midi']) : NaN;
    return Number.isFinite(midi) ? midi : null;
  }

  onPointerDown = (event: PointerEvent): void => {
    if (event.button > 0 || this.#pointer !== null) return;
    const midi = this.#midiAt(event);
    if (midi === null) return;
    event.preventDefault();
    this.#pointer = event.pointerId;
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // (the browser would not capture: moves outside are then not followed)
    }
    (event.currentTarget as HTMLElement).focus({ preventScroll: true });
    this.#gesture = `note-${++this.#group}`;
    this.#play(midi);
  };

  onPointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.#pointer) return;
    const midi = this.#midiAt(event);
    if (midi !== null && midi !== this.down) this.#play(midi);
  };

  onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.#pointer) return;
    this.#pointer = null;
    this.#stop();
  };

  /** Arrows move the pitch a semitone (a step to undo each); Enter and Space play the note held down. */
  onKeyDown = (event: KeyboardEvent): void => {
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      this.isRecording
    ) {
      event.preventDefault();
      this.#clearStep();
      return;
    }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      this.shift(event.key === 'PageUp' ? 1 : -1);
      return;
    }
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? -1
          : 0;
    if (step !== 0) {
      event.preventDefault();
      // (recording leaves the pitch where it is: the arrows go on from the note last played)
      const from = this.isRecording
        ? (this.lastPlayed ?? this.nearest)
        : this.nearest;
      const next = Math.min(
        HIGHEST,
        Math.max(LOWEST, (from ?? 60) + step * (event.shiftKey ? 12 : 1)),
      );
      this.#gesture = `note-${++this.#group}`;
      this.#play(next);
      // a tap of the arrow is a short note
      this.#stop();
      return;
    }
    if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
      event.preventDefault();
      this.#gesture = `note-${++this.#group}`;
      this.#play(this.nearest ?? 60);
    }
  };

  onKeyUp = (event: KeyboardEvent): void => {
    if ((event.key === 'Enter' || event.key === ' ') && this.#held) {
      event.preventDefault();
      this.#stop();
    }
  };

  onBlur = (): void => {
    if (this.#held) this.#stop();
  };

  willDestroy(): void {
    super.willDestroy();
    if (this.#held) this.#stop();
  }

  // --- the rest of the bar --------------------------------------------------------------------------------------

  get several(): boolean {
    return (this.args.others?.length ?? 0) > 1;
  }

  get otherChoices(): { value: string; label: string }[] {
    return (this.args.others ?? []).map((other) => ({
      value: other.key,
      label: other.label,
    }));
  }

  chooseOther = (event: Event): void => {
    this.args.onChoose?.((event.target as HTMLSelectElement).value);
  };

  showInScript = (): void => {
    const line = this.args.synth.line;
    if (line !== undefined) this.view.showInScript(this.args.scopeId, line);
  };

  <template>
    <div class="synth-box">
      <section
        class="synth"
        aria-label="{{@synth.label}} synth"
        data-test-synth={{@synth.nodeId}}
        ...attributes
      >
        <header class="synth__head">
          <h4 class="synth__title">
            <b>{{@synth.label}}</b>
            <span class="synth__type">{{@synth.type}}</span>
            {{#if @synth.byPosition}}
              <span
                class="control-group__hint"
                title="This source has no id in the script, so what is stored for it follows its position in the script."
              >no id</span>
            {{/if}}
          </h4>
          {{#if this.several}}
            <label class="waveform__field waveform__switch">
              <span class="sr-only">Source</span>
              <select
                class="select waveform__select"
                data-test-source-picker
                {{on "change" this.chooseOther}}
                {{selectOptions this.otherChoices @synth.key}}
              ></select>
            </label>
          {{/if}}
          <span class="synth__tools">
            <Hint @label="About the synth editor" data-test-synth-hint>
              <p>The trace is the source’s own output, steadied on a rising zero
                crossing. The keyboard sets the pitch (the same value a
                note-mode slider holds) and plays the note while you hold it:
                drag across keys to glide, or use the arrow keys, and Enter or
                Space to play. The octave changes only with ‹ and ›, or PageDown
                and PageUp on the keyboard. The note sounding is written on the
                trace.</p>
              <p data-test-steps-hint>Steps (beside Keys) shows the pitch on
                every step in the keyboard’s place: drag the bars to make a
                melody. A step with a pitch of its own plays it; the others play
                the keyboard’s.</p>
              <p data-test-record-hint>Rec writes notes into the steps instead:
                each key you press goes to the step outlined in red, then on to
                the next hit of the sequence, or the next step with All steps
                (press a step in the strip to aim elsewhere; Backspace clears
                one). While the sequence plays, a key goes to the step being
                heard. The keyboard’s own pitch is left as it is, and Rec is
                only there with the keys showing.</p>
              <p>Its controls are dials over the processors: the ones the script
                declares for this source,
                <code>slider('#osc', 'detune')</code>, or
                <code>controls()</code>
                for all of them.</p>
            </Hint>
            {{#if @synth.line}}
              <button
                type="button"
                class="btn btn--s btn--ghost btn--on-yellow"
                aria-label="Show this synth in the script"
                title="Show in script"
                data-test-show-in-script
                {{on "click" this.showInScript}}
              ><Icon @name="code" /></button>
            {{/if}}
          </span>
        </header>

        {{#unless @synth.noise}}
          <div class="synth__main">
            {{#if this.hasKeyboard}}
              <div class="synth__keys" data-test-synth-keyboard>
                {{! the keyboard's tools, in groups: what is shown, which octave, recording }}
                <div class="synth__keybar">
                  {{#if this.laneControl}}
                    <LaneSwitch
                      class="synth__lane-switch"
                      @picture="Keys"
                      @icon="keys"
                      @lanesWord="Steps"
                      @words={{true}}
                      @control={{this.laneControl}}
                      @open={{this.laneOpen}}
                      @active={{this.lanesSet}}
                      @onPicture={{this.showPicture}}
                      @onLanes={{this.showLanes}}
                    />
                  {{/if}}
                  {{! (only the keys use these: with the steps in their place, they are not shown) }}
                  {{#unless this.laneOpen}}
                    <div
                      class="synth__octave"
                      role="group"
                      aria-label={{this.rangeSaid}}
                      data-test-octave
                    >
                      <button
                        type="button"
                        class="synth__octave-step"
                        aria-label="Octave down"
                        title="Octave down (PageDown)"
                        disabled={{if this.canDown false true}}
                        data-test-octave-down
                        {{on "click" (fn this.shift -1)}}
                      >‹</button>
                      <span
                        class="synth__range"
                        data-test-key-range
                      >{{this.range}}</span>
                      <button
                        type="button"
                        class="synth__octave-step"
                        aria-label="Octave up"
                        title="Octave up (PageUp)"
                        disabled={{if this.canUp false true}}
                        data-test-octave-up
                        {{on "click" (fn this.shift 1)}}
                      >›</button>
                    </div>
                    {{#if this.canRecord}}
                      <button
                        type="button"
                        class="btn btn--s btn--on-yellow synth__record"
                        title="Record notes to steps"
                        aria-pressed={{if this.recording "true" "false"}}
                        data-test-record-steps
                        {{on "click" this.toggleRecording}}
                      ><Icon @name="record" /><span>Rec</span></button>
                    {{/if}}
                  {{/unless}}
                </div>
                <div class="synth__keyboard">
                  {{! template-lint-disable no-pointer-down-event-binding no-invalid-interactive }}
                  {{! a note starts when the pointer goes down, and follows it across the keys until it comes up }}
                  <div
                    class="piano"
                    role="slider"
                    tabindex="0"
                    aria-label="{{@synth.label}} pitch"
                    aria-orientation="horizontal"
                    aria-valuemin="{{LOWEST}}"
                    aria-valuemax="{{HIGHEST}}"
                    aria-valuenow={{this.nearest}}
                    aria-valuetext={{this.readout}}
                    data-test-piano
                    {{measure this.setOctaves}}
                    {{on "pointerdown" this.onPointerDown}}
                    {{on "pointermove" this.onPointerMove}}
                    {{on "pointerup" this.onPointerUp}}
                    {{on "pointercancel" this.onPointerUp}}
                    {{on "keydown" this.onKeyDown}}
                    {{on "keyup" this.onKeyUp}}
                    {{on "blur" this.onBlur}}
                  >
                    {{#each this.octavesShown key="base" as |octave|}}
                      <div class="piano__octave">
                        {{#each octave.white key="midi" as |white|}}
                          <span
                            class="piano__key piano__key--white"
                            data-midi={{white.midi}}
                            data-note={{white.name}}
                            data-current={{if
                              (this.isCurrent white.midi)
                              "true"
                            }}
                            data-down={{if (this.isDown white.midi) "true"}}
                            data-test-key={{white.name}}
                          >{{#if white.label}}<span
                                class="piano__label"
                              >{{white.label}}</span>{{/if}}</span>
                        {{/each}}
                        {{#each octave.black key="midi" as |black|}}
                          <span
                            class="piano__key piano__key--black piano__key--after-{{black.at}}"
                            data-midi={{black.midi}}
                            data-note={{black.name}}
                            data-current={{if
                              (this.isCurrent black.midi)
                              "true"
                            }}
                            data-down={{if (this.isDown black.midi) "true"}}
                            data-test-key={{black.name}}
                          ></span>
                        {{/each}}
                      </div>
                    {{/each}}
                  </div>
                  {{! the one multislider open over the source: in the keyboard's place }}
                  <SourceLane @scopeId={{@scopeId}} @nodeId={{@synth.nodeId}} />
                </div>
                {{#if this.showStrip}}
                  {{! where a recording goes: the sequence's hits (the default), or every step in turn }}
                  <div
                    class="synth__rec-onto"
                    role="group"
                    aria-label="Record onto"
                    data-test-record-onto
                  >
                    <button
                      type="button"
                      class="synth__rec-choice"
                      aria-pressed={{if this.recordAll "false" "true"}}
                      data-test-record-onto-hits
                      {{on "click" (fn this.setRecordAll false)}}
                    >Hits only</button>
                    <button
                      type="button"
                      class="synth__rec-choice"
                      aria-pressed={{if this.recordAll "true" "false"}}
                      data-test-record-onto-all
                      {{on "click" (fn this.setRecordAll true)}}
                    >All steps</button>
                  </div>
                  {{#if this.canRecord}}
                    {{! the sequence's steps: a hit is filled, a step with a note of its own names it, the next is outlined }}
                    <div
                      class="synth__rec-steps"
                      role="group"
                      aria-label="Steps to record into"
                      data-test-record-strip
                    >
                      {{#each this.recordCells key="index" as |cell|}}
                        <button
                          type="button"
                          class="synth__rec-step"
                          aria-label={{cell.label}}
                          data-on={{if cell.on "true"}}
                          data-alt={{if cell.alt "true"}}
                          data-target={{if cell.target "true"}}
                          data-test-record-step={{cell.index}}
                          {{on "click" (fn this.aimStep cell.index)}}
                        >{{cell.note}}</button>
                      {{/each}}
                    </div>
                  {{/if}}
                {{/if}}
                <p
                  class="synth__status"
                  role="status"
                  data-test-pitch-status
                >{{this.statusText}}</p>
              </div>
            {{else}}
              <p class="synth__status" role="status" data-test-no-pitch>This
                source has no pitch to set.</p>
            {{/if}}
          </div>
        {{/unless}}

        <div class="synth__side">
          {{#if @synth.noise}}
            {{! a noise source has a picture, not an editor: nothing here is drawn per frame }}
            <div class="synth__noise" data-test-synth-noise>
              <svg
                class="synth__noise-bars"
                viewBox="0 0 96 24"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {{#each NOISE_BARS as |bar|}}
                  <rect x={{bar.x}} y={{bar.y}} width="1.5" height={{bar.h}} />
                {{/each}}
              </svg>
              <span class="synth__noise-word">noise</span>
            </div>
          {{else}}
            <div class="synth__scope" data-test-synth-scope>
              <canvas
                class="synth__canvas"
                role="img"
                aria-label="{{@synth.label}} waveform, live"
                {{showScope this.scope @scopeId @synth.nodeId}}
              ></canvas>
              {{! what is sounding: the pitch, on the picture of it }}
              {{#if this.hasKeyboard}}
                <output
                  class="synth__readout"
                  aria-live="off"
                  title={{this.readout}}
                  data-test-pitch-readout
                >{{this.readout}}</output>
              {{/if}}
            </div>
          {{/if}}
          {{#unless this.hasKeyboard}}
            {{! (no keyboard to lay it over: under the controls, shown by a lane button of its own) }}
            {{#if this.laneControl}}
              <LaneButton
                class="synth__lane-button"
                @control={{this.laneControl}}
                @pressed={{this.laneOpen}}
                @active={{this.lanesSet}}
                @onToggle={{this.toggleLanes}}
              />
            {{/if}}
            <SourceLane
              class="source-lane--inline"
              @scopeId={{@scopeId}}
              @nodeId={{@synth.nodeId}}
            />
          {{/unless}}
        </div>
      </section>
    </div>
  </template>
}

/** The lowest C a keyboard of this many octaves may start on, so that it stays inside C0 to B8. */
function clampBase(base: number, octaves: number): number {
  return Math.min(HIGHEST + 1 - octaves * 12, Math.max(LOWEST, base));
}
