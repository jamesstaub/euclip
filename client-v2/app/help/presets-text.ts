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
  'filter-sweep': {
    name: 'Filter sweep',
    description:
      'A roll of hats through a resonant lowpass that an LFO sweeps, in time with the tempo.',
  },
  dirt: {
    name: 'Dirt',
    description:
      'A snare through overdrive and a bitcrusher, dirtier on some steps than others.',
  },
  'echo-room': {
    name: 'Echo and room',
    description:
      'A clap through a tempo-synced delay and a reverb, all inside the track.',
  },
  'wobble-bass': {
    name: 'Wobble bass',
    description:
      'A synth bass with a pitch LFO of its own and a tempo-synced LFO on its cutoff.',
  },
  'auto-wah': {
    name: 'Auto-wah',
    description:
      'A lowpass that opens as the loop gets louder: a filter moved by its own sound.',
  },
  'drum-bus': {
    name: 'Drum bus',
    description:
      'Kick, snare and hat meet in a bus with a compressor and a parallel reverb; one level, mute and solo for all.',
  },
  'kit-chain': {
    name: 'Kit through one chain',
    description:
      'Four drums on four sequences of different lengths, all through one shared filter, drive and echo.',
  },
  'control-panel': {
    name: 'Control panel',
    description:
      'A snare with a control for each option: label, range, steps, values, unit, glide, a lane, a knob, a toggle.',
  },
  algorithmic: {
    name: 'Algorithmic pattern',
    description:
      'Sliders and a switch that write a Euclidean pattern into the grid, and a step callback that skips and accents hits.',
  },
  'grain-cloud': {
    name: 'Grain cloud',
    description:
      'The loop played in tiny overlapping grains, taken from a place that a slow LFO sweeps, read through a poll.',
  },
  'tuned-sampler': {
    name: 'Tuned sampler',
    description:
      'The cowbell played as a melody: a scale, a degree for each step and a transpose, worked out as playback speed.',
  },
  harmoniser: {
    name: 'Harmoniser',
    description:
      'The cowbell played as chords: every step plays all the notes of a chord, over a root that follows a progression.',
  },
} as const satisfies Record<string, PresetText>;

export type PresetId = keyof typeof PRESET_TEXTS;
