/**
 * What can be done to a step grid as a whole (not to one of its steps), in one place, for the two that do
 * it: the sequence card's own controls, and MIDI. A grid's Length, Swing and Step, its generator's dials
 * and Onto, and the tools that turn its pattern round. Each is the operation the card makes, so a mapped
 * message and a drag are the same steps to undo, given the same `group`.
 */
import type { StepGridView } from 'client-v2/audio/runner';
import {
  COMBINES,
  applyGenerator,
  applyTool,
  beatsOfNumber,
  BEAT_OFF,
  defaultGenerator,
  isEdited,
  numberOfBeats,
  readGenerator,
  type Beats,
  type Combine,
  type GeneratorKind,
  type GeneratorState,
  type Tool,
} from 'client-v2/controls/generators';
import { mapping, type Mapping } from 'client-v2/controls/modes';
import { GRID_LENGTH_MAX, GRID_SWING_MAX } from 'client-v2/controls/script-api';

/** What it needs of the audio service. */
export interface GridHost {
  setGridShape(
    scopeId: string,
    key: string,
    shape: {
      length?: number | undefined;
      step?: string | undefined;
      swing?: number | undefined;
    },
    group?: string,
  ): void;
  setPattern(
    scopeId: string,
    key: string,
    steps: readonly number[],
    generator: object | undefined,
    group: string,
  ): void;
}

/** The lengths the Length dial marks, and stops on as it is turned: the powers of two. */
export const LENGTH_MARKS: readonly number[] = Array.from(
  { length: Math.floor(Math.log2(GRID_LENGTH_MAX)) + 1 },
  (_, power) => 2 ** power,
);

/** How many steps a grid's Length dial gives: 1 to 64, any of them, stopping on 2, 4, 8, 16, 32, 64. */
export const LENGTH: Mapping = {
  ...mapping('stepped', { min: 1, max: GRID_LENGTH_MAX, step: 1 }),
  marks: LENGTH_MARKS.map((value) => ({ value, major: value === 16 })),
  snap: true,
};

/** The Swing dial runs in whole percent, 0 (straight) to 75. */
export const SWING_PERCENT_MAX = Math.round(GRID_SWING_MAX * 100);
export const SWING = (() => {
  const made = mapping('stepped', { min: 0, max: SWING_PERCENT_MAX, step: 1 });
  // (a typed "20" or "20%")
  return {
    ...made,
    parse: (text: string) => made.parse(text.replace('%', '')),
  };
})();

/** A grid's swing as the whole percent the dial shows. */
export const percentOf = (swing: number): number => Math.round(swing * 100);

/**
 * The step lengths the Step menu offers, in the library's own writing of a duration: a fraction of a
 * whole note, `t` for a triplet, `d` for dotted.
 */
export const STEP_LENGTHS: readonly { value: string; label: string }[] = [
  { value: '1/2', label: '1/2' },
  { value: '1/4', label: '1/4' },
  { value: '1/4t', label: '1/4 triplet' },
  { value: '1/8d', label: '1/8 dotted' },
  { value: '1/8', label: '1/8' },
  { value: '1/8t', label: '1/8 triplet' },
  { value: '1/16d', label: '1/16 dotted' },
  { value: '1/16', label: '1/16' },
  { value: '1/16t', label: '1/16 triplet' },
  { value: '1/32', label: '1/32' },
];

/**
 * The Length dial: the sequence has that many steps from now. The pattern is kept as far as it goes
 * and new steps are rests; where the generator's dials made the pattern (and no step has been
 * changed by hand since), they make it again for the new length. One step to undo for the group.
 */
export function setGridLength(
  host: GridHost,
  scopeId: string,
  grid: StepGridView,
  length: number,
  group: string,
): void {
  host.setGridShape(scopeId, grid.key, { length }, group);
  const fitted = Array.from({ length }, (_, index) => grid.steps[index] ?? 0);
  const dials = readGenerator(grid.generator, grid.steps);
  // (Binary's length is its number's: a length set by hand only cuts or pads what it made)
  if (dials && dials.kind !== 'binary' && !isEdited(dials, grid.steps)) {
    // (the same dials, held to the new length: 5 of 16 is 5 of 12)
    const refit = readGenerator({ ...dials, made: undefined }, fitted);
    if (refit) {
      const made = applyGenerator(refit, fitted, 1);
      host.setPattern(scopeId, grid.key, made.steps, made.generator, group);
    }
  }
}

/** The dials as they stand: the ones stored with the grid, else ones that suit its pattern. */
export const generatorOf = (grid: StepGridView): GeneratorState =>
  readGenerator(grid.generator, grid.steps) ?? defaultGenerator(grid.steps);

/** A dial's value set: the state with it. */
export function withDial(
  state: GeneratorState,
  id: DialId,
  value: number,
): GeneratorState {
  const sieve: GeneratorState['sieve'] = [
    [...state.sieve[0]],
    [...state.sieve[1]],
  ];
  switch (id) {
    case 'hits':
      return { ...state, hits: value };
    case 'rotate':
      return { ...state, rotate: value };
    case 'beat0':
    case 'beat1':
    case 'beat2':
    case 'beat3': {
      const beats = [...state.beats] as Beats;
      beats[Number(id.slice(4))] = value;
      return { ...state, beats, number: numberOfBeats(beats) };
    }
    case 'on':
      return { ...state, on: value };
    case 'off':
      return { ...state, off: value };
    case 'every0':
    case 'every1': {
      const row = id === 'every0' ? 0 : 1;
      sieve[row] = [value, Math.min(sieve[row][1], Math.max(0, value - 1))];
      return { ...state, sieve };
    }
    case 'from0':
    case 'from1': {
      const row = id === 'from0' ? 0 : 1;
      sieve[row] = [sieve[row][0], value];
      return { ...state, sieve };
    }
  }
}

/** The Binary number set whole (its beats follow). */
export const withNumber = (
  state: GeneratorState,
  value: number,
): GeneratorState => ({ ...state, number: value, beats: beatsOfNumber(value) });

/** Writes what the dials now make into the grid: live, and one step to undo for the group. */
export function writeGenerator(
  host: GridHost,
  scopeId: string,
  grid: StepGridView,
  state: GeneratorState,
  group: string,
): void {
  const made = applyGenerator(state, grid.steps, 1);
  if (made.steps.length !== grid.steps.length) {
    // (Binary: the grid is as long as the number's digits; the same step to undo)
    host.setGridShape(scopeId, grid.key, { length: made.steps.length }, group);
  }
  host.setPattern(scopeId, grid.key, made.steps, made.generator, group);
}

/** A tool on the pattern as it stands: one step to undo. */
export function useGridTool(
  host: GridHost,
  scopeId: string,
  grid: StepGridView,
  tool: Tool,
  group: string,
): void {
  host.setPattern(
    scopeId,
    grid.key,
    applyTool(tool, grid.steps, 1),
    undefined,
    group,
  );
}

// --- What MIDI can reach ---------------------------------------------------------------------------

/** The generator's dials, by the id the card gives them (each belongs to one generator). */
export type DialId =
  | 'hits'
  | 'rotate'
  | 'beat0'
  | 'beat1'
  | 'beat2'
  | 'beat3'
  | 'on'
  | 'off'
  | 'every0'
  | 'from0'
  | 'every1'
  | 'from1';

export const DIAL_KIND: Record<DialId, GeneratorKind> = {
  hits: 'euclid',
  rotate: 'euclid',
  beat0: 'binary',
  beat1: 'binary',
  beat2: 'binary',
  beat3: 'binary',
  on: 'onoff',
  off: 'onoff',
  every0: 'sieve',
  from0: 'sieve',
  every1: 'sieve',
  from1: 'sieve',
};

/** The range of a dial, for a pattern of this length and the dials as they stand. */
export function dialRange(
  id: DialId,
  state: GeneratorState,
  length: number,
): { min: number; max: number } {
  switch (id) {
    case 'hits':
    case 'on':
    case 'off':
    case 'every0':
    case 'every1':
      return { min: 0, max: length };
    case 'rotate':
      return { min: 0, max: Math.max(0, length - 1) };
    case 'from0':
      return { min: 0, max: Math.max(0, state.sieve[0][0] - 1) };
    case 'from1':
      return { min: 0, max: Math.max(0, state.sieve[1][0] - 1) };
    default:
      return { min: BEAT_OFF, max: 15 };
  }
}

/** `number`: a range a value travels (whole numbers). `choice`: one of a list. `trigger`: a button. */
export type SequenceOptionKind = 'number' | 'choice' | 'trigger';

export type SequenceOption =
  'length' | 'swing' | 'step' | 'combine' | DialId | Tool;

/** Every control of a sequence card that is a value of the sequence (not one of its steps), and its name. */
export const SEQUENCE_OPTIONS: Record<
  SequenceOption,
  { kind: SequenceOptionKind; label: string }
> = {
  length: { kind: 'number', label: 'Length' },
  swing: { kind: 'number', label: 'Swing' },
  step: { kind: 'choice', label: 'Step' },
  combine: { kind: 'choice', label: 'Onto' },
  hits: { kind: 'number', label: 'Hits' },
  rotate: { kind: 'number', label: 'Rotate' },
  beat0: { kind: 'number', label: 'Beat 1' },
  beat1: { kind: 'number', label: 'Beat 2' },
  beat2: { kind: 'number', label: 'Beat 3' },
  beat3: { kind: 'number', label: 'Beat 4' },
  on: { kind: 'number', label: 'On' },
  off: { kind: 'number', label: 'Off' },
  every0: { kind: 'number', label: 'Every' },
  from0: { kind: 'number', label: 'From' },
  every1: { kind: 'number', label: 'And every' },
  from1: { kind: 'number', label: 'From (second)' },
  left: { kind: 'trigger', label: 'Turn earlier' },
  right: { kind: 'trigger', label: 'Turn later' },
  reverse: { kind: 'trigger', label: 'Reverse' },
  invert: { kind: 'trigger', label: 'Invert' },
};

export const isSequenceOption = (value: string): value is SequenceOption =>
  Object.hasOwn(SEQUENCE_OPTIONS, value);

const isDial = (option: SequenceOption): option is DialId =>
  Object.hasOwn(DIAL_KIND, option);

/** What a position from 0 to 1 picks of a list: the first at 0, the last at 1. */
export function pick<T>(
  choices: readonly T[],
  position: number,
): T | undefined {
  const count = choices.length;
  if (count === 0) return undefined;
  const index = Math.min(count - 1, Math.floor(position * count));
  return choices[index];
}

/**
 * Sets a sequence's value from a position (0 to 1) and carries it out: the card's own operation, in the
 * given undo group. Nothing for a value it already has, a step length that is not one to choose (a
 * grid made with `span`), or a trigger.
 */
export function moveSequenceOption(
  host: GridHost,
  scopeId: string,
  grid: StepGridView,
  option: SequenceOption,
  position: number,
  group: string,
): void {
  const whole = (min: number, max: number): number =>
    Math.round(
      mapping('stepped', { min, max: Math.max(min, max), step: 1 }).toValue(
        position,
      ),
    );
  switch (option) {
    case 'length': {
      const length = whole(1, GRID_LENGTH_MAX);
      if (length !== grid.steps.length) {
        setGridLength(host, scopeId, grid, length, group);
      }
      return;
    }
    case 'swing': {
      const percent = whole(0, SWING_PERCENT_MAX);
      if (percent !== percentOf(grid.swing)) {
        host.setGridShape(scopeId, grid.key, { swing: percent / 100 }, group);
      }
      return;
    }
    case 'step': {
      if (grid.span !== null) return;
      const step = pick(STEP_LENGTHS, position)?.value;
      if (step !== undefined && step !== grid.step) {
        host.setGridShape(scopeId, grid.key, { step }, group);
      }
      return;
    }
    case 'combine': {
      const combine: Combine | undefined = pick(COMBINES, position)?.value;
      const state = generatorOf(grid);
      if (combine !== undefined && combine !== state.combine) {
        writeGenerator(host, scopeId, grid, { ...state, combine }, group);
      }
      return;
    }
    case 'left':
    case 'right':
    case 'reverse':
    case 'invert':
      return;
    default: {
      if (!isDial(option)) return;
      const state = {
        ...generatorOf(grid),
        kind: DIAL_KIND[option],
      };
      const { min, max } = dialRange(option, state, grid.steps.length);
      const value = whole(min, max);
      const now = withDial(state, option, value);
      if (JSON.stringify(now) === JSON.stringify(state)) return;
      writeGenerator(host, scopeId, grid, now, group);
    }
  }
}
