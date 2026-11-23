/**
 * What a snapshot looks like in the Song view, drawn from its stored values alone: its letter (the
 * snapshot's identity in a song) and a picture of the steps it holds. Pure functions, no services.
 */
import { PROJECT_SCOPE, type Snapshot } from 'client-v2/project/schema';

/** The picture's width: every row shows this many steps of the track's first step grid. */
export const PICTURE_CELLS = 16;

/**
 * A snapshot's letter: A, B, C … Z, then AA, AB … It is derived from the number in the snapshot's id
 * (`snap_3` is C), which is never reused while a later snapshot stands, so a letter does not change when
 * a snapshot is renamed or another is deleted. An id with no number has no letter ('?').
 */
export function snapshotLetter(id: string): string {
  const match = /^snap_(\d+)$/.exec(id);
  let n = match ? Number(match[1]) : 0;
  if (!Number.isInteger(n) || n < 1) return '?';
  let letters = '';
  while (n > 0) {
    n -= 1;
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26);
  }
  return letters;
}

/** One step of the picture: held on, held off, or past the end of a grid shorter than the picture. */
export type PictureCell = 'on' | 'off' | 'out';

export interface PictureRow {
  /** the track's id */
  scope: string;
  /** the track was muted when the snapshot was taken (its row is drawn dimmed) */
  muted: boolean;
  /** PICTURE_CELLS cells, or null for a track holding no step grid (a plain line) */
  cells: PictureCell[] | null;
}

/** One thin row per track the snapshot holds: its first step grid's first PICTURE_CELLS steps. */
export function pictureOf(snapshot: Pick<Snapshot, 'values'>): PictureRow[] {
  const rows: PictureRow[] = [];
  for (const [scope, values] of Object.entries(snapshot.values)) {
    if (scope === PROJECT_SCOPE) continue;
    const key = Object.keys(values.patterns ?? {})[0];
    const steps = key === undefined ? undefined : values.patterns?.[key];
    if (key === undefined || !steps) {
      rows.push({ scope, muted: values.mute === true, cells: null });
      continue;
    }
    const length = values.grid?.[key]?.length ?? steps.length;
    const cells: PictureCell[] = [];
    for (let i = 0; i < PICTURE_CELLS; i++) {
      cells.push(i >= length ? 'out' : (steps[i] ?? 0) > 0 ? 'on' : 'off');
    }
    rows.push({ scope, muted: values.mute === true, cells });
  }
  return rows;
}
