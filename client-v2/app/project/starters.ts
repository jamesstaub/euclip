import pkg from 'cracked-up/package.json';
import {
  DEFAULT_PROJECT_SCRIPT,
  SEND_CONTROLS,
  SEND_LINES,
  builtInSamples,
  newSlicedLoopTrack,
  newSynthTrack,
  samplerScript,
  withControlValue,
  withLane,
  withPattern,
  withSound,
} from 'client-v2/project/default-project';
import {
  SCHEMA_VERSION,
  controlKey,
  emptyValues,
  emptyArrangement,
  type ProjectDocument,
  type TrackDocument,
} from 'client-v2/project/schema';
import { STARTER_TEXTS, type StarterId } from 'client-v2/help/starters-text';

/**
 * The projects "New project" (and the welcome dialog) offer besides an empty one. Each is a document
 * made the way a person would have made it: a track from a template, a pattern set on its grid, a
 * lane painted. Nothing here is a special case the app knows about, so each is a project a person can
 * take apart. Every one builds with no script error (tests/unit/project/starters-test.ts).
 */
export interface Starter {
  id: StarterId;
  build(): ProjectDocument;
}

function project(
  id: StarterId,
  bpm: number,
  tracks: TrackDocument[],
): ProjectDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    name: STARTER_TEXTS[id].name,
    bpm,
    crackedUpVersion: pkg.version,
    script: DEFAULT_PROJECT_SCRIPT,
    values: emptyValues(),
    tracks,
    samples: builtInSamples(),
    snapshots: [],
    arrangement: emptyArrangement(),
    midiMappings: [],
  };
}

/** A sampler track playing one built-in sound, with the pattern on its grid. */
function sampler(
  id: string,
  sound: string,
  steps: readonly number[],
  chain?: string,
  controls?: string,
): TrackDocument {
  return withSound(
    withPattern(
      {
        id,
        name: sound,
        script: samplerScript(sound, steps.length, chain, controls),
        level: 1,
        pan: 0,
        values: emptyValues(),
      },
      'steps',
      steps,
    ),
    sound,
  );
}

const FOUR_ON_THE_FLOOR = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

function drumMachine(): ProjectDocument {
  return project('drum-machine', 120, [
    sampler('t-kick', 'kick', [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0]),
    sampler(
      't-snare',
      'snare',
      [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    ),
    sampler(
      't-hat',
      'hat',
      [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
      "  .gain({ id: 'level', gain: 0.4 })",
    ),
    sampler(
      't-clap',
      'clap',
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      "  .gain({ id: 'level', gain: 0.6 })",
    ),
  ]);
}

function slicedBreak(): ProjectDocument {
  return project('sliced-break', 120, [
    { ...newSlicedLoopTrack('break'), id: 't-break' },
  ]);
}

/** The bass's filter, as a lane: a cutoff of its own on the steps that play. */
const CUTOFF_LANE: readonly (number | null)[] = [
  600,
  null,
  null,
  2400,
  null,
  null,
  1200,
  null,
  3200,
  null,
  null,
  900,
  null,
  2000,
  null,
  null,
];

function synthLine(): ProjectDocument {
  const bass = withLane(
    { ...newSynthTrack('bass'), id: 't-bass' },
    '#synth › cutoff',
    CUTOFF_LANE,
  );
  return project('synth-line', 110, [
    bass,
    sampler('t-kick', 'kick', FOUR_ON_THE_FLOOR),
  ]);
}

/**
 * A sampler for every sound of the project, made in a loop from `sounds()` (ids hit0, hit1, ... by the
 * number the sound lists show). A slider of its own, `pick`, is the number of the one the steps play: a
 * value kept in the project like any control's. No sound is stored for the samplers: the script's own
 * choice is what plays (a sound picked in a waveform editor would take over for that sampler).
 *
 * "start all", "end all" and "loop all" are controls on the selector `sampler`, which matches every
 * sampler: one control, one value, applied to each of them (in seconds, as the sampler's own start and
 * end are). Because they own those parameters, each waveform editor's start, end and loop are these same
 * controls: moving a handle in any editor moves them for all. "choke" is a switch of its own that the
 * steps read: on, a step ends the sounding voices of the other samplers at its own time.
 */
const ROTATION_SCRIPT = `// Chain: a sampler for every sound of the project (sounds() lists them, 0 first)
sounds().forEach((name, i) => {
  __().sampler({ id: 'hit' + i, buffer: name }).to('channel');
});

// Controls: which sampler the steps play
const pick = slider('pick', {
  label: 'sound',
  min: 0,
  max: Math.max(1, sounds().length - 1),
  step: 1,
  default: 0,
});

// One control for every sampler: the selector 'sampler' matches them all
slider('sampler', 'start', { label: 'start all' });
slider('sampler', 'end', { label: 'end all' });
toggle('sampler', 'loop', { label: 'loop all' });

// Choke: when on, a step stops the other samplers' voices, at the step's time, before its own sound
const choke = toggle('choke', { label: 'choke', default: false });

// The one waveform editor shows the sampler the slider has chosen (on each step, the one it plays)
const wave = waveform('sampler');
const follow = (n) => wave.show('#hit' + Math.round(n));
follow(pick.value);
pick.onChange(follow);

// Sequences: each step plays the sampler the slider has chosen (its lane can choose one per step)
__.transport.sequence(
  'steps',
  { steps: 16, step: '1/16' },
  (ev) => {
    if (ev.value) {
      follow(pick.value);
      const n = Math.round(pick.value);
      if (choke.value) {
        sounds().forEach((_, i) => i !== n && __('#hit' + i).release({ at: ev.time }));
      }
      __('#hit' + n).trigger();
    }
  },
);

stepGrid('steps');
`;

function soundRotation(): ProjectDocument {
  return project('sound-rotation', 116, [
    withPattern(
      {
        id: 't-rotation',
        name: 'rotation',
        script: ROTATION_SCRIPT,
        level: 1,
        pan: 0,
        values: emptyValues(),
      },
      'steps',
      [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1],
    ),
  ]);
}

const ECHO_CHAIN = `  .lowpass({ id: 'filter', frequency: 8000, q: 1 })
  .tapedelay({ id: 'echo', time: '1/8d', feedback: 0.45, mix: 0.3 })
  .reverb({ id: 'room', mix: 0.3 })
  .gain({ id: 'level', gain: 0.8 })`;

const ECHO_CONTROLS = `slider('#filter', 'frequency');
slider('#echo', 'time');
slider('#echo', 'mix');
slider('#echo', 'feedback');
slider('#room', 'mix');
knob('#level', 'gain', { label: 'level' });
waveform('#sampler');`;

function effectsChain(): ProjectDocument {
  const clap = sampler(
    't-clap',
    'clap',
    [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0],
    ECHO_CHAIN,
    ECHO_CONTROLS,
  );
  // on single steps the filter closes and the echo opens: the tail of that hit is different
  const echo = withLane(clap, '#echo › mix', [
    null,
    null,
    null,
    null,
    0.15,
    null,
    null,
    null,
    null,
    null,
    null,
    0.6,
    0.8,
    null,
    null,
    null,
  ]);
  const filter = withLane(echo, '#filter › frequency', [
    null,
    null,
    null,
    null,
    6000,
    null,
    null,
    null,
    null,
    null,
    null,
    1800,
    3500,
    null,
    null,
    null,
  ]);
  return project('effects-chain', 118, [
    sampler('t-kick', 'kick', FOUR_ON_THE_FLOOR),
    filter,
  ]);
}

/**
 * A drum track with the send idiom (a reverb and a delay send, each a knob) and how much of each it
 * sends. The sends go to the `reverb` and `delay` buses of the project script every starter shares.
 */
function withSends(
  track: TrackDocument,
  reverb: number,
  delay: number,
): TrackDocument {
  const sent = {
    ...track,
    script: `${track.script}${SEND_LINES}${SEND_CONTROLS}\n`,
  };
  return withControlValue(
    withControlValue(sent, controlKey('#reverb-send', 'gain'), reverb),
    controlKey('#delay-send', 'gain'),
    delay,
  );
}

function sends(): ProjectDocument {
  const drums = drumMachine();
  const amounts: Record<string, [number, number]> = {
    't-kick': [0, 0],
    't-snare': [0.6, 0],
    't-hat': [0, 0.4],
    't-clap': [0.7, 0.5],
  };
  return project(
    'sends',
    120,
    drums.tracks.map((track) =>
      withSends(track, ...(amounts[track.id] ?? [0, 0])),
    ),
  );
}

/** An empty project: no tracks, the project script's master section. */
export function emptyProject(): ProjectDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    name: 'Untitled project',
    bpm: 120,
    crackedUpVersion: pkg.version,
    script: DEFAULT_PROJECT_SCRIPT,
    values: emptyValues(),
    tracks: [],
    samples: builtInSamples(),
    snapshots: [],
    arrangement: emptyArrangement(),
    midiMappings: [],
  };
}

export const STARTERS: readonly Starter[] = [
  { id: 'drum-machine', build: drumMachine },
  { id: 'sliced-break', build: slicedBreak },
  { id: 'synth-line', build: synthLine },
  { id: 'sound-rotation', build: soundRotation },
  { id: 'effects-chain', build: effectsChain },
  { id: 'sends', build: sends },
];
