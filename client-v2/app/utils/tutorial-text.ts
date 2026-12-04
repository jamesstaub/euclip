/**
 * Everything the Tutorial page says, as plain strings: eight steps from the default project to a small
 * song. It loads when the page is opened, not with the app. The names of buttons and menu items are the
 * app's own words; tests/unit/help/tutorial-test.ts checks that the preset and starter names here are
 * real, and that every example runs in a project.
 */

/**
 * A script example. `replaces` is a line of the default project's kick track, which the example takes
 * the place of; `after` is a line it comes after. The test makes the script from them and runs it.
 */
export interface TutorialExample {
  caption: string;
  code: string;
  replaces?: string;
  after?: string;
}

export interface TutorialStep {
  id: string;
  heading: string;
  paragraphs: readonly string[];
  example?: TutorialExample;
}

export interface TutorialText {
  title: string;
  intro: string;
  stepsLabel: string;
  stepNumber: (n: number) => string;
  exampleLabel: (n: number) => string;
  steps: readonly TutorialStep[];
  nextHeading: string;
  next: { paragraphs: readonly string[]; aboutLink: string };
}

export const TUTORIAL_TEXT: TutorialText = {
  title: 'Tutorial',
  intro:
    'This page takes you from the first beat to a small song in seven steps. Keep it open beside the app and follow it there. The tour in the app’s Help menu points at parts of the screen; this is the same ground as something to read and follow.',
  stepsLabel: 'The steps',
  stepNumber: (n: number): string => `Step ${n}`,
  exampleLabel: (n: number): string => `Script for step ${n}`,
  steps: [
    {
      id: 'play',
      heading: 'Play the project that opens',
      paragraphs: [
        'Choose Just start in the welcome box, or open Euclip again. A new project has three tracks: kick, snare and hat. Press Play.',
        'Each row is a track, and each square in a row is a step. A lit step plays its sound when the loop comes round to it. The tempo box beside Play sets the beats per minute.',
      ],
    },
    {
      id: 'change',
      heading: 'Change a pattern and a control',
      paragraphs: [
        'Press a step to turn it on or off. The change is heard on the next time round.',
        'Now select a track by its number and open the Sound tab at the bottom of the screen. On a phone, press the bar at the bottom to open it first. Move a slider, for example the kick’s filter frequency, while it plays. Everything on this tab is a control that the track’s script declares.',
      ],
    },
    {
      id: 'script',
      heading: 'Open a track’s script and change one line',
      paragraphs: [
        'With the kick selected, press Script at the bottom. The script has three parts: a chain of nodes that make the sound, a sequence that plays it, and the controls it declares.',
        'Find the line that makes the lowpass filter, and change its numbers to the ones below. The sound changes after a short pause in your typing, and the filter’s slider follows. A mistake in a script shows as a message and the last working version keeps playing.',
      ],
      example: {
        caption: 'A darker, more resonant kick',
        code: ".lowpass({ id: 'filter', frequency: 600, q: 6 })",
        replaces: ".lowpass({ id: 'filter', frequency: 2000, q: 2 })",
      },
    },
    {
      id: 'preset',
      heading: 'Add a track from a preset',
      paragraphs: [
        'Press New in the bar at the top and choose Filter sweep, under Effects and LFO. A new track appears with its sound, a step grid and a script of its own.',
        'Select it and open its script. A preset is an ordinary track, so everything in it can be read and changed. Try another preset or two and read how each is written.',
      ],
    },
    {
      id: 'control',
      heading: 'Declare a control and give it a lane',
      paragraphs: [
        'A control exists because the script declares it. Open the kick’s script and add the line below at the end of the Controls part. A new slider appears on the Sound tab: where in the sound the sampler starts playing.',
        'Beside each control is a lane button. It opens a lane: a row of values, one for each step, drawn under the track’s step grid. Paint some steps and each of them starts the sound at a place of its own, while the other steps follow the slider.',
      ],
      example: {
        caption: 'A control for where the sound starts',
        code: "slider('#sampler', 'start', { mode: 'percent' });",
        after: "slider('#sampler', 'speed');",
      },
    },
    {
      id: 'snapshots',
      heading: 'Take two snapshots',
      paragraphs: [
        'Set the project up the way you want the first part of a song to sound. Press New snapshot, the camera button in the song box, to save a snapshot. Change some steps and controls, and save a second one.',
        'A snapshot holds the values: patterns, control settings and lanes. It does not hold scripts. Choose the Song tab above the tracks to see your snapshots as cards, and press a card to play that snapshot.',
        'Press Add to song on each card, first one and then the other. They become blocks on the timeline, and a block’s length is a number of bars. Turn on song mode in the song box and press Play: the song walks through the blocks in order.',
      ],
    },
    {
      id: 'export',
      heading: 'Keep your work',
      paragraphs: [
        'Your projects are kept in this browser as you work, and the project menu shows whether the project is saved. To keep a copy or take it to another browser, open the project menu and choose Export to file. It makes a file ending in .euclip.',
        'Import from file in the same menu opens such a file. A file opens with its scripts not run, until you press Trust this project, because a script is code.',
      ],
    },
  ],
  nextHeading: 'Where to go from here',
  next: {
    paragraphs: [
      'The script reference lists every function a script can call, each with an example. Open the project menu, then Help, then Script reference.',
      'New project in the project menu offers starters that show whole projects at work: Drum machine, Sliced break, Synth line, Sound rotation, Effects chain and Sends.',
      'The New button offers presets for single tracks, in groups from Basics to Multi-sequencer. Reading a preset’s script is a good way to learn how a thing is done.',
      'The Help menu has the tour, and the About page says where your work is kept and where to report a problem.',
    ],
    aboutLink: 'About Euclip',
  },
};
