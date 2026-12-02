/**
 * The track presets of the "UI and code" group (see presets.ts): the script's own controls, and code
 * that writes into the project. They use the built-in sounds only and no project bus.
 *
 * `Control panel` is a catalogue: every line of its Controls section shows one option on a real
 * parameter. `Algorithmic pattern` has controls of its own (a number or a switch with no node behind
 * it) whose `onChange` writes a pattern into the step grid, and a second process, in the step
 * callback, that decides on every step how loud it is and whether it plays.
 *
 * The scripts stay in the shapes the Chain pane reads (the chain is a top-level `__()...;`).
 */
import { euclid, semitonesToSpeed } from 'cracked-up/util';
import { withLane } from 'client-v2/project/default-project';
import { scriptTrack, withSetup } from 'client-v2/project/preset-build';
import { controlKey, type TrackDocument } from 'client-v2/project/schema';

// --- Control panel --------------------------------------------------------------------------------

export const CONTROL_PANEL_SCRIPT = `// Chain: the snare through a highpass and a bitcrusher
__()
  .sampler({ id: 'sampler' })
  .highpass({ id: 'filter', frequency: 300, q: 1 })
  .bitcrusher({ id: 'crush', bits: 16, rate: 1 })
  .gain({ id: 'level', gain: 0.7 })
  .to('channel');

// Sequences
__.transport.sequence('steps', { steps: 16, step: '1/16' }, (ev) => {
  if (ev.value) __('#sampler').trigger();
});

// Controls: one option on each line, named in its comment
stepGrid('steps', { label: 'pattern' });                              // label: your own name
waveform('#sampler', { label: 'snare' });                             // waveform editor, with a label
slider('#sampler', 'speed', { mode: 'semitones', perStep: 'steps' }); // mode: unit; perStep: a lane
slider('#filter', 'frequency', { glide: 0.3 });                       // glide: seconds to arrive
knob('#filter', 'q', { min: 0.5, max: 12 });                          // knob; min, max: the range
slider('#crush', 'bits', { values: [2, 4, 8, 16] });                  // values: only these
slider('#crush', 'rate', { label: 'crush rate' });                    // label: shown on screen
knob('#level', 'gain', { step: 0.1 });                                // step: jumps of this
toggle('#sampler', 'reverse');                                        // toggle: on or off
`;

export const CONTROL_PANEL_STEPS: readonly number[] = [
  1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0,
];
/** The speed lane, in semitones: a short rising figure on the steps that play (null: the step follows the control). */
const CONTROL_PANEL_SEMITONES: readonly (number | null)[] = [
  0,
  null,
  null,
  3,
  null,
  null,
  7,
  null,
  0,
  null,
  null,
  5,
  null,
  12,
  null,
  null,
];
export const CONTROL_PANEL_SPEEDS: readonly (number | null)[] =
  CONTROL_PANEL_SEMITONES.map((n) => (n === null ? null : semitonesToSpeed(n)));

export function controlPanelTrack(name: string): TrackDocument {
  return withLane(
    withSetup(scriptTrack(name, CONTROL_PANEL_SCRIPT), {
      patterns: { steps: CONTROL_PANEL_STEPS },
      sounds: { '#sampler': 'snare' },
    }),
    controlKey('#sampler', 'speed'),
    CONTROL_PANEL_SPEEDS,
    1,
  );
}

// --- Algorithmic pattern --------------------------------------------------------------------------

export const ALGORITHMIC_SCRIPT = `// Chain
__()
  .sampler({ id: 'sampler' })
  .gain({ id: 'level', gain: 0.7 })
  .to('channel');

// Controls of our own: a number or a switch with no node behind it
const hits = slider('hits', { min: 0, max: 16, step: 1, default: 5 });
const turn = slider('turn', { min: 0, max: 15, step: 1, default: 0, label: 'rotate' });
const flip = toggle('flip', { default: false, label: 'invert' });
const keep = slider('keep', { min: 0, max: 1, default: 1, label: 'chance' });

// Sequences: a second process. On every step the callback reads a control and decides
__.transport.sequence('steps', { steps: 16, step: '1/16' }, (ev) => {
  if (!ev.value || !chance(keep.value)) return;                // 'chance' skips some steps
  __('#sampler').trigger({ velocity: ev.index % 4 ? 0.5 : 1 }); // louder on each beat
});

// Controls: a slider moved by hand, undone or recalled rewrites the pattern. Running the script does not
const grid = stepGrid('steps');
const rewrite = () => {
  const pattern = rotate(euclid(hits.value, 16), turn.value);
  grid.set(flip.value ? invert(pattern) : pattern);  // stored in the project like a hand edit; no undo step
};
hits.onChange(rewrite);
turn.onChange(rewrite);
flip.onChange(rewrite);
knob('#level', 'gain', { label: 'level' });
waveform('#sampler');
`;

/** What the script's defaults make: 5 hits spread over 16 steps, not rotated, not inverted. */
export const ALGORITHMIC_STEPS: readonly number[] = euclid(5, 16);

export function algorithmicTrack(name: string): TrackDocument {
  return withSetup(scriptTrack(name, ALGORITHMIC_SCRIPT), {
    patterns: { steps: ALGORITHMIC_STEPS },
    sounds: { '#sampler': 'hat' },
  });
}
