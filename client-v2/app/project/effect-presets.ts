/**
 * The track presets of the "Effects and LFO" group (see presets.ts). Each is a short teaching script
 * (the chain, a modulator, the sequence, the controls) with the pattern, the lane and the sound the way
 * a person would have set them, so it can be taken apart. They use the built-in sounds only, and no
 * project bus: every effect is inside the track.
 *
 * The scripts stay in the shapes the Chain pane reads: top-level `__()...;` chains, and
 * `__().lfo({...}).modulate('#id', 'param');` for a modulator. (The two lines of the auto-wah's follower
 * are a branch off the sampler, `__('#sampler').chain()...`, which the pane reads too.)
 */
import {
  newTrackId,
  withLane,
  withPattern,
  withSound,
} from 'client-v2/project/default-project';
import { noteToHz } from 'client-v2/controls/modes';
import {
  controlKey,
  emptyValues,
  type TrackDocument,
} from 'client-v2/project/schema';

function made(
  name: string,
  script: string,
  steps: readonly number[],
): TrackDocument {
  return withPattern(
    {
      id: newTrackId(),
      name,
      script,
      level: 1,
      pan: 0,
      values: emptyValues(),
    },
    'steps',
    steps,
  );
}

/** One step starts a loop: 16 eighths at 120 bpm are 4 seconds, the loop's length. */
const LOOP_ONCE: readonly number[] = [
  1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
];

// --- Filter sweep ---------------------------------------------------------------------------------

export const FILTER_SWEEP_SCRIPT = `// Chain: the hat through a resonant lowpass
__()
  .sampler({ id: 'sampler' })
  .lowpass({ id: 'filter', frequency: 3000, q: 6 })
  .gain({ id: 'level', gain: 1.2 })
  .to('channel');

// An LFO adds its wave, up to 'depth' Hz, to the cutoff. Its rate is a note length: it follows the tempo
__().lfo({ id: 'sweep', frequency: '1/2', depth: 2500 }).modulate('#filter', 'frequency');

// Sequences: every step plays the hat, so the filter is heard at every point of its sweep
__.transport.sequence('steps', { steps: 16, step: '1/16' }, (ev) => {
  if (ev.value) __('#sampler').trigger();
});

// Controls
stepGrid('steps');
slider('#filter', 'frequency', { label: 'cutoff' });
slider('#filter', 'q');
slider('#sweep', 'frequency', { label: 'sweep rate' });
slider('#sweep', 'depth', { label: 'sweep depth', max: 8000 });
knob('#level', 'gain', { label: 'level' });
waveform('#sampler');
`;

/** Every step plays: a roll of hats. */
export const HAT_ROLL: readonly number[] = [
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
];

export function filterSweepTrack(name: string): TrackDocument {
  return withSound(made(name, FILTER_SWEEP_SCRIPT, HAT_ROLL), 'hat');
}

// --- Dirt -----------------------------------------------------------------------------------------

export const DIRT_SCRIPT = `// Chain: the snare through an overdrive, then a bitcrusher
__()
  .sampler({ id: 'sampler' })
  .overdrive({ id: 'dirt', drive: 0.4 })
  .bitcrusher({ id: 'crush', bits: 8, rate: 0.5 })
  .gain({ id: 'level', gain: 0.6 })
  .to('channel');

// Sequences
__.transport.sequence('steps', { steps: 16, step: '1/16' }, (ev) => {
  if (ev.value) __('#sampler').trigger();
});

// Controls: the drive has steps of its own (its lane), so each hit can be dirtier than the last
stepGrid('steps');
slider('#dirt', 'drive');
slider('#crush', 'bits');
slider('#crush', 'rate');
knob('#level', 'gain', { label: 'level' });
waveform('#sampler');
`;

export const DIRT_STEPS: readonly number[] = [
  0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0,
];
/** The drive on each step that plays: clean, then dirtier, then wrecked. */
export const DIRT_DRIVE: readonly (number | null)[] = [
  null,
  null,
  null,
  null,
  0.15,
  null,
  null,
  0.5,
  null,
  null,
  null,
  null,
  0.85,
  null,
  1,
  null,
];

export function dirtTrack(name: string): TrackDocument {
  return withLane(
    withSound(made(name, DIRT_SCRIPT, DIRT_STEPS), 'snare'),
    controlKey('#dirt', 'drive'),
    DIRT_DRIVE,
    0.4,
  );
}

// --- Echo and room --------------------------------------------------------------------------------

export const ECHO_ROOM_SCRIPT = `// Chain: the clap through a delay, then a reverb: both are in this track
__()
  .sampler({ id: 'sampler' })
  .delay({ id: 'echo', time: '1/8d', feedback: 0.45, mix: 0.35 })
  .reverb({ id: 'room', mix: 0.3 })
  .gain({ id: 'level', gain: 0.8 })
  .to('channel');

// Sequences
__.transport.sequence('steps', { steps: 16, step: '1/16' }, (ev) => {
  if (ev.value) __('#sampler').trigger();
});

// Controls: the delay's time is a note length (see its menu): it follows the tempo
stepGrid('steps');
slider('#echo', 'time');
slider('#echo', 'feedback');
slider('#echo', 'mix', { label: 'echo mix' });
slider('#room', 'mix', { label: 'room mix' });
knob('#level', 'gain', { label: 'level' });
waveform('#sampler');
`;

export const ECHO_ROOM_STEPS: readonly number[] = [
  0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0,
];

export function echoRoomTrack(name: string): TrackDocument {
  return withSound(made(name, ECHO_ROOM_SCRIPT, ECHO_ROOM_STEPS), 'clap');
}

// --- Wobble bass ----------------------------------------------------------------------------------

export const WOBBLE_BASS_SCRIPT = `// Chain: a monosynth. Its own LFO wobbles the pitch a little (lfoRate, lfoDepth)
__()
  .monosynth({ id: 'synth', cutoff: 700, resonance: 6, lfoRate: 5, lfoDepth: 2, gain: 0.35 })
  .to('channel');

// An LFO of ours swings the cutoff, in time with the tempo: a note length, here a quarter
__().lfo({ id: 'wobble', frequency: '1/4', depth: 600 }).modulate('#synth', 'cutoff');

// Sequences: a step that is on plays a long note
__.transport.sequence('steps', { steps: 16, step: '1/16' }, (ev) => {
  if (ev.value) __('#synth').trigger({ duration: 0.45 });
});

// Controls
stepGrid('steps');
synth('#synth');
slider('#synth', 'cutoff');
slider('#synth', 'resonance');
slider('#synth', 'lfoRate', { label: 'pitch lfo rate' });
slider('#synth', 'lfoDepth', { label: 'pitch lfo depth' });
slider('#wobble', 'frequency', { label: 'wobble rate' });
slider('#wobble', 'depth', { label: 'wobble depth', max: 3000 });
slider('#synth', 'gain', { label: 'level' });
`;

export const WOBBLE_STEPS: readonly number[] = [
  1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0,
];
/** A bass figure: the keyboard's pitch is G1, and the steps that play another note hold it. */
export const WOBBLE_PITCH_VALUE = noteToHz(31);
export const WOBBLE_MELODY: readonly (number | null)[] = [
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  noteToHz(34),
  null,
  null,
  null,
  null,
  null,
  noteToHz(29),
  null,
];

export function wobbleBassTrack(name: string): TrackDocument {
  return withLane(
    made(name, WOBBLE_BASS_SCRIPT, WOBBLE_STEPS),
    controlKey('#synth', 'frequency'),
    WOBBLE_MELODY,
    WOBBLE_PITCH_VALUE,
  );
}

// --- Auto-wah -------------------------------------------------------------------------------------

export const AUTO_WAH_SCRIPT = `// Chain: the loop through a lowpass that starts dark; the loop's own loudness opens it
__()
  .sampler({ id: 'sampler' })
  .lowpass({ id: 'filter', frequency: 200, q: 8 })
  .gain({ id: 'level', gain: 0.5 })
  .to('channel');

// Follower, a branch off the sampler. A gain whose gain is 0 and which a signal moves multiplies the signal
// by itself: it is squared, so always positive and louder where the loop is. A lowpass evens that out
// ('response'), a gain scales it to Hz ('depth'), and it is added to the filter's cutoff.
__('#sampler').chain().gain({ id: 'square', gain: 0 }).lowpass({ id: 'follow', frequency: 20, q: 0.5 }).gain({ id: 'depth', gain: 10000 }).modulate('#filter', 'frequency');
__('#sampler').chain().modulate('#square', 'gain');
// (squaring exaggerates the dynamics; the cutoff opens as fast as it closes: no separate attack and release)

// Sequences: the first step starts the loop
__.transport.sequence('steps', { steps: 16, step: '1/8' }, (ev) => {
  if (ev.value) __('#sampler').trigger();
});

// Controls
stepGrid('steps');
slider('#filter', 'frequency', { label: 'base cutoff' });
slider('#filter', 'q');
slider('#depth', 'gain', { label: 'depth', max: 30000 });
slider('#follow', 'frequency', { label: 'response', min: 2, max: 60 });
slider('#sampler', 'speed', { mode: 'sequence-sync' });
knob('#level', 'gain', { label: 'level' });
waveform('#sampler');
`;

export function autoWahTrack(name: string): TrackDocument {
  return withSound(made(name, AUTO_WAH_SCRIPT, LOOP_ONCE), 'loop');
}
