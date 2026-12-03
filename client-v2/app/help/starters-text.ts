/**
 * Everything the starter projects say, as plain strings, so that translation is a matter of replacing
 * this file. (Project names are the starting names of a person's own project: they are kept in the
 * project, not looked up.)
 */

export const STARTERS_TEXT = {
  /** the New project panel */
  newProjectTitle: 'New project',
  newProjectBack: '← New project',
  /** the project menu's list of starters is a group with this name */
  startersGroupLabel: 'Start from',
  emptyName: 'Empty',
  emptyDescription: 'No tracks: add your own.',
  /** the welcome dialog's list of starters has this group name */
  welcomeStartersLabel: 'Or start from one of these',
} as const;

export interface StarterText {
  /** the project's name and the starter's label */
  name: string;
  description: string;
}

export const STARTER_TEXTS = {
  'drum-machine': {
    name: 'Drum machine',
    description: 'Four drum sounds on a step grid: kick, snare, hat and clap.',
  },
  'sliced-break': {
    name: 'Sliced break',
    description:
      'A two-bar loop cut into pieces, replayed in a new order by a slice lane.',
  },
  'synth-line': {
    name: 'Synth line',
    description:
      'A bass line on a synth: a pitch lane for a short melody (the steps without a pitch play the keyboard’s), a filter lane, and a kick.',
  },
  'sound-rotation': {
    name: 'Sound rotation',
    description:
      'A sampler for every sound of the project, made in a loop from sounds(); a slider chooses which one the steps play. Start all, end all and loop all each set one control for every sampler at once, and choke makes a step silence the other samplers, like a hi-hat group.',
  },
  'effects-chain': {
    name: 'Effects chain',
    description:
      'A clap through a filter, a tape delay and a reverb, with lanes that change the filter and the echo on single steps, and a kick.',
  },
  sends: {
    name: 'Sends',
    description:
      'The drum machine with a reverb and a delay knob on each track, sending to the two shared effects of the project script.',
  },
} as const satisfies Record<string, StarterText>;

export type StarterId = keyof typeof STARTER_TEXTS;
