/**
 * Holds a project document, from a file or from storage, to what Euclip allows (limits.ts, sources.ts).
 * It runs after the shape has been checked (schema.ts `isProjectDocument`), so it can count on records
 * and strings being where they should be.
 *
 * What is out of range is brought in: numbers are clamped, long texts and long lists are cut. What is
 * a sound that does not come from a place Euclip uses is left out of the pool, and said (a note for the
 * person, import-text.ts). The document is never run or fetched from here. Pure: the input is not changed.
 */
import {
  BPM_MAX,
  BPM_MIN,
  GLIDE_LIMIT,
  GRID_LENGTH_LIMIT,
  GRID_SWING_LIMIT,
  LEVEL_MAX,
  LEVEL_MIN,
  MAX_GENERATOR_ENTRIES,
  MAX_LABEL_CHARS,
  MAX_NAME_CHARS,
  MAX_SLICES,
  MAX_STEPS,
  MAX_TEXT_CHARS,
  PAN_MAX,
  VALUE_ABS_MAX,
} from 'client-v2/project/limits';
import { IMPORT_TEXT } from 'client-v2/project/import-text';
import {
  isSafeFileKey,
  isSafeLibraryPath,
  isSafeSoundUrl,
} from 'client-v2/project/sources';
import type {
  ControlState,
  ProjectDocument,
  SampleSource,
  ScopeValues,
  Snapshot,
  SnapshotScopeValues,
  StoredValue,
} from 'client-v2/project/schema';

/** Keys that must never be a key of anything in a document. */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);
const MAX_SOUND_NOTES = 3;
const PLAIN_DEPTH = 4;

export const isForbiddenKey = (key: string): boolean => FORBIDDEN_KEYS.has(key);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Deep equality of plain JSON values, whatever the order of keys. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (key) =>
      Object.hasOwn(b, key) &&
      sameValue(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
      ),
  );
}

class Changes {
  adjusted = false;
  readonly notes: string[] = [];
  #sounds = 0;

  soundLeftOut(name: string): void {
    if (++this.#sounds <= MAX_SOUND_NOTES) {
      this.notes.push(IMPORT_TEXT.soundLeftOut(name));
    }
  }

  finish(): string[] {
    if (this.#sounds > MAX_SOUND_NOTES) {
      this.notes.push(
        IMPORT_TEXT.soundsLeftOut(this.#sounds - MAX_SOUND_NOTES),
      );
    }
    if (this.adjusted) this.notes.push(IMPORT_TEXT.valuesAdjusted);
    return this.notes;
  }
}

function clamp(value: number, min: number, max: number, c: Changes): number {
  const out = Math.min(max, Math.max(min, value));
  if (out !== value) c.adjusted = true;
  return out;
}

/** A finite number within the most a stored number may be; anything else is not a number to keep. */
function num(value: unknown, c: Changes): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return clamp(value, -VALUE_ABS_MAX, VALUE_ABS_MAX, c);
}

function text(value: unknown, max: number, c: Changes): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.length > max) c.adjusted = true;
  return value.slice(0, max);
}

function numbers(value: unknown, c: Changes): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (value.length > MAX_STEPS) c.adjusted = true;
  return value.slice(0, MAX_STEPS).map((item) => num(item, c) ?? 0);
}

function lane(
  value: unknown,
  c: Changes,
): (number | boolean | null)[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (value.length > MAX_STEPS) c.adjusted = true;
  return value.slice(0, MAX_STEPS).map((item) => {
    if (typeof item === 'boolean') return item;
    return num(item, c) ?? null;
  });
}

function stored(value: unknown, c: Changes): StoredValue | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return text(value, MAX_TEXT_CHARS, c);
  if (Array.isArray(value)) return numbers(value, c);
  return num(value, c);
}

function gridLength(value: unknown, c: Changes): number | undefined {
  const n = num(value, c);
  return n === undefined
    ? undefined
    : clamp(Math.round(n), 1, GRID_LENGTH_LIMIT, c);
}

function swing(value: unknown, c: Changes): number | undefined {
  const n = num(value, c);
  return n === undefined ? undefined : clamp(n, 0, GRID_SWING_LIMIT, c);
}

/** Puts the entries that are not undefined into an object. */
function pick<T extends object>(entries: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) out[key] = value;
  }
  return out as T;
}

/** Plain data (a generator's dials) kept to numbers, booleans, short texts, and lists and records of them. */
function plain(value: unknown, depth: number, c: Changes): unknown {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return text(value, MAX_TEXT_CHARS, c);
  if (typeof value === 'number') return num(value, c);
  if (depth >= PLAIN_DEPTH) return undefined;
  if (Array.isArray(value)) {
    if (value.length > MAX_STEPS) c.adjusted = true;
    return value
      .slice(0, MAX_STEPS)
      .map((item) => plain(item, depth + 1, c) ?? 0);
  }
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.length > MAX_GENERATOR_ENTRIES) c.adjusted = true;
  const out: Record<string, unknown> = {};
  for (const [key, item] of entries.slice(0, MAX_GENERATOR_ENTRIES)) {
    if (isForbiddenKey(key)) continue;
    const kept = plain(item, depth + 1, c);
    if (kept !== undefined) out[key.slice(0, MAX_TEXT_CHARS)] = kept;
  }
  return out;
}

function controlState(value: unknown, c: Changes): ControlState | undefined {
  if (!isRecord(value)) return undefined;
  const options = isRecord(value['options']) ? value['options'] : undefined;
  const generator =
    options && isRecord(options['generator'])
      ? (plain(options['generator'], 0, c) as Record<string, unknown>)
      : undefined;
  const out: ControlState = pick({
    value: stored(value['value'], c),
  });
  if (out.value !== undefined && value['scripted'] === true) {
    out.scripted = true;
  }
  if (options) {
    const perStep = options['perStep'];
    const kept = pick<NonNullable<ControlState['options']>>({
      mode: text(options['mode'], MAX_TEXT_CHARS, c),
      sequence: text(options['sequence'], MAX_TEXT_CHARS, c),
      glide:
        num(options['glide'], c) === undefined
          ? undefined
          : clamp(num(options['glide'], c)!, 0, GLIDE_LIMIT, c),
      generator,
      length: gridLength(options['length'], c),
      step: text(options['step'], MAX_TEXT_CHARS, c),
      swing: swing(options['swing'], c),
      perStep: perStep === false ? false : text(perStep, MAX_TEXT_CHARS, c),
      stepValues: lane(options['stepValues'], c),
    });
    if (Object.keys(kept).length > 0) out.options = kept;
  }
  return out;
}

function scopeValues(value: unknown, c: Changes): ScopeValues {
  const controls: Record<string, ControlState> = {};
  const source =
    isRecord(value) && isRecord(value['controls']) ? value['controls'] : {};
  for (const [key, state] of Object.entries(source)) {
    if (isForbiddenKey(key)) continue;
    const kept = controlState(state, c);
    if (kept) controls[text(key, MAX_TEXT_CHARS, c)!] = kept;
  }
  return { controls };
}

/** A record by control key, each entry made by `one`; an entry it makes nothing of is left out. */
function byKey<T>(
  value: unknown,
  one: (item: unknown) => T | undefined,
  c: Changes,
): Record<string, T> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, T> = {};
  for (const [key, item] of Object.entries(value)) {
    if (isForbiddenKey(key)) continue;
    const kept = one(item);
    if (kept !== undefined) out[text(key, MAX_TEXT_CHARS, c)!] = kept;
  }
  return out;
}

function snapshotScope(value: unknown, c: Changes): SnapshotScopeValues {
  if (!isRecord(value)) return {};
  const level = num(value['level'], c);
  const pan = num(value['pan'], c);
  return pick<SnapshotScopeValues>({
    controls: byKey(
      value['controls'],
      (item) =>
        typeof item === 'boolean'
          ? item
          : typeof item === 'string'
            ? text(item, MAX_TEXT_CHARS, c)
            : num(item, c),
      c,
    ),
    patterns: byKey(value['patterns'], (item) => numbers(item, c), c),
    lanes: byKey(value['lanes'], (item) => lane(item, c), c),
    grid: byKey(
      value['grid'],
      (item) =>
        isRecord(item)
          ? pick({
              length: gridLength(item['length'], c),
              step: text(item['step'], MAX_TEXT_CHARS, c),
              swing: swing(item['swing'], c),
            })
          : undefined,
      c,
    ),
    sound: byKey(value['sound'], (item) => text(item, MAX_TEXT_CHARS, c), c),
    level:
      level === undefined ? undefined : clamp(level, LEVEL_MIN, LEVEL_MAX, c),
    pan: pan === undefined ? undefined : clamp(pan, -PAN_MAX, PAN_MAX, c),
    mute: typeof value['mute'] === 'boolean' ? value['mute'] : undefined,
    solo: typeof value['solo'] === 'boolean' ? value['solo'] : undefined,
  });
}

function snapshot(snap: Snapshot, c: Changes): Snapshot {
  const values: Record<string, SnapshotScopeValues> = {};
  for (const [scope, one] of Object.entries(snap.values)) {
    if (!isForbiddenKey(scope)) values[scope] = snapshotScope(one, c);
  }
  return {
    id: snap.id,
    name: text(snap.name, MAX_NAME_CHARS, c)!,
    scope: snap.scope,
    values,
    createdAt: text(snap.createdAt, MAX_TEXT_CHARS, c)!,
  };
}

/** One sound of the pool as it may be kept, or null where it is not from a place Euclip uses. */
function soundSource(value: unknown, c: Changes): SampleSource | null {
  if (!isRecord(value)) return null;
  const out: SampleSource = {};
  if (value['url'] !== undefined) {
    if (!isSafeSoundUrl(value['url'])) return null;
    out.url = value['url'];
  }
  if (value['library'] !== undefined) {
    if (!isSafeLibraryPath(value['library'])) return null;
    out.library = value['library'];
  }
  if (value['file'] !== undefined) {
    if (!isSafeFileKey(value['file'])) return null;
    out.file = value['file'];
  }
  const label = text(value['label'], MAX_LABEL_CHARS, c);
  if (label !== undefined) out.label = label;
  if (Array.isArray(value['slices'])) {
    if (value['slices'].length > MAX_SLICES) c.adjusted = true;
    out.slices = value['slices']
      .slice(0, MAX_SLICES)
      .filter(
        (item): item is number =>
          typeof item === 'number' &&
          Number.isFinite(item) &&
          item >= 0 &&
          item <= VALUE_ABS_MAX,
      );
  }
  return out;
}

/**
 * The document within the limits, and what the person should be told about. `doc` has been through
 * `isProjectDocument`.
 */
export function sanitiseProject(doc: ProjectDocument): {
  doc: ProjectDocument;
  notes: string[];
} {
  const c = new Changes();
  const samples: Record<string, SampleSource> = {};
  for (const [name, source] of Object.entries(doc.samples)) {
    const kept = soundSource(source, c);
    if (kept) samples[name] = kept;
    else c.soundLeftOut(name);
  }
  const out: ProjectDocument = {
    ...doc,
    name: text(doc.name, MAX_NAME_CHARS, c)!,
    bpm: clamp(doc.bpm, BPM_MIN, BPM_MAX, c),
    values: scopeValues(doc.values, c),
    tracks: doc.tracks.map((track) => {
      const { id, script, mute, solo } = track;
      return pick({
        id,
        name: text(track.name, MAX_NAME_CHARS, c),
        script,
        level: clamp(track.level, LEVEL_MIN, LEVEL_MAX, c),
        pan: clamp(track.pan, -PAN_MAX, PAN_MAX, c),
        mute,
        solo,
        values: scopeValues(track.values, c),
      });
    }),
    samples,
    snapshots: doc.snapshots.map((snap) => snapshot(snap, c)),
  };
  // (a document the app wrote comes back as the same object)
  return { doc: sameValue(out, doc) ? doc : out, notes: c.finish() };
}
