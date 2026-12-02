/**
 * The track presets of the "Tuning" group (see presets.ts): the built-in `cowbell` played at pitches
 * the script works out. They use the built-in sounds only and no project bus.
 *
 * The cowbell is an 808-style bell: two tones about a fifth apart (about 545 Hz and 813 Hz), not one
 * pitch. At speed 1 it sounds about C#5, 30 cents flat; both scripts treat that as the root, so their
 * pitches are approximate, and the comments say so. A pitch is a playback speed: `semitonesToSpeed(n)`
 * is the speed that is n semitones above the sound as it is recorded. The speed goes on the trigger
 * (`trigger({ speed })`), which sets it for that one voice.
 *
 * Both have controls of their own with a lane (the values a step holds): a step's own value is what the
 * control reads in the step callback (`degree.value`), the single value on the steps that hold none.
 */
import { withLane } from 'client-v2/project/default-project';
import { scriptTrack, withSetup } from 'client-v2/project/preset-build';
import type { TrackDocument } from 'client-v2/project/schema';

// --- Tuned sampler --------------------------------------------------------------------------------

export const TUNED_SCRIPT = `// Chain: the cowbell, at its own pitch (about C#5, approximate: it is two tones a fifth apart)
__()
  .sampler({ id: 'sampler' })
  .gain({ id: 'level', gain: 0.6 })
  .to('channel');

// Controls of our own. scale: 0 major, 1 minor, 2 dorian, 3 major pentatonic; transpose is in semitones
const scaleNames = ['major', 'minor', 'dorian', 'major_pentatonic'];
const scale = slider('scale', { min: 0, max: 3, step: 1, default: 0 });
const transpose = slider('transpose', { min: -12, max: 12, step: 1, default: 0 });
const degree = slider('degree', { min: 0, max: 14, step: 1, default: 0 });

// Sequences: a step's degree is its note of the scale (0 is the first; 7 the first, an octave up).
// Its lane holds one per step, and degree.value is the step's own. The speed goes on this one hit
__.transport.sequence('steps', { steps: 8, step: '1/8' }, (ev) => {
  if (!ev.value) return;
  const notes = scales(scaleNames[scale.value]);
  const octave = Math.floor(degree.value / notes.length);
  const semitones = notes[degree.value % notes.length] + 12 * octave + transpose.value;
  __('#sampler').trigger({ speed: semitonesToSpeed(semitones) });
});

// Controls
stepGrid('steps');
waveform('#sampler');
knob('#level', 'gain', { label: 'level' });
`;

/** Twinkle, twinkle: degrees of the major scale (C C G G A A G), the last step a rest. */
export const TUNED_STEPS: readonly number[] = [1, 1, 1, 1, 1, 1, 1, 0];
export const TUNED_DEGREES: readonly (number | null)[] = [
  0,
  0,
  4,
  4,
  5,
  5,
  4,
  null,
];

export function tunedSamplerTrack(name: string): TrackDocument {
  return withLane(
    withSetup(scriptTrack(name, TUNED_SCRIPT), {
      patterns: { steps: TUNED_STEPS },
      sounds: { '#sampler': 'cowbell' },
    }),
    'degree',
    TUNED_DEGREES,
    0,
  );
}

// --- Harmoniser -----------------------------------------------------------------------------------

export const HARMONISER_SCRIPT = `// Chain: the cowbell with choke off, so voices at different speeds ring together (pitch approximate)
__()
  .sampler({ id: 'sampler', choke: false, voices: 6 })
  .gain({ id: 'level', gain: 0.35 })
  .to('channel');

// Controls of our own. chord: 0 major, 1 minor, 2 seventh, 3 minor seventh. The root's lane is the progression
const chordNames = ['major', 'minor', 'seventh', 'minor_seventh'];
const chord = slider('chord', { min: 0, max: 3, step: 1, default: 0 });
const root = slider('root', { min: -12, max: 12, step: 1, default: 0 });

// Sequences: a hit plays every note of the chord at once, each a voice at its own speed
__.transport.sequence('steps', { steps: 4, step: '1/2' }, (ev) => {
  if (!ev.value) return;
  for (const note of chords(chordNames[chord.value])) {
    __('#sampler').trigger({ speed: semitonesToSpeed(root.value + note) });
  }
});

// Controls
stepGrid('steps');
waveform('#sampler');
knob('#level', 'gain', { label: 'level' });
`;

export const HARMONISER_STEPS: readonly number[] = [1, 1, 1, 1];
/** I, IV, V, IV: the root in semitones above the bell. */
export const HARMONISER_ROOTS: readonly number[] = [0, 5, 7, 5];

export function harmoniserTrack(name: string): TrackDocument {
  return withLane(
    withSetup(scriptTrack(name, HARMONISER_SCRIPT), {
      patterns: { steps: HARMONISER_STEPS },
      sounds: { '#sampler': 'cowbell' },
    }),
    'root',
    HARMONISER_ROOTS,
    0,
  );
}
