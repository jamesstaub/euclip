import { modifier } from 'ember-modifier';
import type MidiService from 'client-v2/services/midi';

/** the light's fill: the app's cyan (--light-blue) */
const LIT = 'var(--light-blue)';

/**
 * A mark that blinks when its input sends a message. Done by hand: a message only sets a flag, and one
 * animation frame (however many messages there were) draws the blink. Nothing tracked changes, so
 * nothing is drawn again by Glimmer; the mark is the same size always.
 */
export default modifier<{
  Element: HTMLElement;
  Args: { Positional: [midi: MidiService, inputId: string] };
}>((element, [midi, inputId]) => {
  let frame = 0;
  const blink = (): void => {
    frame = 0;
    // (a light that is filled and goes out: no movement. Reduced motion: lit, then out, with no fade)
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.animate?.(
      [
        { backgroundColor: LIT, borderColor: LIT },
        { backgroundColor: 'transparent' },
      ],
      { duration: 140, easing: still ? 'steps(1, jump-end)' : 'ease-out' },
    );
    element.dataset['blinks'] = String(
      Number(element.dataset['blinks'] ?? 0) + 1,
    );
  };
  const off = midi.onActivity((id) => {
    if (id === inputId && frame === 0) frame = requestAnimationFrame(blink);
  });
  return () => {
    off();
    if (frame !== 0) cancelAnimationFrame(frame);
  };
});
