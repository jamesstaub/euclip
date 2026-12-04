/**
 * Snapshots: named copies of a project's values (never scripts, never tempo). Pure functions over the
 * document: taking the present values, working out what recalling a snapshot comes to, and whether
 * the present values still match. The rules are those of docs/plans/euclip-v2-relaunch.md, 6a.
 */
import { BUFFER_OPTION } from 'client-v2/controls/declarations';
import type { Operation } from 'client-v2/project/operations';
import {
  PROJECT_SCOPE,
  type ControlState,
  type ProjectDocument,
  type ScopeValues,
  type Snapshot,
  type SnapshotScopeValues,
  type StoredValue,
} from 'client-v2/project/schema';

const SOUND_SUFFIX = ` › ${BUFFER_OPTION}`;

/** What a grid keeps of its shape. `swing` joins when grids have it. */
const GRID_OPTIONS = ['length', 'step', 'swing'] as const;

/** The scopes of a document: the project script's, then every track. */
function scopesOf(
  doc: ProjectDocument,
): { id: string; values: ScopeValues; track?: ProjectDocument['tracks'][0] }[] {
  return [
    { id: PROJECT_SCOPE, values: doc.values },
    ...doc.tracks.map((track) => ({
      id: track.id,
      values: track.values,
      track,
    })),
  ];
}

/** The values one scope's controls hold, sorted by kind. Empty kinds are left out. */
function captureControls(values: ScopeValues): SnapshotScopeValues {
  const out: SnapshotScopeValues = {};
  for (const [key, state] of Object.entries(values.controls)) {
    const value = state.value;
    if (Array.isArray(value)) {
      (out.patterns ??= {})[key] = [...value];
    } else if (typeof value === 'string' && key.endsWith(SOUND_SUFFIX)) {
      (out.sound ??= {})[key] = value;
    } else if (value !== undefined) {
      (out.controls ??= {})[key] = value;
    }
    const options = state.options;
    if (options?.stepValues) (out.lanes ??= {})[key] = [...options.stepValues];
    if (options) {
      const grid: Record<string, number | string> = {};
      for (const name of GRID_OPTIONS) {
        const option = (options as Record<string, unknown>)[name];
        if (typeof option === 'number' || typeof option === 'string') {
          grid[name] = option;
        }
      }
      if (Object.keys(grid).length > 0) (out.grid ??= {})[key] = grid;
    }
  }
  return out;
}

/**
 * The present values of the project (scope PROJECT_SCOPE: the project script's controls and every
 * track) or of one track.
 */
export function captureValues(
  doc: ProjectDocument,
  scope: string,
): Snapshot['values'] {
  const values: Snapshot['values'] = {};
  for (const { id, values: controls, track } of scopesOf(doc)) {
    if (scope !== PROJECT_SCOPE && id !== scope) continue;
    const captured = captureControls(controls);
    if (track) {
      captured.level = track.level;
      captured.pan = track.pan;
      captured.mute = Boolean(track.mute);
      captured.solo = Boolean(track.solo);
    }
    values[id] = captured;
  }
  return values;
}

/** What the scripts give controls that the project holds nothing for, by scope id (see `withEffective`). */
export type Effective = (scopeId: string) => Record<string, ControlState>;

/**
 * The document with the effective values written in where the project holds none: a control never
 * moved has the script's value, and a snapshot must keep that (or recalling it would leave a control
 * where it was moved to). Stored values win, option by option. Only for taking and comparing: the
 * result is never the project's document.
 */
export function withEffective(
  doc: ProjectDocument,
  effective: Effective,
): ProjectDocument {
  const fill = (id: string, values: ScopeValues): ScopeValues => {
    const controls = { ...values.controls };
    for (const [key, given] of Object.entries(effective(id))) {
      const stored = controls[key];
      const options = { ...given.options, ...stored?.options };
      const state: ControlState = { ...given, ...stored };
      if (Object.keys(options).length > 0) state.options = options;
      controls[key] = state;
    }
    return { ...values, controls };
  };
  return {
    ...doc,
    values: fill(PROJECT_SCOPE, doc.values),
    tracks: doc.tracks.map((track) => ({
      ...track,
      values: fill(track.id, track.values),
    })),
  };
}

/** The next free id: `snap_1`, `snap_2`, … Ids of deleted snapshots are not reused while a later one stands. */
export function newSnapshotId(doc: ProjectDocument): string {
  let highest = 0;
  for (const snapshot of doc.snapshots) {
    const n = /^snap_(\d+)$/.exec(snapshot.id)?.[1];
    if (n !== undefined) highest = Math.max(highest, Number(n));
  }
  return `snap_${highest + 1}`;
}

export function findSnapshot(
  doc: ProjectDocument,
  id: string,
): Snapshot | undefined {
  return doc.snapshots.find((snapshot) => snapshot.id === id);
}

/** Whether a control is declared by a scope's running script (when that is known). */
export type DeclaredCheck = (scopeId: string, key: string) => boolean;

function sameJson(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** The control-level operations that bring one scope's controls to a snapshot's values. */
function controlOperations(
  scopeId: string,
  have: ScopeValues,
  want: SnapshotScopeValues,
  declared: DeclaredCheck | undefined,
  skipScripted = false,
): Operation[] {
  const ops: Operation[] = [];
  // (a key whose control is not declared now is ignored: it stays in the snapshot, not in the project)
  const known = (key: string): boolean => declared?.(scopeId, key) ?? true;
  const values: Record<string, StoredValue | undefined> = {};
  const groups: Record<string, StoredValue>[] = [
    want.controls ?? {},
    want.patterns ?? {},
    want.sound ?? {},
  ];
  for (const group of groups) Object.assign(values, group);
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || !known(key)) continue;
    // (a value script code put there on its own is not the person's change: see `differsFromPresent`)
    if (skipScripted && have.controls[key]?.scripted) continue;
    if (sameJson(have.controls[key]?.value, value)) continue;
    ops.push({ type: 'setControlValue', scope: scopeId, key, value });
  }
  const options: Record<string, Record<string, unknown>> = {};
  for (const [key, steps] of Object.entries(want.lanes ?? {})) {
    if (known(key)) options[key] = { stepValues: [...steps] };
  }
  for (const [key, grid] of Object.entries(want.grid ?? {})) {
    if (known(key)) options[key] = { ...options[key], ...grid };
  }
  for (const [key, change] of Object.entries(options)) {
    const state: ControlState | undefined = have.controls[key];
    const now = (state?.options ?? {}) as Record<string, unknown>;
    if (Object.entries(change).every(([name, v]) => sameJson(now[name], v))) {
      continue;
    }
    ops.push({
      type: 'setControlOptions',
      scope: scopeId,
      key,
      options: change,
    });
  }
  return ops;
}

/**
 * What recalling a snapshot comes to, as operations on the present document. The rules (6a):
 * - a key the snapshot lacks keeps its present value (nothing is reset);
 * - a key whose control is not declared now is ignored (`declared` says; without it all apply);
 * - a track the snapshot does not know, or one added since, is untouched, as is a track removed since;
 * - a track-scope snapshot touches only its own track.
 * Only what differs is returned: recalling what is already so is no operations.
 */
export function recallOperations(
  doc: ProjectDocument,
  snapshot: Snapshot,
  declared?: DeclaredCheck,
  skipScripted = false,
): Operation[] {
  const ops: Operation[] = [];
  for (const { id, values, track } of scopesOf(doc)) {
    if (snapshot.scope !== PROJECT_SCOPE && id !== snapshot.scope) continue;
    const want = snapshot.values[id];
    if (!want) continue;
    ops.push(...controlOperations(id, values, want, declared, skipScripted));
    if (track) {
      if (want.level !== undefined && want.level !== track.level) {
        ops.push({ type: 'setTrackLevel', id, level: want.level });
      }
      if (want.pan !== undefined && want.pan !== track.pan) {
        ops.push({ type: 'setTrackPan', id, pan: want.pan });
      }
      if (want.mute !== undefined && want.mute !== Boolean(track.mute)) {
        ops.push({ type: 'setTrackMute', id, mute: want.mute });
      }
      if (want.solo !== undefined && want.solo !== Boolean(track.solo)) {
        ops.push({ type: 'setTrackSolo', id, solo: want.solo });
      }
    }
  }
  return ops;
}

/** The sounds (pool names) a snapshot names, for those of its tracks that still exist. */
export function soundsOf(doc: ProjectDocument, snapshot: Snapshot): string[] {
  const names = new Set<string>();
  for (const { id } of scopesOf(doc)) {
    if (snapshot.scope !== PROJECT_SCOPE && id !== snapshot.scope) continue;
    for (const name of Object.values(snapshot.values[id]?.sound ?? {})) {
      if (name in doc.samples) names.add(name);
    }
  }
  return [...names];
}

/**
 * Whether the present values differ from a snapshot's, on what the snapshot has (what recalling it
 * would change). A control declared since, or a track added since, does not make it "changed". Nor
 * does a control whose present value script code put there on its own (`ControlState.scripted`: a poll
 * listener keeps moving it); a manual move clears that, and then it counts. Recalling applies every value.
 */
export function differsFromPresent(
  doc: ProjectDocument,
  snapshot: Snapshot,
  declared?: DeclaredCheck,
): boolean {
  return recallOperations(doc, snapshot, declared, true).length > 0;
}
