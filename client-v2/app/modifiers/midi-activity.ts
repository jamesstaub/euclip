import { modifier } from 'ember-modifier';
import type MidiService from 'client-v2/services/midi';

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
    element.animate?.([{ opacity: 1 }, { opacity: 0.25 }], {
      duration: 140,
    });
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
