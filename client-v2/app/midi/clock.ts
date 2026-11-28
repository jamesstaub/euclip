/**
 * MIDI clock: what Euclip sends (Start, Stop, 24 pulses per quarter note) and how it follows one. The two
 * halves know nothing of the browser: the sender is given the transport, the audio context and the port,
 * and the follower is given the times the pulses arrived at, so both are tested with stand-ins.
 *
 * Following is tempo-follow, not phase lock: Euclip's transport keeps its own clock and its tempo is
 * set to what the pulses measure. A start is a start; the two clocks are not nudged into step, and a
 * long way from one another they stay apart by however far the Start was from the first step. There is
 * no PLL here, on purpose.
 */
import { BPM_MAX, BPM_MIN } from 'client-v2/project/operations';

export const CLOCK_START = 0xfa;
export const CLOCK_CONTINUE = 0xfb;
export const CLOCK_TICK = 0xf8;
export const CLOCK_STOP = 0xfc;
export const PULSES_PER_BEAT = 24;

export type ClockMode = 'off' | 'send' | 'follow';

// --- Sending ---------------------------------------------------------------------------------------

/** How far ahead of now pulses are handed to the port, in ms. The port holds them until their time. */
export const SEND_AHEAD_MS = 120;
/** How often the sender looks for pulses that are due to be handed over, in ms. */
export const SEND_EVERY_MS = 25;

/** What the sender needs of the engine's transport. */
export interface ClockTransport {
  readonly state: string;
  /** audio-clock time of a position in beats, at the tempo now */
  toAudioTime(beats: number): number;
  toBeats(audioTime: number): number;
  on(
    event: 'start' | 'stop',
    listener: (event: { time: number; beat: number }) => void,
  ): () => void;
}

/** What it needs of the audio context. */
export interface ClockContext {
  currentTime: number;
  getOutputTimestamp?(): { contextTime?: number; performanceTime?: number };
}

export interface ClockOutput {
  send(data: number[], timestamp?: number): void;
}

/**
 * The pairing of the audio clock with `performance.now()` is read afresh each time, and each reading
 * is a little different (the two clocks are read at different moments, and a suspended context has no
 * pairing at all, so `now()` stands in for it and has moved on by each tick). A pulse stamped from each
 * reading would wander by that much from its neighbours, so the pairing in use is only replaced when a
 * reading is further from it than this (ms): real drift of the two clocks, not noise.
 */
export const OFFSET_SLACK_MS = 1;

export interface SenderDeps {
  transport: ClockTransport;
  context: ClockContext;
  /** the port now chosen (null: none, or it is gone) */
  output: () => ClockOutput | null;
  /** `performance.now()`, in ms */
  now: () => number;
}

/**
 * Sends Start when the transport starts, Stop when it stops, and a pulse every 1/24 beat on the audio
 * clock's timeline. A pulse's time comes from the transport (`toAudioTime`), so it follows tempo changes
 * and is never timed by a timer: a timer only decides how soon to hand the next few pulses to the port,
 * which stamps each with the `performance.now()` time it is to go out at (Web MIDI `send(data, time)`).
 * The audio time is turned into that time through `getOutputTimestamp()`: the pair of times of what is
 * being heard now, so the output latency is in it.
 */
export class ClockSender {
  #next = 0;
  #running = false;
  #offset: number | undefined;
  #offs: (() => void)[] = [];
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(private deps: SenderDeps) {}

  /** Starts listening to the transport (and, if it is already playing, sends pulses from the next one). */
  attach(): void {
    if (this.#offs.length > 0) return;
    const { transport } = this.deps;
    this.#offs.push(
      transport.on('start', (event) => {
        this.#begin(event.beat, true, event.time);
      }),
      transport.on('stop', () => this.#end()),
    );
    if (transport.state === 'started') {
      const beats = transport.toBeats(this.deps.context.currentTime);
      this.#begin(beats, false, this.deps.context.currentTime);
    }
  }

  detach(): void {
    for (const off of this.#offs) off();
    this.#offs = [];
    this.#end(false);
  }

  /** Hands over every pulse due within the look-ahead. The timer calls it; tests call it with their clock. */
  tick(): void {
    if (!this.#running) return;
    const output = this.deps.output();
    if (!output) return;
    const horizon = this.deps.now() + SEND_AHEAD_MS;
    for (let guard = 0; guard < 64; guard++) {
      const at = this.#stamp(
        this.deps.transport.toAudioTime(this.#next / PULSES_PER_BEAT),
      );
      if (at > horizon) return;
      output.send([CLOCK_TICK], at);
      this.#next++;
    }
  }

  /** An audio-context time as a `performance.now()` time. */
  #stamp(audioTime: number): number {
    const { context, now } = this.deps;
    const stamp = context.getOutputTimestamp?.();
    const reading =
      stamp?.contextTime !== undefined &&
      stamp.performanceTime !== undefined &&
      stamp.performanceTime > 0
        ? stamp.performanceTime - stamp.contextTime * 1000
        : now() - context.currentTime * 1000;
    if (
      this.#offset === undefined ||
      Math.abs(reading - this.#offset) > OFFSET_SLACK_MS
    ) {
      this.#offset = reading;
    }
    return audioTime * 1000 + this.#offset;
  }

  #begin(beat: number, announce: boolean, time: number): void {
    this.#next = Math.ceil(beat * PULSES_PER_BEAT - 1e-6);
    this.#running = true;
    if (announce) {
      this.deps.output()?.send([CLOCK_START], this.#stamp(time));
    }
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.tick(), SEND_EVERY_MS);
    this.tick();
  }

  #end(announce = true): void {
    if (this.#running && announce) this.deps.output()?.send([CLOCK_STOP]);
    this.#running = false;
    clearInterval(this.#timer);
    this.#timer = undefined;
  }
}

// --- Following -------------------------------------------------------------------------------------

/** The tempo is only written when it is this far (bpm) from the one in force: it is a whole number. */
export const FOLLOW_STEP_BPM = 0.75;
/** A gap longer than this between pulses (ms) is a stopped clock: the measure starts again. */
export const FOLLOW_GAP_MS = 1000;
/** The fewest pulses (a quarter of a beat) before a tempo is read, and the most the average spans (a beat). */
const MIN_SPAN = 6;
const MAX_SPAN = PULSES_PER_BEAT;
/** A pulse sooner than this fraction of the gap it should come after is a burst; later than this many gaps, a stall. */
const EARLY = 0.4;
const LATE = 2.5;
/** After this many early pulses in a row the tempo has really changed, and the new one is taken. */
const MAX_EARLY = 8;

/**
 * Reads the tempo out of the times clock pulses arrived at (`event.timeStamp`, ms): the span of the last
 * beat's worth of pulses, so one late pulse moves it by 1/24 of its lateness. Answers null until there
 * is enough, and for what cannot be a tempo (outside the app's range, or time that did not move).
 */
export class ClockEstimator {
  #times: number[] = [];
  #early = 0;

  reset(): void {
    this.#times = [];
    this.#early = 0;
  }

  pulse(time: number): number | null {
    const last = this.#times[this.#times.length - 1];
    if (last !== undefined) {
      const gap = time - last;
      if (!(gap > 0) || gap > FOLLOW_GAP_MS) {
        this.reset();
      } else if (this.#times.length > MIN_SPAN) {
        const expected = (last - this.#times[0]!) / (this.#times.length - 1);
        if (gap > expected * LATE) {
          // a stall, or pulses lost: the measure starts again
          this.reset();
        } else if (gap < expected * EARLY) {
          // a burst (a few pulses in no time): not counted, so it does not pull the tempo along; a
          // stream that stays that fast is a new tempo, measured from the start
          if (++this.#early <= MAX_EARLY) return null;
          this.reset();
        } else {
          this.#early = 0;
        }
      }
    }
    const times = this.#times;
    times.push(time);
    if (times.length > MAX_SPAN + 1) times.shift();
    const pulses = times.length - 1;
    if (pulses < MIN_SPAN) return null;
    const span = time - times[0]!;
    const bpm = (60000 * pulses) / (PULSES_PER_BEAT * span);
    return Number.isFinite(bpm) && bpm >= BPM_MIN && bpm <= BPM_MAX
      ? bpm
      : null;
  }
}

/** Whether a measured tempo is far enough from the one in force to be written. */
export function worthWriting(measured: number, current: number): boolean {
  return Math.abs(measured - current) >= FOLLOW_STEP_BPM;
}
