/**
 * The project document: everything a project is, as one plain JSON value.
 *
 * Structure lives in code and values live here. A script creates nodes, chains and sequences, and
 * declares the controls it wants (`slider('#filter', 'frequency')`, `stepGrid('steps')`). What the user
 * then sets on those controls is stored here, next to the script, and never rewrites it. How the project
 * is being looked at (which pane, script or UI) is not here: that belongs to the person and the device
 * (see services/view.ts).
 */

import type { MidiMapping } from 'client-v2/midi/mapping';

/** Bumped whenever the shape below changes in a way old documents need migrating for. */
export const SCHEMA_VERSION = 9;

/** A parameter's value, or a step grid's pattern. */
export type StoredValue = number | boolean | string | number[];

/** What is stored for one declared control. */
export interface ControlState {
  /**
   * The control's value: a parameter's value in its own unit, or a step grid's steps. Absent until the
   * control is first moved (and after a reset): what the script itself says (the number in the node,
   * the steps in the `transport.sequence` call) is then the value, and is the default.
   */
  value?: StoredValue;
  /** Settings the user has changed on the control itself. */
  options?: ControlUserOptions;
}

export interface ControlUserOptions {
  /** the slider mode the user chose (see controls/modes.ts); absent: the declared or default one */
  mode?: string;
  /** with the mode `sequence-sync`: the named sequence of the script the speed is synced to */
  sequence?: string;
  /** seconds the parameter takes to get to where the control is put; absent: the script's (default 0) */
  glide?: number;
  /**
   * A step grid: the dials of the pattern generator last used on it (controls/generators.ts), so its
   * panel reopens where it was. The pattern itself is the grid's stored value; this is not a recipe.
   */
  generator?: Record<string, unknown>;
  /**
   * A step grid: how many steps its sequence has, and how long each is (`'1/16'`), where the person
   * has set them on the grid. Absent: as the script says (`steps: 16`, `step: '1/16'`).
   */
  length?: number;
  step?: string;
  /** A step grid: its swing, 0 (straight) to 0.75, where the person has set it. Absent: as the script says. */
  swing?: number;
  /**
   * A slider, knob or toggle: the sequence its lane follows, where the person has chosen one; absent:
   * the script's `perStep`, else the first sequence with a grid. (`false` is an earlier version's
   * "single value": its stored steps are not in play until a step is next set.)
   */
  perStep?: string | false;
  /**
   * Its lane: a value of its own for a step, in the parameter's own terms (as its single value is; a
   * toggle's true or false), or null where the step follows the single value. Absent: none has one.
   */
  stepValues?: (number | boolean | null)[];
}

/**
 * The values the user has set for what one script declares (a track's script, or the project script).
 */
export interface ScopeValues {
  /**
   * Declared controls by key (see `controlKey`, `stepGridKey`; a control of its own is keyed by its
   * name). An entry whose declaration is not in the script at the moment is kept, dormant, and applies
   * again if the declaration comes back.
   */
  controls: Record<string, ControlState>;
}

/** The key of a control bound to a parameter. The separator cannot appear in a parameter name. */
export function controlKey(selector: string, param: string): string {
  return `${selector} › ${param}`;
}

/** The key of the control for a bus's level: by the bus's name. */
export function busKey(bus: string): string {
  return controlKey(`bus ${bus}`, 'gain');
}

/** The key of a step grid: the grid of a named sequence. */
export function stepGridKey(sequence: string): string {
  return `stepGrid › ${sequence}`;
}

export interface TrackDocument {
  /** Made by the client when the track is added. Never reused, never shown; it names the track's scope. */
  id: string;
  name: string;
  /** The track's script: its chain, its sequences, the controls it declares. Runs in a scope of its own. */
  script: string;
  /** Channel strip: the level of the track's `channel` bus, as a gain (1 is unity). */
  level: number;
  /** Channel strip: -1 (left) to 1 (right). */
  pan: number;
  /** Channel strip: the track is silent. A value like level and pan; absent is off. */
  mute?: boolean;
  /** Channel strip: while any track is soloed, only the soloed tracks are heard (a muted one stays silent). */
  solo?: boolean;
  values: ScopeValues;
}

/**
 * A sound in the pool: where its audio comes from, and what belongs to the sound itself whichever
 * tracks play it (its slices).
 */
export interface SampleSource {
  /** A URL the app can fetch: one of the built-in sounds. */
  url?: string;
  /**
   * A file of the sound library, by its path there (`/Boss DR110/110KIK.mp3`). Where the library's
   * audio is fetched from is the app's to know (library/client.ts), not the document's.
   */
  library?: string;
  /**
   * One of the person's own files ("My sounds"): the key of its bytes on their shelf, which is kept
   * apart from any one project (project/storage.ts). The bytes are never in the document.
   */
  file?: string;
  /** For an added file: the name it had on the device. */
  label?: string;
  /**
   * Slice boundaries in seconds, ascending, from 0 to the length of the sound. Absent: the sound is
   * one slice. They are the sound's, so two tracks playing it share them.
   */
  slices?: number[];
}

/** The built-in two-bar loop: its name in the pool, its length and the slices it starts with (eighths). */
export const LOOP_SAMPLE = 'loop';
export const LOOP_SECONDS = 4;
export const LOOP_SLICES: readonly number[] = Array.from(
  { length: 17 },
  (_, index) => (LOOP_SECONDS * index) / 16,
);

/**
 * What a snapshot keeps of one scope (a track, or the project script): the stored values, sorted by
 * kind. Every record is by the control's key (see `controlKey`); a record or key that is absent was
 * not part of the snapshot, and recall leaves it as it is. Never scripts, never tempo.
 */
export interface SnapshotScopeValues {
  /** single values of declared controls: a parameter's number, a toggle's boolean, a select's choice */
  controls?: Record<string, number | boolean | string>;
  /** step grids' steps, by the grid's key */
  patterns?: Record<string, number[]>;
  /** lanes: the value each step holds (null: the step follows the single value) */
  lanes?: Record<string, (number | boolean | null)[]>;
  /** a step grid's shape: how many steps, how long each is, and its swing where it has one */
  grid?: Record<string, { length?: number; step?: string; swing?: number }>;
  /** the sound a sampler plays, by the sampler's control key: a name of the project's pool */
  sound?: Record<string, string>;
  /** the channel strip (tracks only) */
  level?: number;
  pan?: number;
  mute?: boolean;
  solo?: boolean;
}

/** A named copy of the project's values (see docs/plans/euclip-v2-relaunch.md, 6a). */
export interface Snapshot {
  /** `snap_3`: never reused within a project, so an arrangement can refer to it */
  id: string;
  name: string;
  /** PROJECT_SCOPE (every track and the project script), or one track's id */
  scope: string;
  /** by scope id: a track's id, or PROJECT_SCOPE for the project script's controls */
  values: Record<string, SnapshotScopeValues>;
  /** ISO 8601 */
  createdAt: string;
}

/** The longest a section may be, in bars. */
export const SECTION_BARS_MAX = 64;
/** What a new section is: four bars. */
export const SECTION_BARS_DEFAULT = 4;

/** How Play behaves: `loop` plays the pattern round (the arrangement is ignored), `song` walks the sections. */
export type PlayMode = 'loop' | 'song';

/** One place in the arrangement: a project-scope snapshot, held for some bars. Several may use one snapshot. */
export interface ArrangementSection {
  /** `sec_3`: never reused within an arrangement */
  id: string;
  snapshotId: string;
  /** 1 to SECTION_BARS_MAX */
  bars: number;
}

/** Snapshots placed in time (see docs/plans/euclip-v2-relaunch.md, 6a). One per project. */
export interface Arrangement {
  /** Loop (today's behaviour) or Song (the sections play in order). Stored with the project. */
  mode: PlayMode;
  /** after the last section, go back to the first (otherwise stop) */
  loop: boolean;
  sections: ArrangementSection[];
}

export function emptyArrangement(): Arrangement {
  return { mode: 'loop', loop: true, sections: [] };
}

function isMidiMappings(value: unknown): value is MidiMapping[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item['target'] === 'string' &&
        isRecord(item['source']) &&
        (item['source']['kind'] === 'cc' ||
          item['source']['kind'] === 'note' ||
          item['source']['kind'] === 'program') &&
        Number.isInteger(item['source']['number']) &&
        Number.isInteger(item['source']['channel']),
    )
  );
}

function isArrangement(value: unknown): value is Arrangement {
  return (
    isRecord(value) &&
    (value['mode'] === 'loop' || value['mode'] === 'song') &&
    typeof value['loop'] === 'boolean' &&
    Array.isArray(value['sections']) &&
    value['sections'].every(
      (sec: unknown) =>
        isRecord(sec) &&
        typeof sec['id'] === 'string' &&
        typeof sec['snapshotId'] === 'string' &&
        typeof sec['bars'] === 'number' &&
        Number.isInteger(sec['bars']) &&
        sec['bars'] >= 1 &&
        sec['bars'] <= SECTION_BARS_MAX,
    )
  );
}

export interface ProjectDocument {
  schemaVersion: typeof SCHEMA_VERSION;
  name: string;
  bpm: number;
  /** The version of cracked-up the scripts were last written against. */
  crackedUpVersion: string;
  /** The project script: buses, the master chain. Runs on the root scope, before the tracks. */
  script: string;
  /** The values set for what the project script declares. */
  values: ScopeValues;
  /** In the order they are listed. */
  tracks: TrackDocument[];
  /** The sample pool: the name scripts use (`buffer: 'kick'`) to its source. */
  samples: Record<string, SampleSource>;
  /** Named copies of the values, in the order they are listed. */
  snapshots: Snapshot[];
  /** The sections of a song, and whether Play walks them. */
  arrangement: Arrangement;
  /**
   * MIDI mappings: which message drives which control (see midi/mapping.ts). Part of the project, never of
   * a snapshot. A mapping whose target is not there now is kept: it works again if the target returns.
   */
  midiMappings: MidiMapping[];
}

/** The scope id of the project script (the engine's root scope). Track scopes use the track's id. */
export const PROJECT_SCOPE = 'project';

export function emptyValues(): ScopeValues {
  return { controls: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValues(value: unknown): value is ScopeValues {
  return isRecord(value) && isRecord(value['controls']);
}

/** Whether a value is a document of the current schema version. */
export function isProjectDocument(value: unknown): value is ProjectDocument {
  if (!isRecord(value)) return false;
  if (value['schemaVersion'] !== SCHEMA_VERSION) return false;
  if (
    typeof value['name'] !== 'string' ||
    typeof value['script'] !== 'string'
  ) {
    return false;
  }
  if (typeof value['bpm'] !== 'number' || !Number.isFinite(value['bpm'])) {
    return false;
  }
  if (!isValues(value['values']) || !isRecord(value['samples'])) return false;
  if (!Array.isArray(value['tracks'])) return false;
  if (!isArrangement(value['arrangement'])) return false;
  if (!isMidiMappings(value['midiMappings'])) return false;
  if (
    !Array.isArray(value['snapshots']) ||
    !value['snapshots'].every(
      (snap: unknown) =>
        isRecord(snap) &&
        typeof snap['id'] === 'string' &&
        typeof snap['name'] === 'string' &&
        typeof snap['scope'] === 'string' &&
        typeof snap['createdAt'] === 'string' &&
        isRecord(snap['values']),
    )
  ) {
    return false;
  }
  return value['tracks'].every(
    (track: unknown) =>
      isRecord(track) &&
      typeof track['id'] === 'string' &&
      typeof track['name'] === 'string' &&
      typeof track['script'] === 'string' &&
      typeof track['level'] === 'number' &&
      typeof track['pan'] === 'number' &&
      (track['mute'] === undefined || typeof track['mute'] === 'boolean') &&
      (track['solo'] === undefined || typeof track['solo'] === 'boolean') &&
      isValues(track['values']),
  );
}

/**
 * Version 1's values: step patterns by sequence name, each with the pattern the script had given
 * (`code`), which decided whether the stored one still applied.
 */
function valuesFromV1(values: unknown): unknown {
  if (!isRecord(values) || !isRecord(values['sequences'])) return values;
  const controls: Record<string, ControlState> = {};
  for (const [name, stored] of Object.entries(values['sequences'])) {
    if (isRecord(stored) && Array.isArray(stored['value'])) {
      controls[stepGridKey(name)] = { value: stored['value'] as number[] };
    }
  }
  return { controls };
}

/** Version 4's name for `stepGrid`, called as a function: the whole word, not a member or part of a longer name. */
const V4_SEQUENCER_CALL = /(?<![\w$.])sequencer(?=\s*\()/g;
const V4_SEQUENCER_KEY = 'sequencer › ';

function stepGridScript(script: unknown): unknown {
  return typeof script === 'string'
    ? script.replace(V4_SEQUENCER_CALL, 'stepGrid')
    : script;
}

function stepGridValues(values: unknown): unknown {
  if (!isRecord(values) || !isRecord(values['controls'])) return values;
  return {
    ...values,
    controls: Object.fromEntries(
      Object.entries(values['controls']).map(([key, state]) => [
        key.startsWith(V4_SEQUENCER_KEY)
          ? stepGridKey(key.slice(V4_SEQUENCER_KEY.length))
          : key,
        state,
      ]),
    ),
  };
}

/** What version 2's templates ended a track's chain with. */
const V2_TO_OUT = ".to('out')";

/**
 * Brings a stored document up to the current schema version, one version at a time. Returns null for
 * anything that is not a document this app wrote (or is from a newer version than this one knows):
 * that is ignored in favour of the default project rather than trusted.
 *
 *   1 -> 2   Controls are declared in scripts. A scope's `sequences` (step patterns, each with a copy of
 *            the script's pattern) become entries of its new `controls` record, keyed as step grids,
 *            without the copy. The scripts themselves are not edited: a version 1 script has no
 *            `stepGrid('…')` line, so its stored pattern is kept but dormant until one is added.
 *   2 -> 3   The bus Euclip makes for every track is called `channel`, not `out`. In track scripts the
 *            exact text `.to('out')` (what the app's own templates wrote) becomes `.to('channel')`.
 *            Nothing else in a script is touched: a script that spelled it another way sends to a bus
 *            that no longer exists, and its channel strip says so.
 *   3 -> 4   A sound in the pool can have slices and can be a file the person added. Nothing stored
 *            changes shape; the built-in two-bar loop joins the pool (unless something has its name).
 *   4 -> 5   The script function that declares a step grid is `stepGrid('name')`; it was called
 *            `sequencer`, which read too much like `__.transport.sequence`. In every script, calls of
 *            `sequencer(` as a whole word (not `my.sequencer(`, not `resequencer(`) become `stepGrid(`,
 *            and the stored patterns move from their `sequencer › name` keys to `stepGrid › name`.
 *            The old name is not kept as an alias.
 *   5 -> 6   A sound of the pool may be a file of the library. Nothing changes shape.
 *   6 -> 7   The document holds `snapshots`: named copies of the values. Old documents have none.
 *   7 -> 8   The document holds `arrangement`: Loop mode, repeat on, no sections.
 *   8 -> 9   The document holds `midiMappings`: none.
 */
export function migrateProject(value: unknown): ProjectDocument | null {
  if (!isRecord(value)) return null;
  let doc: Record<string, unknown> = value;
  if (doc['schemaVersion'] === 1) {
    doc = {
      ...doc,
      schemaVersion: 2,
      values: valuesFromV1(doc['values']),
      tracks: Array.isArray(doc['tracks'])
        ? doc['tracks'].map((track: unknown) =>
            isRecord(track)
              ? { ...track, values: valuesFromV1(track['values']) }
              : track,
          )
        : doc['tracks'],
    };
  }
  if (doc['schemaVersion'] === 2) {
    doc = {
      ...doc,
      schemaVersion: 3,
      tracks: Array.isArray(doc['tracks'])
        ? doc['tracks'].map((track: unknown) =>
            isRecord(track) && typeof track['script'] === 'string'
              ? {
                  ...track,
                  script: track['script'].replaceAll(
                    V2_TO_OUT,
                    ".to('channel')",
                  ),
                }
              : track,
          )
        : doc['tracks'],
    };
  }
  if (doc['schemaVersion'] === 3) {
    const samples = isRecord(doc['samples']) ? doc['samples'] : {};
    doc = {
      ...doc,
      schemaVersion: 4,
      samples:
        LOOP_SAMPLE in samples
          ? samples
          : {
              ...samples,
              [LOOP_SAMPLE]: {
                url: `/samples/${LOOP_SAMPLE}.wav`,
                slices: [...LOOP_SLICES],
              },
            },
    };
  }
  if (doc['schemaVersion'] === 4) {
    doc = {
      ...doc,
      schemaVersion: 5,
      script: stepGridScript(doc['script']),
      values: stepGridValues(doc['values']),
      tracks: Array.isArray(doc['tracks'])
        ? doc['tracks'].map((track: unknown) =>
            isRecord(track)
              ? {
                  ...track,
                  script: stepGridScript(track['script']),
                  values: stepGridValues(track['values']),
                }
              : track,
          )
        : doc['tracks'],
    };
  }
  if (doc['schemaVersion'] === 5) {
    // 6: a sound of the pool may be a file of the library (`library: path`). Nothing in a version 5
    // document changes; the number does, so that an older build does not open a project it would
    // play with sounds missing.
    doc = { ...doc, schemaVersion: 6 };
  }
  if (doc['schemaVersion'] === 6) {
    doc = { ...doc, schemaVersion: 7, snapshots: [] };
  }
  if (doc['schemaVersion'] === 7) {
    doc = { ...doc, schemaVersion: 8, arrangement: emptyArrangement() };
  }
  if (doc['schemaVersion'] === 8) {
    doc = { ...doc, schemaVersion: 9, midiMappings: [] };
  }
  return isProjectDocument(doc) ? doc : null;
}
