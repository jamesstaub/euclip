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
} as const;
