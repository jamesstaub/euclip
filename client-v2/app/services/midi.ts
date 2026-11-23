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
  onmidimessage: ((event: { data?: ArrayLike<number> | null }) => void) | null;
}

/** What it needs of `MIDIAccess`. */
export interface MidiAccessLike {
  inputs: { values(): Iterable<MidiInputLike> };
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
 * channel or all) have been applied. No output, no clock, no sysex.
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

  #access: MidiAccessLike | undefined;
  #attached = new Map<string, MidiInputLike>();
  #listeners = new Set<Listener>();
  #activity = new Set<(inputId: string) => void>();
  #pending: Promise<void> | undefined;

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
        input.onmidimessage = (event) => this.#message(id, event.data);
      }
    }
    const same =
      list.length === this.inputs.length &&
      list.every((item, at) => item.id === this.inputs[at]?.id);
    if (!same) this.inputs = list;
  }

  #message(inputId: string, data: ArrayLike<number> | null | undefined): void {
    if (!data || isRealTime(data)) return;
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
