import {
  newTrack,
  newSlicedLoopTrack,
  newSynthTrack,
} from 'client-v2/project/default-project';
import {
  autoWahTrack,
  dirtTrack,
  echoRoomTrack,
  filterSweepTrack,
  wobbleBassTrack,
} from 'client-v2/project/effect-presets';
import { drumBusTrack, kitChainTrack } from 'client-v2/project/routing-presets';
import {
  algorithmicTrack,
  controlPanelTrack,
  grainCloudTrack,
} from 'client-v2/project/ui-presets';
import {
  harmoniserTrack,
  tunedSamplerTrack,
} from 'client-v2/project/tuning-presets';
import type { TrackDocument } from 'client-v2/project/schema';
import {
  PRESET_GROUPS,
  PRESET_TEXTS,
  type PresetGroup,
  type PresetId,
} from 'client-v2/help/presets-text';

/**
 * A track preset: a ready-made track a person adds from the New menu.
 *
 * THE RULE: a preset is a track and nothing else. It has no project-script field and no sounds of its
 * own: it may use the built-in sounds (the pool every new project starts with) and nothing the project
 * script would have to declare. Anything that needs a project-level bus or a larger pool is a project
 * template (a starter: see starters.ts), not a preset. tests/unit/project/presets-test.ts builds every
 * preset into the default project, as it is, and plays it.
 */
export interface TrackPreset {
  id: PresetId;
  group: PresetGroup;
  /** the name shown (from the text module) */
  name: string;
  /** one line (from the text module) */
  description: string;
  /** the pool names it needs: all of them built-in sounds */
  sounds: readonly string[];
  /** a new track, with a fresh id; the name is the person's own (empty: the app names it) */
  build(name?: string): TrackDocument;
}

export const PRESETS: readonly TrackPreset[] = [
  {
    id: 'one-shot',
    group: 'basics',
    ...PRESET_TEXTS['one-shot'],
    sounds: ['kick'],
    build: (name = '') => newTrack(name),
  },
  {
    id: 'loop-slicer',
    group: 'basics',
    ...PRESET_TEXTS['loop-slicer'],
    sounds: ['loop'],
    build: (name = '') => newSlicedLoopTrack(name),
  },
  {
    id: 'synth',
    group: 'basics',
    ...PRESET_TEXTS.synth,
    sounds: [],
    build: (name = '') => newSynthTrack(name),
  },
  {
    id: 'filter-sweep',
    group: 'effects-lfo',
    ...PRESET_TEXTS['filter-sweep'],
    sounds: ['hat'],
    build: filterSweepTrack,
  },
  {
    id: 'dirt',
    group: 'effects-lfo',
    ...PRESET_TEXTS.dirt,
    sounds: ['snare'],
    build: dirtTrack,
  },
  {
    id: 'echo-room',
    group: 'effects-lfo',
    ...PRESET_TEXTS['echo-room'],
    sounds: ['clap'],
    build: echoRoomTrack,
  },
  {
    id: 'wobble-bass',
    group: 'effects-lfo',
    ...PRESET_TEXTS['wobble-bass'],
    sounds: [],
    build: wobbleBassTrack,
  },
  {
    id: 'auto-wah',
    group: 'effects-lfo',
    ...PRESET_TEXTS['auto-wah'],
    sounds: ['loop'],
    build: autoWahTrack,
  },
  {
    id: 'drum-bus',
    group: 'routing',
    ...PRESET_TEXTS['drum-bus'],
    sounds: ['kick', 'snare', 'hat'],
    build: drumBusTrack,
  },
  {
    id: 'kit-chain',
    group: 'multi-sequencer',
    ...PRESET_TEXTS['kit-chain'],
    sounds: ['kick', 'snare', 'hat', 'clap'],
    build: kitChainTrack,
  },
  {
    id: 'control-panel',
    group: 'ui-code',
    ...PRESET_TEXTS['control-panel'],
    sounds: ['snare'],
    build: controlPanelTrack,
  },
  {
    id: 'algorithmic',
    group: 'ui-code',
    ...PRESET_TEXTS.algorithmic,
    sounds: ['hat'],
    build: algorithmicTrack,
  },
  {
    id: 'grain-cloud',
    group: 'ui-code',
    ...PRESET_TEXTS['grain-cloud'],
    sounds: ['loop'],
    build: grainCloudTrack,
  },
  {
    id: 'tuned-sampler',
    group: 'tuning',
    ...PRESET_TEXTS['tuned-sampler'],
    sounds: ['cowbell'],
    build: tunedSamplerTrack,
  },
  {
    id: 'harmoniser',
    group: 'tuning',
    ...PRESET_TEXTS.harmoniser,
    sounds: ['cowbell'],
    build: harmoniserTrack,
  },
];

/** The preset a click on New Track (or the rail's +) adds. */
export const DEFAULT_PRESET_ID: PresetId = 'one-shot';

export function presetById(id: string): TrackPreset | undefined {
  return PRESETS.find((preset) => preset.id === id);
}

/** The presets by group, in the group order; a group with no preset is left out. */
export function presetGroups(): {
  group: PresetGroup;
  presets: TrackPreset[];
}[] {
  return PRESET_GROUPS.map((group) => ({
    group,
    presets: PRESETS.filter((preset) => preset.group === group),
  })).filter((entry) => entry.presets.length > 0);
}
