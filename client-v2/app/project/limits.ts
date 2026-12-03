/**
 * What a project document may hold. The numbers are the app's own ranges (what its controls allow), with
 * room where a script or a person may go past them; a document from a file or from storage is held to
 * them (see sanitise.ts). Nothing here decides how a script runs.
 */

/** The tempo range (the project bar's). */
export const BPM_MIN = 1;
export const BPM_MAX = 500;
/** The channel strip's level, as a gain: silence to a little above unity (controls/strip.ts). */
export const LEVEL_MIN = 0;
export const LEVEL_MAX = 1.5;
/** The channel strip's pan. */
export const PAN_MAX = 1;
/** Step grids: the most steps (controls/script-api.ts `GRID_LENGTH_MAX`), and the most swing. */
export const GRID_LENGTH_LIMIT = 64;
export const GRID_SWING_LIMIT = 0.75;
/** The longest glide, in seconds (controls/modes.ts `GLIDE_MAX`). */
export const GLIDE_LIMIT = 5;

/** The most a stored number may be, either way: no control comes near it. */
export const VALUE_ABS_MAX = 1_000_000;
/** The most steps a stored pattern or lane keeps. */
export const MAX_STEPS = 256;
/** The most slices a sound keeps. */
export const MAX_SLICES = 256;
/** The most entries a generator's dials keep. */
export const MAX_GENERATOR_ENTRIES = 64;

export const MAX_TRACKS = 64;
export const MAX_SAMPLES = 256;
export const MAX_SNAPSHOTS = 200;
export const MAX_SECTIONS = 500;
export const MAX_MIDI_MAPPINGS = 2000;
/** The most declared controls one script (or one snapshot of it) may have values for. */
export const MAX_CONTROLS = 2000;
/** The longest script, in characters. */
export const MAX_SCRIPT_CHARS = 500_000;
/** The longest name of a project, track or snapshot; of a sound's label; of a stored text; of an id. */
export const MAX_NAME_CHARS = 80;
export const MAX_LABEL_CHARS = 120;
export const MAX_TEXT_CHARS = 200;
export const MAX_ID_CHARS = 64;
/** How deep a document may nest. */
export const MAX_DEPTH = 24;
