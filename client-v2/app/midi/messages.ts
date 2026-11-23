/**
 * MIDI messages as the app understands them: a pure parser over the bytes Web MIDI hands over. Nothing
 * here touches the browser, so it is tested with plain arrays.
 *
 * Understood: note on and off (a note on with velocity 0 is a note off), control change and program
 * change. Pitch bend, aftertouch, system and real-time messages are ignored for now (null).
 */

export type MidiMessage =
  | { kind: 'noteOn'; channel: number; note: number; velocity: number }
  | { kind: 'noteOff'; channel: number; note: number; velocity: number }
  | { kind: 'cc'; channel: number; controller: number; value: number }
  | { kind: 'program'; channel: number; program: number };

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const PROGRAM_CHANGE = 0xc0;

/** The status bytes from here up are system messages (clock, start, stop...): never channel messages. */
const SYSTEM = 0xf0;

/** Channels are counted from 1, as they are on a controller's display. */
export function parseMidi(data: ArrayLike<number>): MidiMessage | null {
  const status = data[0];
  if (status === undefined || status < 0x80 || status >= SYSTEM) return null;
  const channel = (status & 0x0f) + 1;
  const first = data[1];
  const second = data[2];
  switch (status & 0xf0) {
    case NOTE_ON:
    case NOTE_OFF: {
      if (first === undefined || second === undefined) return null;
      const off = (status & 0xf0) === NOTE_OFF || second === 0;
      return {
        kind: off ? 'noteOff' : 'noteOn',
        channel,
        note: first & 0x7f,
        velocity: second & 0x7f,
      };
    }
    case CONTROL_CHANGE:
      if (first === undefined || second === undefined) return null;
      return {
        kind: 'cc',
        channel,
        controller: first & 0x7f,
        value: second & 0x7f,
      };
    case PROGRAM_CHANGE:
      if (first === undefined) return null;
      return { kind: 'program', channel, program: first & 0x7f };
    default:
      return null;
  }
}

/** Whether a status byte is a real-time message (the clock ticks 24 times a beat): not even a blink. */
export function isRealTime(data: ArrayLike<number>): boolean {
  const status = data[0];
  return status !== undefined && status >= 0xf8;
}
