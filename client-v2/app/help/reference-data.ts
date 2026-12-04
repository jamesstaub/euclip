/**
 * The script reference's entries, in one place: what the panel shows and what the test checks against
 * the functions script-api.ts exposes. (The words for the panel's own parts are in reference-text.ts.)
 *
 * Keep `name` equal to the function's name: tests/unit/help/reference-test.ts fails for a function
 * without an entry and an entry without a function.
 */
export interface ReferenceOption {
  name: string;
  type: string;
  description: string;
}

/** The reference's sections, in order: each entry is in exactly one (labels are in reference-text.ts). */
export const REFERENCE_SECTION_IDS = [
  'controls',
  'editors',
  'sounds',
  'options',
  'tuning',
  'basics',
] as const;
export type ReferenceSectionId = (typeof REFERENCE_SECTION_IDS)[number];

export interface ReferenceEntry {
  name: string;
  section: ReferenceSectionId;
  /** takes the shared options (the Options section), besides any listed in `options` */
  sharedOptions?: boolean;
  signature: string;
  summary: string;
  options: readonly ReferenceOption[];
  /** two to four lines, as they would be written in a script */
  example: string;
}

const LABEL: ReferenceOption = {
  name: 'label',
  type: 'string',
  description:
    'What the control is called on screen. Default: the parameter’s name.',
};

/** The options slider and knob share (and the Options section lists). */
export const REFERENCE_OPTIONS: readonly ReferenceOption[] = [
  LABEL,
  {
    name: 'min',
    type: 'number',
    description:
      'The low end of the range. On a control with a name, default 0.',
  },
  {
    name: 'max',
    type: 'number',
    description:
      'The high end of the range. On a control with a name, default 1.',
  },
  {
    name: 'step',
    type: 'number',
    description: 'Stepped mode: the distance between values.',
  },
  {
    name: 'values',
    type: 'number[]',
    description: 'Stepped mode: the only values allowed.',
  },
  {
    name: 'mode',
    type: 'string',
    description:
      'The unit the control starts in; the person can change it from its menu. For a frequency "hz", "note" or "cents"; for a level "linear" or "decibels"; for a time "seconds", "ms" or "steps"; for a sampler’s start or end "seconds", "ms", "percent" or "slice"; for its speed "ratio", "semitones", "ratio-cents" or "sequence-sync". A delay’s time and an LFO’s rate also have "synced": a note length that follows the tempo, such as "1/8d", "1/4" or "1 bar", kept as text. A script that writes time: \'1/8d\' starts there.',
  },
  {
    name: 'glide',
    type: 'number | control',
    description:
      'Seconds the parameter takes to get to where the control is put, or a control of your own that says.',
  },
  {
    name: 'perStep',
    type: 'string | true',
    description:
      'The sequence the control’s lane follows: steps can hold values of their own. true is the script’s first.',
  },
  {
    name: 'sequence',
    type: 'string',
    description:
      'A sampler’s speed in the mode "sequence-sync": the named sequence of the script to sync to. Default: the script’s first.',
  },
];

const OWN_OPTIONS: readonly ReferenceOption[] = [
  {
    name: 'default',
    type: 'number',
    description: 'With a name: the value it starts at. Default: min.',
  },
  {
    name: 'unit',
    type: 'string',
    description:
      'With a name: its unit, one of "none", "hz", "gain", "seconds" or "ratio". Default: "none".',
  },
];

export const REFERENCE_FUNCTIONS: readonly ReferenceEntry[] = [
  {
    name: 'slider',
    section: 'controls',
    signature:
      'slider(target, param, options?)  |  slider(name, { min, max, default })',
    summary:
      'A slider for a node’s parameter, or, with a name, a control of its own. Returns the control: .value reads it, .set(v) moves it, and on a control of your own .onChange(fn) is called when the person moves it (by hand, by undo, or by recalling a snapshot; not when the script runs).',
    sharedOptions: true,
    options: OWN_OPTIONS,
    example: `slider('#filter', 'frequency', { mode: 'note' });
const density = slider('density', { min: 0, max: 1, default: 0.5 });`,
  },
  {
    name: 'knob',
    section: 'controls',
    signature:
      'knob(target, param, options?)  |  knob(name, { min, max, default })',
    summary: 'The same as slider, drawn as a dial.',
    sharedOptions: true,
    options: OWN_OPTIONS,
    example: `knob('#level', 'gain', { label: 'level' });`,
  },
  {
    name: 'toggle',
    section: 'controls',
    signature: 'toggle(target, param, options?)  |  toggle(name, { default })',
    summary:
      'An on or off switch for a true-or-false parameter, or, with a name, a switch of its own. Returns the control: .value, .set(on) and, on a switch of your own, .onChange(fn).',
    options: [
      LABEL,
      {
        name: 'default',
        type: 'boolean',
        description: 'With a name: whether it starts on.',
      },
    ],
    example: `toggle('#sampler', 'loop');
const fills = toggle('fills', { default: false });`,
  },
  {
    name: 'select',
    section: 'controls',
    signature: 'select(target, param, options?)',
    summary:
      'A menu for a parameter that takes one of a list of values, such as the sampler’s fadeShape (linear or hann).',
    options: [LABEL],
    example: `select('#sampler', 'fadeShape', { label: 'fade curve' });`,
  },
  {
    name: 'controls',
    section: 'controls',
    signature: 'controls()  |  controls(target, names?)',
    summary:
      'Declares controls in one line: with nothing, for everything the script has made; with a target, for its parameters (or only the names given). Each parameter gets the kind that suits it.',
    options: [],
    example: `controls();
controls('#kick', ['speed', 'start']);`,
  },
  {
    name: 'stepGrid',
    section: 'editors',
    signature: 'stepGrid(name, options?)',
    summary:
      'A step grid for a named sequence of this script. Put it after the __.transport.sequence call. Give the sequence a count ({ steps: 16 }) and the grid owns the pattern: it starts empty and keeps what is set in it. Give it a pattern ({ steps: [1, 0, 0, 0] }) and that is the default. The step count, step length and swing written in the sequence are the defaults for its Length, Step and Swing dials. In the script swing is the library’s own option: 0.5 is straight, 0.667 a triplet feel, and a value outside 0 to 1 is an error. The Swing dial shows the amount past straight, 0 to 75%. Returns the grid: .value reads the pattern and .set(steps) writes a new one, into the sequence and into the project like a hand edit (stored, but not a step to undo), so a slider’s onChange can rewrite the pattern.',
    options: [
      LABEL,
      {
        name: 'view',
        type: 'string',
        description: 'How its steps are drawn: "toggles".',
      },
    ],
    example: `__.transport.sequence('steps', { steps: 16, step: '1/16', swing: 0.6 }, () => {});
const grid = stepGrid('steps');
grid.set([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);`,
  },
  {
    name: 'waveform',
    section: 'editors',
    signature: 'waveform(target, options?)',
    summary:
      "A waveform editor for a sampler, in the track’s source pane: start, end, loop points, slices and which sound it plays. With several samplers one editor shows at a time, chosen from a list; the call returns the editor, and .show('#hit3') shows that sampler’s (what is on screen only: nothing is stored, a sampler with no editor is ignored). A control of your own has .onChange(fn), called when the person moves it.",
    options: [LABEL],
    example: `const wave = waveform('sampler');
wave.show('#hit3');`,
  },
  {
    name: 'synth',
    section: 'editors',
    signature: 'synth(target, options?)',
    summary:
      'A synth editor for an oscillator or a synth macro: a scope, a keyboard that sets its pitch and plays it, and its other controls.',
    options: [
      LABEL,
      {
        name: 'pitch',
        type: 'string',
        description: 'The parameter the keyboard sets. Default: "frequency".',
      },
    ],
    example: `synth('#synth');
slider('#synth', 'cutoff');`,
  },
  {
    name: 'sounds',
    section: 'sounds',
    signature: 'sounds()',
    summary:
      'The names of the project’s sounds, as an array of strings in the order the sound lists show them (0 first, the number beside each name). A new array every call. An index past the end is undefined, and a sampler given undefined has no sound. A script that calls it runs again when sounds are added, removed or renamed. A sound picked for a sampler in its waveform editor is the person’s choice and wins over the script’s buffer, until the buffer you write for that sampler changes (a different name, or one where there was none): editing it forgets that sampler’s pick, so your sound plays. The pick also survives the pool changing, which can make sounds()[1] another name. Reset in the editor goes back to the script’s sound.',
    options: [],
    example: `sounds().slice(0, 3).forEach((name, i) => {
  __().sampler({ id: 'hit' + i, buffer: name }).to('channel');
});`,
  },
];

/**
 * The tuning helpers of cracked-up, which are in scope in every script beside the controls. Keep `name`
 * equal to the helper's name: the test checks each is one the scripts have, and runs its example.
 */
export const REFERENCE_TUNING: readonly ReferenceEntry[] = [
  {
    name: 'noteToPitch',
    section: 'tuning',
    signature: 'noteToPitch(name)',
    summary:
      "A note name as a MIDI note number: letters a to g, # or s for a sharp, b for a flat, then an optional octave (4 if left out). C4 is 60, so 'a4' is 69 and 'bb3' is 58. A name that is not one gives NaN.",
    options: [],
    example: `noteToPitch('c4');
noteToPitch('bb3');`,
  },
  {
    name: 'noteToFreq',
    section: 'tuning',
    signature: 'noteToFreq(name)',
    summary: "A note name as a frequency in Hz. 'a4' is 440.",
    options: [],
    example: `__().sine({ id: 'osc', frequency: noteToFreq('a2') }).to('channel');`,
  },
  {
    name: 'semitonesToSpeed',
    section: 'tuning',
    signature: 'semitonesToSpeed(semitones)',
    summary:
      'The playback speed that plays a sample some semitones higher (lower, if negative): 12 gives 2, -12 gives 0.5. Fractions work. A sampler’s speed is a ratio, so this is how a sampler plays a note.',
    options: [],
    example: `__('#sampler').trigger({ speed: semitonesToSpeed(7) });`,
  },
  {
    name: 'speedToSemitones',
    section: 'tuning',
    signature: 'speedToSemitones(speed)',
    summary:
      'The other way round: a playback speed as semitones, with a fraction where there is one. 2 gives 12.',
    options: [],
    example: `speedToSemitones(1.5);`,
  },
  {
    name: 'speedBetween',
    section: 'tuning',
    signature: 'speedBetween(from, to)',
    summary:
      "The speed that retunes a sample recorded at one note to another. Each end is a note name or a MIDI number. 'c3' to 'c4' gives 2.",
    options: [],
    example: `__('#sampler').trigger({ speed: speedBetween('c3', 'e3') });`,
  },
  {
    name: 'scales',
    section: 'tuning',
    signature: 'scales(name)',
    summary:
      'The notes of a scale as semitones above its first note. Names: major, minor, wholetone, overtone, lydian, mixolydian, ionian, dorian, phrygian, locrian, aeolian (the same as minor), harmonic_minor, melodic_minor (the ascending form), major_pentatonic, minor_pentatonic, blues and chromatic.',
    options: [],
    example: `const notes = scales('dorian');
__('#sampler').trigger({ speed: semitonesToSpeed(notes[2]) });`,
  },
  {
    name: 'chords',
    section: 'tuning',
    signature: 'chords(name)',
    summary:
      'The notes of a chord as semitones above its root. Names: major, minor, seventh, ninth, major_seventh, minor_seventh, suspended, diminished, eleventh and thirteenth.',
    options: [],
    example: `chords('minor_seventh').forEach((note) => {
  __('#sampler').trigger({ speed: semitonesToSpeed(note) });
});`,
  },
];

/** The little of cracked-up the templates use, in the shape of a template. */
export const REFERENCE_BASICS: ReferenceEntry = {
  name: 'chain',
  section: 'basics',
  signature:
    "__()  .to('channel')  __.transport.sequence(name, { steps, step }, callback)",
  summary:
    "__() starts a chain of nodes, each call adds one; .to('channel') sends the chain to the track’s channel strip, or .to('reverb') to a bus by name (a new project has reverb and delay buses in its project script); __.transport.sequence calls back on every step, and the callback triggers a node. On a bus, bus.send() starts a chain fed a copy of the bus’s output, and bus.detach() sends the bus nowhere.",
  options: [],
  example: `__()
  .sampler({ id: 'sampler' })
  .to('channel');
__.transport.sequence('steps', { steps: 16, step: '1/16' }, (ev) => {
  if (ev.value) __('#sampler').trigger();
});`,
};

/**
 * Nodes' own calls that are worth a line here, in the "Sound basics" section after the chain: not
 * functions of Euclip's (the first test does not look for them), so each example is only compiled, and
 * `tests/unit/help/reference-test.ts` runs them in a project.
 */
export const REFERENCE_NODES: readonly ReferenceEntry[] = [
  {
    name: 'poll',
    section: 'basics',
    signature:
      "__().lfo({ … }).poll({ id, interval, mode })  __('#id').first().on('value', fn)",
    summary:
      "Experimental: it may change, and an exported WAV does not hear what a step reads from it. Reads the signal passing through it at a fixed rate and gives the readings to your code: .on('value', (value, time) => …) for each, or .value for the latest. Put it at the end of an LFO's chain (it makes no sound) to make a control, a pattern or a step follow it. interval is in milliseconds or a note length, and Euclip holds it at 30 ms or more: a shorter number, or a note length that comes to less at the tempo, is held at 30. mode: 'last' (the sample at that moment), 'peak' or 'rms'. A .set() on a control or a step grid made by code running on its own (a poll listener, a step callback, a timer) moves the sound and the screen at once, but is written into the project only about every half second (and when you save, export or take a snapshot), is not a step to undo, and does not make a snapshot show as changed; moving the control by hand does. To move an audio parameter, modulate it directly (chain an lfo into it, or .modulate()) rather than polling and setting: a poll is for code and the screen.",
    options: [
      {
        name: 'interval',
        type: 'number | string',
        description:
          'Milliseconds between readings (50 by default, 30 at the least), or a note length such as "1/16".',
      },
      {
        name: 'mode',
        type: 'string',
        description:
          '"last" (default), "peak" (the largest size since the last reading) or "rms" (its loudness).',
      },
      {
        name: 'active',
        type: 'boolean',
        description: 'false stops the readings; the signal still passes.',
      },
    ],
    example: `__().lfo({ frequency: 0.2 }).poll({ id: 'watch', interval: 50 });
const seen = slider('seen', { min: -1, max: 1 });
__('#watch').first().on('value', (value) => seen.set(value));`,
  },
  {
    name: 'fades',
    section: 'basics',
    signature:
      'sampler({ fadeIn, fadeOut, fadeShape })  trigger({ fadeIn, fadeOut, fadeShape })',
    summary:
      "Every sampler voice fades in over fadeIn (2 ms) and out over fadeOut (5 ms), so a cut or the edge of a region does not click; 0 for both gives hard edges. fadeShape is 'linear' or 'hann' (a raised cosine, smoother: the usual window for grains). Set them on the sampler, or on one trigger, which wins. Short overlapping voices make grains: choke: false, and enough voices.",
    options: [],
    example: `__().sampler({ id: 'grain', buffer: 'loop', choke: false, voices: 16 }).to('channel');
__('#grain').trigger({ start: 0.5, duration: 0.1, fadeIn: 0.05, fadeOut: 0.05, fadeShape: 'hann' });`,
  },
];
