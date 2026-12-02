/**
 * Everything the track presets say, as plain strings, so that translation is a matter of replacing this
 * file. (A track made from a preset starts with no name of its own: the app names it from its sound.)
 */

/** The groups of the New menu, in the order they are shown; a group with no preset is not shown. */
export const PRESET_GROUPS = [
  'basics',
  'effects-lfo',
  'routing',
  'ui-code',
  'tuning',
  'multi-sequencer',
] as const;

export type PresetGroup = (typeof PRESET_GROUPS)[number];

export const PRESET_GROUP_TITLES: Record<PresetGroup, string> = {
  basics: 'Basics',
  'effects-lfo': 'Effects and LFO',
  routing: 'Routing',
  'ui-code': 'UI and code',
  tuning: 'Tuning',
  'multi-sequencer': 'Multi-sequencer',
};

export const PRESETS_TEXT = {
  /** the New menu's label for assistive tech */
  menuLabel: 'Kinds of track',
  /** the button that opens it */
  openLabel: 'Choose a kind of track',
} as const;

export interface PresetText {
  name: string;
  /** one line */
  description: string;
}

export const PRESET_TEXTS = {
  'one-shot': {
    name: 'One-shot',
    description: 'One sound on a step grid, with level and speed.',
  },
  'loop-slicer': {
    name: 'Loop slicer',
    description:
      'A loop cut into slices; each step plays the slice you give it.',
  },
  synth: {
    name: 'Synth',
    description: 'A one-voice synth played by a step grid, with a keyboard.',
  },
} as const satisfies Record<string, PresetText>;

export type PresetId = keyof typeof PRESET_TEXTS;
