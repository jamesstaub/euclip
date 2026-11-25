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
  /** the mode toggle beside Play (no visible word): on, song mode; off, snapshot mode */
  modeSongLabel: "Song mode: Play walks the song's sections in order",
  modeSnapshotLabel:
    'Snapshot mode: the present state loops. Press for song mode',
  /** the toggle when no section has a snapshot to play */
  modeUnavailableLabel:
    'Snapshot mode: add a section to the song first to use song mode',
  /** snapshot mode's stepper through the project's snapshots */
  stepperGroup: 'Snapshot',
  stepPrevious: 'Previous snapshot',
  stepNext: 'Next snapshot',
  stepNone: '–',
  stepNoneLabel: 'No current snapshot',
  stepChangedMark: '•',
  stepCurrentLabel: (letter: string, name: string, changed: boolean): string =>
    `Snapshot ${letter}, ${name}${changed ? ', changed since' : ''}`,
  stepPendingLabel: (letter: string, name: string): string =>
    `Snapshot ${letter}, ${name}, comes in at the next bar`,
  /** the two camera buttons (icons only) */
  transportNewLabel: 'New snapshot: save the present state',
  transportUpdateLabel: (letter: string): string =>
    `Update snapshot ${letter} with the present values`,
  transportUpdateNone: 'Update snapshot: there is no current snapshot',
  /** a phone's one button and its menu */
  snapMenuLabel: (current: string): string => `Snapshots. ${current}`,
  menuSnapshot: (letter: string, name: string): string => `${letter} ${name}`,
  menuUpdateLetter: (letter: string): string => `Update ${letter}`,
  menuUpdateNone: 'Update',
  /** the readout beside the toggle: the section and its bar while the song plays, else where Play starts */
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
  /** what follows the pointer while a snapshot or a section is dragged */
  ghost: (letter: string, name: string): string => `${letter} ${name}`,
  /** the tools of the selected section */
  tools: 'Section tools',
  toolsFor: (letter: string): string => `Tools for section ${letter}`,
  fewerBars: 'Fewer bars',
  moreBars: 'More bars',
  barsGroup: 'Bars',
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
  stateSelected: 'selected',
  stateStart: 'Play starts here',
  stateSelectedStart: 'selected: Play starts here',
  statePlaying: (bar: number, bars: number): string =>
    `playing, bar ${bar} of ${bars}`,
  barStart: (bar: number): string => String(bar),
} as const;
