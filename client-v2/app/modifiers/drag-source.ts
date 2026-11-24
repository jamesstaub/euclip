import { modifier } from 'ember-modifier';
import type SongDragService from 'client-v2/services/song-drag';
import type { DragSource } from 'client-v2/services/song-drag';

/** What a mouse has to move before a press becomes a drag (so a click still clicks), in px. */
export const MOUSE_SLOP = 5;
/** How long a finger has to rest before a touch becomes a drag (so scrolling still scrolls), in ms, and how far it may wander meanwhile, in px. */
export const LONG_PRESS_MS = 350;
export const TOUCH_SLOP = 10;

export interface DragWhat {
  source: DragSource;
  letter: string;
  name: string;
}

export interface DragSourceSignature {
  Element: HTMLElement;
  Args: {
    Positional: [drag: SongDragService, what: DragWhat | null];
  };
}

/**
 * One element's press, kept apart from the modifier's own run: the modifier runs again whenever what it
 * reads changes (a section's name, the song moving on), and that must not end a drag that is going on.
 */
class Dragger {
  drag!: SongDragService;
  what: DragWhat | null = null;

  #press: {
    id: number;
    touch: boolean;
    ox: number;
    oy: number;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout> | null;
    active: boolean;
  } | null = null;

  constructor(readonly element: HTMLElement) {}

  attach(): void {
    this.detach();
    if (!this.what) return;
    this.element.addEventListener('pointerdown', this.#down);
    this.element.addEventListener('contextmenu', this.#menu);
  }

  detach(): void {
    this.element.removeEventListener('pointerdown', this.#down);
    this.element.removeEventListener('contextmenu', this.#menu);
  }

  #down = (event: PointerEvent): void => {
    if (this.#press || event.button !== 0 || !event.isPrimary) return;
    const touch = event.pointerType !== 'mouse';
    const doc = this.element.ownerDocument;
    this.#press = {
      id: event.pointerId,
      touch,
      ox: event.clientX,
      oy: event.clientY,
      x: event.clientX,
      y: event.clientY,
      timer: touch ? setTimeout(this.#begin, LONG_PRESS_MS) : null,
      active: false,
    };
    doc.addEventListener('pointermove', this.#move);
    doc.addEventListener('pointerup', this.#up);
    doc.addEventListener('pointercancel', this.#cancel);
    doc.addEventListener('keydown', this.#key, true);
    if (touch)
      doc.addEventListener('touchmove', this.#touchMove, { passive: false });
  };

  #begin = (): void => {
    const press = this.#press;
    const what = this.what;
    if (!press || !what) return;
    press.active = true;
    this.drag.begin(
      { source: what.source, letter: what.letter, name: what.name },
      press.x,
      press.y,
    );
  };

  #move = (event: PointerEvent): void => {
    const press = this.#press;
    if (!press || event.pointerId !== press.id) return;
    press.x = event.clientX;
    press.y = event.clientY;
    if (press.active) {
      this.drag.move(event.clientX, event.clientY);
      return;
    }
    const far = Math.hypot(event.clientX - press.ox, event.clientY - press.oy);
    if (press.touch) {
      // wandering before the long press is up: it is a scroll, not a drag
      if (far > TOUCH_SLOP) this.#end(false);
    } else if (far > MOUSE_SLOP) {
      this.#begin();
    }
  };

  #up = (event: PointerEvent): void => {
    if (this.#press && event.pointerId === this.#press.id) this.#end(true);
  };

  #cancel = (event: PointerEvent): void => {
    if (this.#press && event.pointerId === this.#press.id) this.#end(false);
  };

  #key = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.#press?.active) return;
    event.stopPropagation();
    event.preventDefault();
    this.#end(false);
  };

  // a finger that has started a drag must not also scroll the page
  #touchMove = (event: TouchEvent): void => {
    if (this.#press?.active && event.cancelable) event.preventDefault();
  };

  // (a long press on a phone opens the browser's own menu)
  #menu = (event: Event): void => {
    if (this.#press?.touch) event.preventDefault();
  };

  #end(drop: boolean): void {
    const press = this.#press;
    if (!press) return;
    this.#press = null;
    if (press.timer) clearTimeout(press.timer);
    const doc = this.element.ownerDocument;
    doc.removeEventListener('pointermove', this.#move);
    doc.removeEventListener('pointerup', this.#up);
    doc.removeEventListener('pointercancel', this.#cancel);
    doc.removeEventListener('keydown', this.#key, true);
    doc.removeEventListener('touchmove', this.#touchMove);
    if (!press.active) return;
    // the click that would follow a drag is not a press of the button
    const element = this.element;
    const stop = (event: Event): void => {
      event.stopImmediatePropagation();
      event.preventDefault();
    };
    element.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => element.removeEventListener('click', stop, true), 100);
    if (drop) this.drag.drop();
    else this.drag.cancel();
  }
}

const draggers = new WeakMap<HTMLElement, Dragger>();

/**
 * Makes the element something to drag onto the song's timeline, with pointer events (HTML5 drag and drop
 * does not work on touch). A mouse starts the drag after a few px of movement; a finger after resting for a
 * moment, so a swipe still scrolls the cards or the timeline. Escape or a cancelled pointer gives it up; the
 * click that would follow a drag is swallowed. `what` null: not draggable.
 */
export default modifier<DragSourceSignature>((element, [drag, what]) => {
  let dragger = draggers.get(element);
  if (!dragger) {
    dragger = new Dragger(element);
    draggers.set(element, dragger);
  }
  dragger.drag = drag;
  dragger.what = what;
  dragger.attach();
  return () => dragger.detach();
});
