/**
 * How a track preset is put together: a track with a script, then each step grid's pattern and each
 * sampler's sound set as the person's own (by the operations the grid and the picker apply), so the
 * script itself names neither. Shared by the preset modules.
 */
import {
  newTrackId,
  withPattern,
  withSound,
} from 'client-v2/project/default-project';
import { emptyValues, type TrackDocument } from 'client-v2/project/schema';

/** A new track with this script and nothing stored yet. */
export function scriptTrack(name: string, script: string): TrackDocument {
  return {
    id: newTrackId(),
    name,
    script,
    level: 1,
    pan: 0,
    values: emptyValues(),
  };
}

/**
 * A track with its patterns and sounds set: `patterns` by sequence name, `sounds` by the sampler's
 * selector (`'#kick'`) to a name in the pool.
 */
export function withSetup(
  track: TrackDocument,
  setup: {
    patterns?: Record<string, readonly number[]>;
    sounds?: Record<string, string>;
  },
): TrackDocument {
  let made = track;
  for (const [sequence, steps] of Object.entries(setup.patterns ?? {})) {
    made = withPattern(made, sequence, steps);
  }
  for (const [selector, sound] of Object.entries(setup.sounds ?? {})) {
    made = withSound(made, sound, selector);
  }
  return made;
}
