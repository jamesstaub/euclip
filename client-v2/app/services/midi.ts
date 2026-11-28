import Service, { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { isTesting, macroCondition } from '@embroider/macros';
import {
  isRealTime,
  parseMidi,
  type MidiMessage,
} from 'client-v2/midi/messages';
import type ViewService from 'client-v2/services/view';

/** What the service needs of a MIDI input port (a `MIDIInput`; tests put a stand-in). */
export interface MidiInputLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state?: string;
  onmidimessage:
    | ((event: { data?: ArrayLike<number> | null; timeStamp?: number }) => void)
    | null;
}

/** What it needs of a MIDI output port (a `MIDIOutput`). */
export interface MidiOutputLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state?: string;
  send(data: number[], timestamp?: number): void;
  /** drops what was sent for later (not every browser has it) */
  clear?(): void;
}

/** What it needs of `MIDIAccess`. */
export interface MidiAccessLike {
  inputs: { values(): Iterable<MidiInputLike> };
  /** outputs come with the same access (no sysex needed) */
  outputs?: { values(): Iterable<MidiOutputLike> };
  onstatechange: ((event: unknown) => void) | null;
}

/**
 * `idle`: not asked yet (nothing is asked until the panel opens or a Learn starts). `unavailable`: the
 * browser has no Web MIDI (Safari, iOS: found by testing for the API, never by sniffing the browser).
 * `denied`: it was asked and refused, or could not start.
 */
export type MidiStatus =
  'idle' | 'requesting' | 'ready' | 'unavailable' | 'denied';

/** One input as the panel lists it. */
export interface MidiInputInfo {
  id: string;
  name: string;
  manufacturer: string;
  /** what its settings are remembered by: the device's name and manufacturer */
  key: string;
}

/** The setting of a device is kept by its name and its manufacturer (the id changes between sessions). */
export function portKey(name: string, manufacturer: string): string {
  return `${name}\u0000${manufacturer}`;
}

/** One output as the panel lists it. */
export type MidiOutputInfo = MidiInputInfo;

/** A real-time byte (clock, start, continue, stop) and when it arrived (ms, as `performance.now()`). */
export type RealTimeListener = (status: number, time: number) => void;

type Listener = (message: MidiMessage, inputId: string) => void;

async function realPermission(): Promise<string | null> {
  if (typeof navigator === 'undefined' || !navigator.permissions) return null;
  try {
    const status = await navigator.permissions.query({
      name: 'midi',
    });
    return status.state;
  } catch {
    return null;
  }
}

function realRequest(): (() => Promise<MidiAccessLike>) | null {
  return typeof navigator !== 'undefined' &&
    typeof navigator.requestMIDIAccess === 'function'
    ? () =>
        navigator.requestMIDIAccess({
          sysex: false,
        }) as unknown as Promise<MidiAccessLike>
    : null;
}

/**
 * Web MIDI, wrapped: access is asked for once, when the person first opens the MIDI panel or starts a
 * Learn (never on load), inputs come and go while it is open, and what arrives is parsed
 * (midi/messages.ts) and handed to whoever listens, after the input's own settings (on or off, one
 * channel or all) have been applied. Outputs (for the clock to be sent to) come with the same access; no
 * sysex. The real-time bytes (clock, start, stop) are parsed by nobody and heard only by `onRealTime`
 * listeners (`midi-clock`), which are asked for the one input they follow; they are never mapped or learned.
 *
 * Every message of every input also tells the activity listeners, with no tracked state: the panel's
 * marks are drawn by hand, one frame at a time.
 */
export default class MidiService extends Service {
  @service declare view: ViewService;

  /**
   * How access is asked for; null where there is no Web MIDI. Tests replace it (the app's tests never
   * reach the real API, so no prompt can open).
   */
  requestAccess: (() => Promise<MidiAccessLike>) | null = macroCondition(
    isTesting(),
  )
    ? null
    : realRequest();

  /**
   * The browser's permission for MIDI: 'granted', 'prompt', 'denied', or null where it cannot be asked
   * (no Permissions API, or one that does not know MIDI). Tests replace it.
   */
  permission: () => Promise<string | null> = macroCondition(isTesting())
    ? () => Promise.resolve(null)
    : realPermission;

  @tracked private asked: 'idle' | 'requesting' | 'ready' | 'denied' = 'idle';
  /** the inputs present now, in the order the browser lists them */
  @tracked inputs: readonly MidiInputInfo[] = [];
  /** the outputs present now */
  @tracked outputs: readonly MidiOutputInfo[] = [];

  #access: MidiAccessLike | undefined;
  #attached = new Map<string, MidiInputLike>();
  #listeners = new Set<Listener>();
  #realTime = new Set<RealTimeListener>();
  /** the input real-time bytes are heard from (its port key), asked as each arrives; null: from none */
  realTimeFrom: () => string | null = () => null;
  #activity = new Set<(inputId: string) => void>();
  #pending: Promise<void> | undefined;
  #outputs = new Map<string, MidiOutputLike>();

  get status(): MidiStatus {
    return this.requestAccess === null && this.asked === 'idle'
      ? 'unavailable'
      : this.asked;
  }

  /** MIDI could work: not known to be missing or refused. */
  get usable(): boolean {
    const status = this.status;
    return status !== 'unavailable' && status !== 'denied';
  }

  /**
   * On load, or when a project with mappings opens: if the person has used MIDI here before (or the
   * project has mappings) and the browser already allows it, go live. Looks at the permission only:
   * in any other state (prompt, denied, unknown) nothing is asked, so no prompt can open.
   */
  async reconnect(wanted: boolean): Promise<void> {
    if (this.asked !== 'idle' || !this.requestAccess) return;
    if (!wanted && !this.view.midiOpened) return;
    let state: string | null = null;
    try {
      state = await this.permission();
    } catch {
      state = null;
    }
    if (state === 'granted') await this.#ask();
  }

  /** Asks for access, once (the person opened the panel or started a Learn). Never rejects. */
  request(): Promise<void> {
    this.view.markMidiOpened();
    return this.#ask();
  }

  #ask(): Promise<void> {
    if (this.asked === 'ready' || this.status === 'unavailable') {
      return Promise.resolve();
    }
    if (this.#pending) return this.#pending;
    const ask = this.requestAccess;
    if (!ask) return Promise.resolve();
    this.asked = 'requesting';
    this.#pending = ask().then(
      (access) => {
        this.#access = access;
        access.onstatechange = () => this.#refresh();
        this.asked = 'ready';
        this.#refresh();
      },
      () => {
        this.asked = 'denied';
        this.#pending = undefined;
      },
    );
    return this.#pending;
  }

  /** Hears every message that passes its input's settings. Returns the way to stop. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Hears the clock's bytes of the one input `realTimeFrom` names. Returns the way to stop. */
  onRealTime(listener: RealTimeListener): () => void {
    this.#realTime.add(listener);
    return () => this.#realTime.delete(listener);
  }

  /** Sends bytes to an output, at a `performance.now()` time (or now). False where there is no such port. */
  send(outputId: string, data: number[], timestamp?: number): boolean {
    const output = this.#outputs.get(outputId);
    if (!output) return false;
    try {
      output.send(data, timestamp);
    } catch {
      return false;
    }
    return true;
  }

  /** Drops the bytes handed to an output for a later time, where the browser can. */
  clear(outputId: string): void {
    try {
      this.#outputs.get(outputId)?.clear?.();
    } catch {
      // (nothing to drop)
    }
  }

  /** Hears that an input sent something (whatever its settings say), for a mark to blink. */
  onActivity(listener: (inputId: string) => void): () => void {
    this.#activity.add(listener);
    return () => this.#activity.delete(listener);
  }

  willDestroy(): void {
    super.willDestroy();
    for (const input of this.#attached.values()) input.onmidimessage = null;
    this.#attached.clear();
    if (this.#access) this.#access.onstatechange = null;
  }

  /** The inputs there are now: new ones are listened to, ones that went are let go. */
  #refresh(): void {
    const access = this.#access;
    if (!access) return;
    const present = new Map<string, MidiInputLike>();
    for (const input of access.inputs.values()) {
      if (input.state !== 'disconnected') present.set(input.id, input);
    }
    const outputs = new Map<string, MidiOutputLike>();
    const outputList: MidiOutputInfo[] = [];
    for (const output of access.outputs?.values() ?? []) {
      if (output.state === 'disconnected') continue;
      outputs.set(output.id, output);
      const name = output.name ?? output.id;
      const manufacturer = output.manufacturer ?? '';
      outputList.push({
        id: output.id,
        name,
        manufacturer,
        key: portKey(name, manufacturer),
      });
    }
    this.#outputs = outputs;
    if (
      outputList.length !== this.outputs.length ||
      outputList.some((item, at) => item.id !== this.outputs[at]?.id)
    ) {
      this.outputs = outputList;
    }
    for (const [id, input] of this.#attached) {
      if (present.get(id) !== input) {
        input.onmidimessage = null;
        this.#attached.delete(id);
      }
    }
    const list: MidiInputInfo[] = [];
    for (const [id, input] of present) {
      const name = input.name ?? id;
      const manufacturer = input.manufacturer ?? '';
      list.push({ id, name, manufacturer, key: portKey(name, manufacturer) });
      if (!this.#attached.has(id)) {
        this.#attached.set(id, input);
        input.onmidimessage = (event) =>
          this.#message(id, event.data, event.timeStamp);
      }
    }
    const same =
      list.length === this.inputs.length &&
      list.every((item, at) => item.id === this.inputs[at]?.id);
    if (!same) this.inputs = list;
  }

  #clockByte(inputId: string, status: number, timeStamp: number): void {
    const wanted = this.realTimeFrom();
    if (wanted === null) return;
    const info = this.inputs.find((candidate) => candidate.id === inputId);
    if (info?.key !== wanted) return;
    for (const listener of this.#realTime) listener(status, timeStamp);
  }

  #message(
    inputId: string,
    data: ArrayLike<number> | null | undefined,
    timeStamp = 0,
  ): void {
    if (!data) return;
    if (isRealTime(data)) {
      // (24 a beat: one test and out unless a clock is being followed, and no blink, no parsing)
      if (this.#realTime.size > 0)
        this.#clockByte(inputId, data[0]!, timeStamp);
      return;
    }
    for (const listener of this.#activity) listener(inputId);
    const info = this.inputs.find((candidate) => candidate.id === inputId);
    if (!info) return;
    const setting = this.view.midiPort(info.key);
    if (!setting.on) return;
    const message = parseMidi(data);
    if (!message) return;
    if (setting.channel !== 0 && message.channel !== setting.channel) return;
    for (const listener of this.#listeners) listener(message, inputId);
  }
}

declare module '@ember/service' {
  interface Registry {
    midi: MidiService;
  }
}
