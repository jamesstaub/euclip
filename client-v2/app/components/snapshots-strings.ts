/**
 * Every word the snapshots drawer, its pads and the track menu's entry show or announce, in one place,
 * so that translating the app later is a matter of this module.
 */
export const SNAPSHOT_STRINGS = {
  /** the project bar's button, and the drawer's name */
  drawer: 'Snapshots',
  /** the drawer's list of pads */
  pads: 'Snapshot pads',
  save: 'Save snapshot',
  saveShort: '+',
  update: 'Update',
  updateLabel: 'Update the current snapshot with the present values',
  quantise: 'Quantise',
  quantiseBar: 'Bar',
  quantiseOff: 'Off',
  quantiseGroup: 'Recall quantise',
  /** the pad's menu */
  menuFor: (name: string): string => `Menu for ${name}`,
  rename: 'Rename',
  renameField: 'Snapshot name',
  menuUpdate: 'Update',
  remove: 'Delete',
  /** the track row menu's entry */
  saveTrack: 'Save track snapshot',
  /** what the pad's mark says (fixed width) */
  markCurrent: 'Now',
  markChanged: 'Changed',
  markArmed: 'Next bar',
  /** what the pad's lower left says */
  scopeProject: 'All',
  scopeTrack: (order: number): string => `Tr ${order}`,
  scopeGone: 'Tr –',
  defaultName: (n: number): string => `Snapshot ${n}`,
  defaultTrackName: (track: string, n: number): string => `${track} ${n}`,
  /** the pad's accessible name */
  padLabel: (name: string, scope: string, state: string | null): string =>
    `${name}, ${scope}${state ? `, ${state}` : ''}`,
  stateCurrent: 'current',
  stateChanged: 'current, changed since',
  stateArmed: 'armed: recalls at the next bar. Press again to cancel',
  /** deleting a snapshot that sections stand on: asked in the pad itself */
  deleteUsed: (sections: number): string =>
    sections === 1 ? 'Removes 1 section' : `Removes ${sections} sections`,
  deleteAsk: (name: string, sections: number): string =>
    `Delete ${name}? It also removes ${sections === 1 ? '1 section' : `${sections} sections`} of the arrangement`,
  deleteConfirm: 'Delete',
  deleteCancel: 'Keep',
  /** the arrangement (the drawer's second row) */
  arrangement: 'Arrangement',
  sections: 'Sections',
  playMode: 'Play mode',
  modeLoop: 'Loop',
  modeSong: 'Song',
  modeLoopLabel: 'Loop: play the pattern round, ignoring the arrangement',
  modeSongLabel: 'Song: play the sections in order',
  repeat: 'Repeat',
  repeatLabel: 'Repeat: go back to the first section after the last',
  addSection: 'Add section',
  addSectionShort: '+',
  /** the phone's switch between the drawer's two rows */
  viewGroup: 'Drawer view',
  viewSnapshots: 'Snapshots',
  viewArrangement: 'Arrangement',
  barsText: (bars: number): string => (bars === 1 ? '1 bar' : `${bars} bars`),
  barsField: (name: string): string => `Bars of ${name}`,
  sectionMenu: (name: string): string => `Menu for section ${name}`,
  noSnapshot: 'No snapshot',
  menuSnapshot: 'Snapshot',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  duplicate: 'Duplicate',
  removeSection: 'Remove',
  /** the section's accessible name */
  sectionLabel: (
    name: string,
    bars: number,
    order: number,
    of: number,
    state: string | null,
  ): string =>
    `${name}, ${bars === 1 ? '1 bar' : `${bars} bars`}, section ${order} of ${of}${state ? `, ${state}` : ''}`,
  stateSelected: 'selected: Play starts here',
  statePlaying: (bar: number, bars: number): string =>
    `playing, bar ${bar} of ${bars}`,
} as const;
