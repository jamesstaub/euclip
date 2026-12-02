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

/** The strength of one frequency in a stretch of a render: a single discrete Fourier sum, Hann-windowed. */
export function strengthAt(
  buffer: AudioBuffer,
  from: number,
  length: number,
  hz: number,
): number {
  const data = buffer.getChannelData(0);
  const start = Math.round(from * buffer.sampleRate);
  const count = Math.min(
    Math.round(length * buffer.sampleRate),
    data.length - start,
  );
  let re = 0;
  let im = 0;
  for (let i = 0; i < count; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (count - 1));
    const angle = (2 * Math.PI * hz * i) / buffer.sampleRate;
    re += data[start + i]! * w * Math.cos(angle);
    im -= data[start + i]! * w * Math.sin(angle);
  }
  return Math.hypot(re, im) / count;
}

/** The strongest frequency in a stretch, between two limits, to a tenth of a hertz at best. */
export function strongestPartial(
  buffer: AudioBuffer,
  from: number,
  length: number,
  low: number,
  high: number,
): number {
  let best = low;
  let bestStrength = 0;
  for (let hz = low; hz <= high; hz += 2) {
    const strength = strengthAt(buffer, from, length, hz);
    if (strength > bestStrength) {
      bestStrength = strength;
      best = hz;
    }
  }
  let fine = best;
  bestStrength = 0;
  for (let hz = best - 2; hz <= best + 2; hz += 0.25) {
    const strength = strengthAt(buffer, from, length, hz);
    if (strength > bestStrength) {
      bestStrength = strength;
      fine = hz;
    }
  }
  return fine;
}
