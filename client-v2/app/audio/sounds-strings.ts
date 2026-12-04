/** What the transport says while the project's sounds are still loading. */

export const PLAY_LABEL = 'Play';

/** The Play button's name while sounds load: how many are in, of how many this load has. */
export const loadingSoundsLabel = (done: number, total: number): string =>
  `Loading sounds, ${done} of ${total}`;

/** How long sounds must be pending before the transport shows it: a fast load never flashes. */
export const LOADING_SHOWN_AFTER_MS = 150;
