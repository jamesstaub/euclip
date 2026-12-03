/** What the person is told when a project from a file or storage is held to what Euclip allows. */

const shown = (name: string): string =>
  name.length > 32 ? `${name.slice(0, 32)}…` : name;

export const IMPORT_TEXT = {
  soundLeftOut: (name: string): string =>
    `The sound "${shown(name)}" was left out: it does not come from a place Euclip uses.`,
  soundsLeftOut: (count: number): string =>
    `${count} more sounds were left out for the same reason.`,
  fileNotAudio: (name: string): string =>
    `The sound "${shown(name)}" in this file was left out: it is not an audio file Euclip reads.`,
  valuesAdjusted:
    'Some numbers in this file were outside what Euclip allows. They were brought within range.',
  notAProject:
    'The project in this file is not one this version of Euclip can open.',
} as const;
