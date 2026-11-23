import { TAP_NAME, TAP_SOURCE } from 'client-v2/audio/recording/tap-source';

/** The longest take, in seconds. At the cap a take ends as if it had been stopped by hand. */
export const MAX_TAKE_SECONDS = 10 * 60;

/** What the recorder needs of a tap: the real one below, or a stand-in in tests. */
export interface Tap {
  readonly sampleRate: number;
  /** the longest take, in frames */
  readonly maxFrames: number;
  /** the audio clock, as the tap's starts are timed by it */
  now(): number;
  /** a take begins on the sample at this audio time */
  startAt(time: number): void;
  /** the take ends now (or, if it has not begun, never begins) */
  stop(): void;
  /** both channels of the next stretch of the take, as they arrive */
  onChunk:
    | ((left: Float32Array, right: Float32Array, startFrame: number) => void)
    | null;
  /** the take is over: stopped, or at the cap */
  onEnd: ((capped: boolean) => void) | null;
}

const loads = new WeakMap<BaseAudioContext, Promise<void>>();

/** Loads the processor into a context (once per context). */
export function loadTap(context: BaseAudioContext): Promise<void> {
  let loading = loads.get(context);
  if (!loading) {
    const worklet = context.audioWorklet as AudioWorklet | undefined;
    if (!worklet) return Promise.reject(new Error('no AudioWorklet'));
    const url = URL.createObjectURL(
      new Blob([TAP_SOURCE], { type: 'text/javascript' }),
    );
    loading = worklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    loads.set(context, loading);
  }
  return loading;
}

/** Gate changes are named a quarter of a sample early, so that a time a hair past its sample still lands on it. */
const early = (time: number, rate: number): number =>
  Math.max(0, (Math.round(time * rate) - 0.25) / rate);

/**
 * The tap: an AudioWorklet node fed a copy of `source`, and nothing else. `source` is connected to it
 * as a second destination (what `source` already feeds is not touched), and the node's own output is
 * connected, silent, to the context's destination only so that the browser keeps running it.
 */
export class CaptureTap implements Tap {
  onChunk: Tap['onChunk'] = null;
  onEnd: Tap['onEnd'] = null;
  readonly sampleRate: number;
  readonly maxFrames: number;

  readonly #node: AudioWorkletNode;
  readonly #gate: AudioParam;
  readonly #keepAlive: GainNode;
  readonly #context: BaseAudioContext;
  readonly #source: AudioNode;

  static async create(
    context: BaseAudioContext,
    source: AudioNode,
    options: { maxSeconds?: number; chunkFrames?: number } = {},
  ): Promise<CaptureTap> {
    await loadTap(context);
    return new CaptureTap(context, source, options);
  }

  private constructor(
    context: BaseAudioContext,
    source: AudioNode,
    options: { maxSeconds?: number; chunkFrames?: number },
  ) {
    this.#context = context;
    this.#source = source;
    this.sampleRate = context.sampleRate;
    this.maxFrames = Math.round(
      (options.maxSeconds ?? MAX_TAKE_SECONDS) * context.sampleRate,
    );
    this.#node = new AudioWorkletNode(context, TAP_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      processorOptions: {
        chunkFrames: options.chunkFrames ?? 16384,
        maxFrames: this.maxFrames,
      },
    });
    this.#gate = this.#node.parameters.get('record')!;
    this.#node.port.onmessage = (event: MessageEvent) => this.#heard(event);
    source.connect(this.#node);
    this.#keepAlive = new GainNode(context, { gain: 0 });
    this.#node.connect(this.#keepAlive).connect(context.destination);
  }

  now(): number {
    return this.#context.currentTime;
  }

  startAt(time: number): void {
    this.#gate.cancelScheduledValues(0);
    // (a dip first, so a gate that is still high from the last take rises again)
    const at = early(Math.max(time, this.now()), this.sampleRate);
    this.#gate.setValueAtTime(0, Math.max(0, at - 1 / this.sampleRate));
    this.#gate.setValueAtTime(1, at);
  }

  stop(): void {
    this.stopAt(this.now());
  }

  /** The take ends on the sample at this audio time (an offline render has no "now" to stop at). */
  stopAt(time: number): void {
    this.#gate.cancelScheduledValues(time);
    this.#gate.setValueAtTime(
      0,
      early(Math.max(time, this.now()), this.sampleRate),
    );
  }

  dispose(): void {
    this.stop();
    this.#node.port.onmessage = null;
    try {
      this.#source.disconnect(this.#node);
    } catch {
      // (already apart)
    }
    this.#node.disconnect();
    this.#keepAlive.disconnect();
  }

  #heard(event: MessageEvent): void {
    const data = event.data as {
      left: ArrayBuffer | null;
      right: ArrayBuffer | null;
      frames: number;
      startFrame: number;
      last: boolean;
      capped: boolean;
    };
    if (data.left && data.right && data.frames > 0) {
      this.onChunk?.(
        new Float32Array(data.left, 0, data.frames),
        new Float32Array(data.right, 0, data.frames),
        data.startFrame,
      );
    }
    if (data.last) this.onEnd?.(data.capped);
  }
}
