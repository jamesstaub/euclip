/**
 * MIDI mappings: what a message is (its source), what it drives (its target), and how a value of 0 to
 * 127 becomes a control's value. Pure: no browser, no services.
 *
 * A mapping is stored in the project document, `{ target, source }`. A target is named by a string key
 * that is stable across sessions and scripts:
 *
 *   control:<scope>:<control key>     a declared control: a track's id (or `project`), then the key the
 *                                     document stores its value under (`#filter › frequency`)
 *   strip:<track id>:<level|pan|mute|solo>
 *   transport:<play|stop>
 *   snapshot:<snapshot id>
 *   sequence:<scope>:<sequence name>:<option>
 *                                     a control of a sequence card (not one of its steps): the scope as for
 *                                     `control`, the sequence's name in the script, then one of `length`,
 *                                     `swing`, `step`, `combine`, a generator's dial (`hits`, `rotate`, `on`,
 *                                     `off`, `every0`, `from0`, `every1`, `from1`, `beat0` to `beat3`) or a
 *                                     tool (`left`, `right`, `reverse`, `invert`): see controls/grid-ops.ts
 */
import type { ControlView } from 'client-v2/audio/runner';
import {
  isSequenceOption,
  type SequenceOption,
} from 'client-v2/controls/grid-ops';
import { lengthAt, mapping } from 'client-v2/controls/modes';
import { MIDI_STRINGS as S } from 'client-v2/midi/strings';
import type { MidiMessage } from 'client-v2/midi/messages';

export interface MidiSource {
  kind: 'cc' | 'note' | 'program';
  /** the controller, the note or the program: 0 to 127 */
  number: number;
  /** 1 to 16 */
  channel: number;
}

export interface MidiMapping {
  /** see `targetKey` */
  target: string;
  source: MidiSource;
}

export type StripPart = 'level' | 'pan' | 'mute' | 'solo';
export const STRIP_PARTS: readonly StripPart[] = [
  'level',
  'pan',
  'mute',
  'solo',
];

export type MidiTarget =
  | { kind: 'control'; scope: string; key: string }
  | { kind: 'strip'; track: string; part: StripPart }
  | { kind: 'transport'; action: 'play' | 'stop' }
  | { kind: 'snapshot'; id: string }
  | {
      kind: 'sequence';
      scope: string;
      sequence: string;
      option: SequenceOption;
    };

export function targetKey(target: MidiTarget): string {
  switch (target.kind) {
    case 'control':
      return `control:${target.scope}:${target.key}`;
    case 'strip':
      return `strip:${target.track}:${target.part}`;
    case 'transport':
      return `transport:${target.action}`;
    case 'snapshot':
      return `snapshot:${target.id}`;
    case 'sequence':
      return `sequence:${target.scope}:${target.sequence}:${target.option}`;
  }
}

export const controlTarget = (scope: string, key: string): string =>
  targetKey({ kind: 'control', scope, key });
export const stripTarget = (track: string, part: StripPart): string =>
  targetKey({ kind: 'strip', track, part });
export const transportTarget = (action: 'play' | 'stop'): string =>
  targetKey({ kind: 'transport', action });
export const snapshotTarget = (id: string): string =>
  targetKey({ kind: 'snapshot', id });
export const sequenceTarget = (
  scope: string,
  sequence: string,
  option: SequenceOption,
): string => targetKey({ kind: 'sequence', scope, sequence, option });

/** The target a key names; null for a key that is none of the above. */
export function parseTarget(key: string): MidiTarget | null {
  const colon = key.indexOf(':');
  const rest = key.slice(colon + 1);
  switch (key.slice(0, colon)) {
    case 'control': {
      const at = rest.indexOf(':');
      if (at <= 0 || at === rest.length - 1) return null;
      return {
        kind: 'control',
        scope: rest.slice(0, at),
        key: rest.slice(at + 1),
      };
    }
    case 'strip': {
      const at = rest.lastIndexOf(':');
      const part = rest.slice(at + 1) as StripPart;
      if (at <= 0 || !STRIP_PARTS.includes(part)) return null;
      return { kind: 'strip', track: rest.slice(0, at), part };
    }
    case 'transport':
      return rest === 'play' || rest === 'stop'
        ? { kind: 'transport', action: rest }
        : null;
    case 'snapshot':
      return rest === '' ? null : { kind: 'snapshot', id: rest };
    case 'sequence': {
      // (a scope has no colon; an option has none; what is between is the sequence's name)
      const first = rest.indexOf(':');
      const last = rest.lastIndexOf(':');
      if (first <= 0 || last <= first + 1) return null;
      const option = rest.slice(last + 1);
      if (!isSequenceOption(option)) return null;
      return {
        kind: 'sequence',
        scope: rest.slice(0, first),
        sequence: rest.slice(first + 1, last),
        option,
      };
    }
    default:
      return null;
  }
}

/** The source a message would be learned as: a note on, a control change, a program change. Else null. */
export function sourceOf(message: MidiMessage): MidiSource | null {
  switch (message.kind) {
    case 'noteOn':
      return { kind: 'note', number: message.note, channel: message.channel };
    case 'cc':
      return {
        kind: 'cc',
        number: message.controller,
        channel: message.channel,
      };
    case 'program':
      return {
        kind: 'program',
        number: message.program,
        channel: message.channel,
      };
    default:
      return null;
  }
}

export function sourceKey(source: MidiSource): string {
  return `${source.kind}:${source.channel}:${source.number}`;
}

export function sameSource(a: MidiSource, b: MidiSource): boolean {
  return a.kind === b.kind && a.number === b.number && a.channel === b.channel;
}

/** `CC 21 ch 1`, `Note 60 ch 1`, `Program 3 ch 2` (programs are shown from 0, as they are sent). */
export function describeSource(source: MidiSource): string {
  switch (source.kind) {
    case 'cc':
      return S.cc(source.number, source.channel);
    case 'note':
      return S.note(source.number, source.channel);
    case 'program':
      return S.program(source.number, source.channel);
  }
}

/** The message's value, 0 to 127: a controller's, a note's velocity, a program's number. */
export function valueOfMessage(message: MidiMessage): number {
  switch (message.kind) {
    case 'cc':
      return message.value;
    case 'noteOn':
    case 'noteOff':
      return message.velocity;
    case 'program':
      return message.program;
  }
}

export const MIDI_MAX = 127;
/** A control change at or above this is "on" for a switch. */
export const SWITCH_ON = 64;

/**
 * What a value of 0 to 127 sets a control to: a number control travels its displayed range (its mode's
 * mapping, so its step, min and max and its limits are respected), a select picks through its
 * choices, a toggle is on from SWITCH_ON up. Undefined for a control that cannot be set this way.
 */
export function scaleToControl(
  control: Pick<ControlView, 'meta' | 'mode'>,
  raw: number,
): number | boolean | string | undefined {
  const position = Math.min(Math.max(raw, 0), MIDI_MAX) / MIDI_MAX;
  const meta = control.meta;
  if (meta.kind === 'number') {
    const value = mapping(control.mode, meta).toValue(position);
    // (a control in note lengths travels its list, and holds the length)
    return control.mode === 'synced' ? lengthAt(value, meta.syncAs) : value;
  }
  if (meta.kind === 'choice') {
    const count = meta.choices.length;
    if (count === 0) return undefined;
    const index = Math.min(count - 1, Math.floor(position * count));
    return meta.choices[Math.min(index, count - 1)];
  }
  return raw >= SWITCH_ON;
}
