import type { MidiAccessLike, MidiInputLike } from 'client-v2/services/midi';

/** A stand-in MIDIInput: `send` is the device speaking. */
export class FakeInput implements MidiInputLike {
  state = 'connected';
  onmidimessage: MidiInputLike['onmidimessage'] = null;
  constructor(
    public id: string,
    public name: string,
    public manufacturer = 'Acme',
  ) {}

  send(...bytes: number[]): void {
    this.onmidimessage?.({ data: Uint8Array.from(bytes) });
  }
}

/** A stand-in MIDIAccess whose inputs can come and go. */
export class FakeAccess implements MidiAccessLike {
  map = new Map<string, FakeInput>();
  onstatechange: ((event: unknown) => void) | null = null;
  inputs = { values: () => this.map.values() };

  constructor(...inputs: FakeInput[]) {
    for (const input of inputs) this.map.set(input.id, input);
  }

  plug(input: FakeInput): void {
    input.state = 'connected';
    this.map.set(input.id, input);
    this.onstatechange?.({ port: input });
  }

  unplug(input: FakeInput): void {
    input.state = 'disconnected';
    this.map.delete(input.id);
    this.onstatechange?.({ port: input });
  }
}

export const CC = (channel: number, controller: number, value: number) => [
  0xb0 | (channel - 1),
  controller,
  value,
];
export const NOTE_ON = (channel: number, note: number, velocity = 100) => [
  0x90 | (channel - 1),
  note,
  velocity,
];
export const NOTE_OFF = (channel: number, note: number) => [
  0x80 | (channel - 1),
  note,
  0,
];
export const PROGRAM = (channel: number, program: number) => [
  0xc0 | (channel - 1),
  program,
];
