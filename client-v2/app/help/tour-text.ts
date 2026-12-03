/** Everything the tour says, as plain strings: one title and one sentence for each step. */
export const TOUR_TEXT = {
  menuItem: 'Tour',
  dialogLabel: 'Tour',
  close: 'Close',
  back: 'Back',
  next: 'Next',
  done: 'Done',
  /** the step counter: one message with its two numbers in it */
  stepCount: (step: number, total: number): string =>
    `Step ${step} of ${total}`,
} as const;

export interface TourStepText {
  title: string;
  body: string;
}

export const TOUR_STEP_TEXTS = {
  track: {
    title: 'A track',
    body: 'Each row is a track with its own sound and script. Its number selects it; the footer shows the selected track.',
  },
  grid: {
    title: 'The step grid',
    body: 'Tap a step to turn it on or off. The pattern plays in a loop.',
  },
  tabs: {
    title: 'Sound and sequence',
    body: 'The footer shows the selected track. Sound is its source and every processor, with their controls and the lane button of each. Sequence is its step grids. The channel strip beside them has gain, pan, mute and solo.',
  },
  view: {
    title: 'Sequence, Signal and Song',
    body: 'What the stage shows. Sequence shows each track’s steps. Signal shows the chain of nodes the sound passes through. Song shows the song’s timeline above and the snapshot cards below: a card plays that snapshot by hand, a block on the timeline plays the song, and you can drag a card onto the timeline to add a block. At the right is the song box. Its toggle turns song mode on, where Play walks the blocks (a violet mark on the Song tab says it is on). In snapshot mode its arrows step through the snapshots and its two cameras save a new one or update the current one. Playing a snapshot by hand puts you back in snapshot mode.',
  },
  script: {
    title: 'The script',
    body: 'Everything you see is declared here. Open the script to read it, change it, and watch the controls follow.',
  },
  menu: {
    title: 'The project menu',
    body: 'Projects, files, MIDI and Help live here. Help has this tour again, the script reference and the welcome.',
  },
} as const satisfies Record<string, TourStepText>;

export type TourStepId = keyof typeof TOUR_STEP_TEXTS;
