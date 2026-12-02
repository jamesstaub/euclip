import { defaultProject } from 'client-v2/project/default-project';
import { applyOperation } from 'client-v2/project/operations';
import {
  type ProjectDocument,
  type StoredValue,
  type TrackDocument,
} from 'client-v2/project/schema';
import { startProject } from 'client-v2/tests/helpers/runner';

/** The track with the person's own values on some controls: what moving them would have stored. */
export function withValues(
  track: TrackDocument,
  values: Record<string, StoredValue>,
): TrackDocument {
  const controls = { ...track.values.controls };
  for (const [key, value] of Object.entries(values)) {
    controls[key] = { ...controls[key], value };
  }
  return { ...track, values: { ...track.values, controls } };
}

/** The track as the default project plays it (its own script and nothing else). */
export function projectOf(track: TrackDocument, bpm = 120): ProjectDocument {
  return { ...defaultProject(), bpm, tracks: [track] };
}

/** A project rendered; a script's error is thrown. */
export async function renderDoc(
  doc: ProjectDocument,
  seconds = 4,
): Promise<AudioBuffer> {
  const h = await startProject(doc, seconds);
  for (const track of doc.tracks) {
    const error = h.runner.error(track.id);
    if (error) throw new Error(error.message);
  }
  return h.render();
}

/** One track, rendered as the default project plays it. */
export function renderTrack(
  track: TrackDocument,
  seconds = 4,
  bpm = 120,
): Promise<AudioBuffer> {
  return renderDoc(projectOf(track, bpm), seconds);
}

/** The same project with its only track muted. */
export function muted(doc: ProjectDocument): ProjectDocument {
  return applyOperation(doc, {
    type: 'setTrackMute',
    id: doc.tracks[0]!.id,
    mute: true,
  });
}

/** The root mean square of the difference between two renders. */
export function difference(a: AudioBuffer, b: AudioBuffer): number {
  let sum = 0;
  let count = 0;
  for (let c = 0; c < 2; c++) {
    const x = a.getChannelData(c);
    const y = b.getChannelData(c);
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      sum += (x[i]! - y[i]!) ** 2;
      count++;
    }
  }
  return Math.sqrt(sum / count);
}
