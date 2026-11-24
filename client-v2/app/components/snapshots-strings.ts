/**
 * Every word the Song view (the timeline and the snapshot cards) and the track menu's entry show or
 * announce, in one place, so that translating the app later is a matter of this module.
 */
export const SNAPSHOT_STRINGS = {
  /** the project bar's third option, and the view's name */
  song: 'Song',
  songShow: 'Show the song',
  /** the view's two regions */
  snapshots: 'Snapshots',
  tracks: 'Tracks',
  /** the settings menu, top right */
  settings: 'Snapshot settings',
  quantise: 'Recall quantise',
  quantiseBar: 'Bar',
  quantiseOff: 'Off',
  /** the first card of the grid */
  save: 'New snapshot',
  saveLabel: 'New snapshot: save the present state',
  /** a card */
  cardLabel: (what: string, name: string, state: string | null): string =>
    `${what}, ${name}${state ? `, ${state}` : ''}`,
  whatProject: (letter: string): string => `Snapshot ${letter}`,
  whatTrack: (order: number): string => `Track ${order}`,
  whatGone: 'Track gone',
  letterOfTrack: (order: number): string => String(order),
  letterOfGone: '–',
  menuFor: (name: string): string => `Menu for ${name}`,
  rename: 'Rename',
  renameField: 'Snapshot name',
  menuUpdate: 'Update',
  remove: 'Delete',
  update: 'Update',
  updateLabel: (name: string): string =>
    `Update ${name} with the present values`,
  addToSong: 'Add to song',
  addToSongLabel: (name: string): string => `Add ${name} to the song`,
  /** the track row menu's entry */
  saveTrack: 'Save track snapshot',
  /** what the card's mark says (a fixed box) */
  markCurrent: 'Now',
  markChanged: 'Changed',
  markArmed: 'Next bar',
  defaultName: (n: number): string => `Snapshot ${n}`,
  defaultTrackName: (track: string, n: number): string => `${track} ${n}`,
  stateCurrent: 'current',
  stateChanged: 'current, changed since',
  stateArmed: 'armed: recalls at the next bar. Press again to cancel',
  /** deleting a snapshot that sections stand on: asked in the card itself */
  deleteUsed: (sections: number): string =>
    sections === 1 ? 'Removes 1 section' : `Removes ${sections} sections`,
  deleteAsk: (name: string, sections: number): string =>
    `Delete ${name}? It also removes ${sections === 1 ? '1 section' : `${sections} sections`} of the song`,
  deleteConfirm: 'Delete',
  deleteCancel: 'Keep',
  /** the song */
  timeline: 'Sections',
  playMode: 'Play',
  modeLoop: 'Loop',
  modeSong: 'Song',
  modeLoopLabel: 'Loop: play the present pattern round, ignoring the song',
  modeSongLabel: 'Song: play the sections in order',
  /** the Song button when no section has a snapshot to play */
  modeSongUnavailableLabel: 'Song: add a section to the song first',
  /** the readout beside the switch: the section and its bar while the song plays, else where Play starts */
  whereLabel: 'Song position',
  whereSection: (letter: string): string => letter,
  wherePlaying: (letter: string, bar: number, bars: number): string =>
    `${letter} ${bar}/${bars}`,
  whereLabelSection: (letter: string): string =>
    `Play starts at section ${letter}`,
  whereLabelPlaying: (letter: string, bar: number, bars: number): string =>
    `Playing section ${letter}, bar ${bar} of ${bars}`,
  repeat: 'Repeat',
  repeatLabel: 'Repeat: go back to the first section after the last',
  barsText: (bars: number): string => (bars === 1 ? '1 bar' : `${bars} bars`),
  barsField: (letter: string): string => `Bars of section ${letter}`,
  noSnapshot: '–',
  /** the tools of the selected section */
  tools: 'Section tools',
  toolsFor: (letter: string): string => `Tools for section ${letter}`,
  fewerBars: 'Fewer bars',
  moreBars: 'More bars',
  barsGroup: 'Bars',
  /** the visible word before the snapshot the section stands on */
  plays: 'Plays',
  playsLabel: (letter: string, name: string): string =>
    `Plays ${letter} ${name}: change the snapshot this section stands on`,
  choiceItem: (letter: string, name: string): string => `${letter} ${name}`,
  moveLeft: 'Move left',
  moveRight: 'Move right',
  moveLeftShort: 'Left',
  moveRightShort: 'Right',
  duplicate: 'Duplicate',
  removeSection: 'Remove',
  dragEdge: 'Drag to change the bars',
  /** the section's accessible name */
  sectionLabel: (
    letter: string,
    bars: number,
    order: number,
    of: number,
    state: string | null,
  ): string =>
    `Section ${letter}, ${bars === 1 ? '1 bar' : `${bars} bars`}, ${order} of ${of}${state ? `, ${state}` : ''}`,
  stateSelected: 'selected: Play starts here',
  statePlaying: (bar: number, bars: number): string =>
    `playing, bar ${bar} of ${bars}`,
  barStart: (bar: number): string => String(bar),
} as const;
