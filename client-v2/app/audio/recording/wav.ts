/**
 * 16-bit PCM WAV, the one format a take is kept in: the same bytes in every browser. A take is converted
 * chunk by chunk as it arrives (`toPcm16`), so that stopping a long take has nothing left to encode but a
 * 44-byte header (`wavHeader`).
 */

export const WAV_HEADER_BYTES = 44;

/** What a decoder divides a 16-bit sample by to get a float: scaling by the same figure makes the round trip symmetric. */
const SCALE = 32768;

/**
 * Two channels to interleaved 16-bit samples: left, right, left, right... Rounded to the nearest step
 * and clipped to the 16-bit range (a sample beyond full scale is full scale, not a wrap). NaN is silence.
 * (Int16Array is little-endian on every platform a browser runs on, which is what WAV needs.)
 */
export function toPcm16(
  left: Float32Array,
  right: Float32Array = left,
): Int16Array {
  const frames = Math.min(left.length, right.length);
  const out = new Int16Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    out[2 * i] = sample16(left[i]!);
    out[2 * i + 1] = sample16(right[i]!);
  }
  return out;
}

function sample16(value: number): number {
  if (!(value === value)) return 0;
  const scaled = Math.round(value * SCALE);
  return scaled > 32767 ? 32767 : scaled < -32768 ? -32768 : scaled;
}

/** The header of a stereo 16-bit WAV of `frames` frames. */
export function wavHeader(
  frames: number,
  sampleRate: number,
  channels = 2,
): Uint8Array {
  const bytes = new Uint8Array(WAV_HEADER_BYTES);
  const view = new DataView(bytes.buffer);
  const dataBytes = frames * channels * 2;
  const text = (at: number, value: string): void => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(at + i, value.charCodeAt(i));
    }
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // size of the fmt chunk
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true); // bytes per second
  view.setUint16(32, channels * 2, true); // bytes per frame
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  return bytes;
}

/** A WAV file from converted chunks (no copy of the samples is made). */
export function wavBlob(
  chunks: readonly Int16Array[],
  sampleRate: number,
): Blob {
  let frames = 0;
  for (const chunk of chunks) frames += chunk.length / 2;
  const parts: BlobPart[] = [wavHeader(frames, sampleRate) as BlobPart];
  for (const chunk of chunks) parts.push(chunk as BlobPart);
  return new Blob(parts, { type: 'audio/wav' });
}

/** A whole take at once: for short signals and tests. */
export function encodeWav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): Blob {
  return wavBlob([toPcm16(left, right)], sampleRate);
}

/** "2026-11-23 14.05": the local date and time a take is named by. */
export function stamp(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}.${two(date.getMinutes())}`;
}

/** "1:05" or "10:00". */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
