import Service, { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { dropTargetAt, type DropTarget } from 'client-v2/project/song-drop';
import type ArrangementService from 'client-v2/services/arrangement';

/** What is being dragged: a snapshot (a card) to put in the song, or a section to move within it. */
export type DragSource =
  { kind: 'snapshot'; snapshotId: string } | { kind: 'section'; id: string };

/** The ghost that follows the pointer. */
export interface Dragging {
  source: DragSource;
  letter: string;
  name: string;
  x: number;
  y: number;
}

/** How near the timeline's edge (px) the pointer scrolls it, and how fast (px per frame, at the edge). */
const SCROLL_ZONE = 40;
const SCROLL_SPEED = 14;

/**
 * Dragging onto the song's timeline, for mouse and touch alike (pointer events: the modifier `dragSource` starts
 * it, the timeline registers itself as the `zone`). While a drag is on, `dragging` is where the ghost is and
 * `target` where a drop would land; the timeline draws both as overlays. A drop is one project action: an
 * `addSection`, a `setSectionSnapshot` or a `moveSection`, so one undo step.
 */
export default class SongDragService extends Service {
  @service declare arrangement: ArrangementService;

  @tracked dragging: Dragging | null = null;
  @tracked target: DropTarget | null = null;

  #zone: HTMLElement | null = null;
  #frame = 0;
  #x = 0;
  #y = 0;

  willDestroy(): void {
    super.willDestroy();
    this.cancel();
  }

  /** The element that scrolls the timeline (null when it goes away). */
  register(zone: HTMLElement | null): void {
    this.#zone = zone;
    if (!zone) this.cancel();
  }

  begin(drag: Omit<Dragging, 'x' | 'y'>, x: number, y: number): void {
    this.dragging = { ...drag, x, y };
    this.#x = x;
    this.#y = y;
    this.#aim();
    this.#scrollLoop();
  }

  move(x: number, y: number): void {
    const dragging = this.dragging;
    if (!dragging) return;
    this.#x = x;
    this.#y = y;
    this.dragging = { ...dragging, x, y };
    this.#aim();
  }

  /** Puts it where it is over; false when there was nowhere to put it. */
  drop(): boolean {
    const dragging = this.dragging;
    const target = this.target;
    this.cancel();
    if (!dragging || !target) return false;
    const { source } = dragging;
    if (source.kind === 'snapshot') {
      if (target.kind === 'replace') {
        this.arrangement.setSnapshot(target.id, source.snapshotId);
      } else {
        this.arrangement.insertAt(source.snapshotId, target.index);
      }
    } else if (target.kind === 'insert') {
      this.arrangement.moveTo(source.id, target.index);
    }
    return true;
  }

  cancel(): void {
    if (this.#frame) cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.dragging = null;
    this.target = null;
  }

  /** The target for where the pointer is: only while it is over the timeline's window. */
  #aim(): void {
    const zone = this.#zone;
    const dragging = this.dragging;
    if (!zone || !dragging) {
      this.target = null;
      return;
    }
    const window = zone.getBoundingClientRect();
    const inside =
      this.#x >= window.left &&
      this.#x <= window.right &&
      this.#y >= window.top &&
      this.#y <= window.bottom;
    if (!inside) {
      this.target = null;
      return;
    }
    const boxes = [
      ...zone.querySelectorAll<HTMLElement>('[data-test-section]'),
    ].map((element) => {
      const box = element.getBoundingClientRect();
      return {
        id: element.dataset['id'] ?? '',
        left: box.left,
        right: box.right,
      };
    });
    const target = dropTargetAt(
      this.#x,
      boxes,
      dragging.source.kind === 'snapshot',
    );
    const now = this.target;
    // (the same target again: nothing to redraw)
    if (
      now &&
      now.kind === target.kind &&
      (now.kind === 'insert'
        ? now.index === (target as typeof now).index
        : now.id === (target as typeof now).id)
    ) {
      return;
    }
    this.target = target;
  }

  /**
   * Near the timeline's left or right edge it scrolls that way, and near the top or bottom edge of the view
   * the view scrolls (the cards are often below the timeline, out of sight), a frame at a time, until the drag is over.
   */
  #scrollLoop(): void {
    const near = (distance: number): number =>
      SCROLL_SPEED * (1 - Math.max(distance, 0) / SCROLL_ZONE);
    const step = (): void => {
      const zone = this.#zone;
      if (!this.dragging) return;
      if (zone) {
        let scrolled = false;
        const box = zone.getBoundingClientRect();
        if (this.#y >= box.top - 24 && this.#y <= box.bottom + 24) {
          const left = this.#x - box.left;
          const right = box.right - this.#x;
          if (left < SCROLL_ZONE) {
            zone.scrollLeft -= near(left);
            scrolled = true;
          } else if (right < SCROLL_ZONE) {
            zone.scrollLeft += near(right);
            scrolled = true;
          }
        }
        const view = zone.closest<HTMLElement>('.scroll-y');
        if (view) {
          const frame = view.getBoundingClientRect();
          const top = this.#y - frame.top;
          const bottom = frame.bottom - this.#y;
          if (top < SCROLL_ZONE && top > -SCROLL_ZONE) {
            view.scrollTop -= near(top);
            scrolled = true;
          } else if (bottom < SCROLL_ZONE && bottom > -SCROLL_ZONE) {
            view.scrollTop += near(bottom);
            scrolled = true;
          }
        }
        if (scrolled) this.#aim();
      }
      this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }
}

declare module '@ember/service' {
  interface Registry {
    'song-drag': SongDragService;
  }
}
