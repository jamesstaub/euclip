/**
 * The node types Euclip gives the engine beside the library's own: the library's types with a limit
 * Euclip puts on them for scripts. A type registered here replaces the library's of the same name.
 */
import { defineNode } from 'cracked-up';
import { poll } from 'cracked-up/nodes';

/**
 * The shortest time between a `poll`'s readings in a script (ms). A shorter `interval` is held at
 * this, and so is a note length that comes to less at the tempo now: every reading calls the
 * script's code, and on a phone a few hundred a second would be all the page did.
 */
export const POLL_MIN_INTERVAL_MS = 30;

const pollInterval = poll.params?.['interval'];

/**
 * The library's `poll` with its `interval` held at `POLL_MIN_INTERVAL_MS` or more: in its range (a note
 * length that comes to less at the tempo is held there by the library), and in what the processor is
 * given (a number below it is held by the wrapper, where the library only passes it on).
 */
export const flooredPoll = defineNode({
  ...poll,
  params: {
    ...poll.params,
    interval: { ...pollInterval!, min: POLL_MIN_INTERVAL_MS },
  },
  build(context, init) {
    const built = poll.build(context, init);
    const interval = built.params['interval'] as AudioParam;
    return {
      ...built,
      params: {
        ...built.params,
        interval: (value: unknown, at: number) => {
          interval.setValueAtTime(
            Math.max(POLL_MIN_INTERVAL_MS, Number(value) || 0),
            at,
          );
        },
      },
    };
  },
} as typeof poll);

export const EUCLIP_NODES = [flooredPoll];
