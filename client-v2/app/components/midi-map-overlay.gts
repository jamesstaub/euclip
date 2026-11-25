import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { modifier } from 'ember-modifier';
import { describeSource } from 'client-v2/midi/mapping';
import { MIDI_STRINGS as S } from 'client-v2/midi/strings';
import {
  MIDI_TARGET_ATTR,
  type default as MidiMapService,
} from 'client-v2/services/midi-map';
import cssVars from 'client-v2/modifiers/css-vars';

/** One mappable element as drawn now: where it is (in the overlay's own pixels), keyed by its target. */
interface Box {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** its badge hangs from its left edge: it is too near the window's left edge for one from its right */
  flip: boolean;
}

/** The badge is 6.5rem wide at most (midi.css); an element whose right edge is nearer than this flips it. */
const BADGE_PX = 112;

/**
 * The part of an element that can be seen: clipped by every scrolling or clipping ancestor and by the
 * window. Null when none of it can (it is scrolled out of its box, or hidden).
 */
function visibleRect(element: Element): DOMRect | null {
  let { left, top, right, bottom } = element.getBoundingClientRect();
  if (right <= left || bottom <= top) return null;
  const clip = (box: DOMRect): void => {
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    right = Math.min(right, box.right);
    bottom = Math.min(bottom, box.bottom);
  };
  for (
    let parent = element.parentElement;
    parent && parent !== document.documentElement;
    parent = parent.parentElement
  ) {
    const style = getComputedStyle(parent);
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
      clip(parent.getBoundingClientRect());
    }
  }
  clip(document.documentElement.getBoundingClientRect());
  return right - left < 1 || bottom - top < 1
    ? null
    : new DOMRect(left, top, right - left, bottom - top);
}

export interface MidiMapOverlaySignature {
  Element: HTMLDivElement;
}

/**
 * MIDI map mode's drawing: a tint and an outline over every element that declares a `data-midi-target`,
 * a badge with its mapping (and, on the selected one, a button to remove it), and the small "MIDI map ·
 * Done" bar. All of it stands over the page (fixed, no pointer events but the bar's and the × button's),
 * so nothing moves when the mode toggles. What a click or a key does in the mode is the service's
 * (services/midi-map.ts); this says what there is and where, and describes each element to a screen
 * reader. It also holds the polite live region that announces the mode turning on and off.
 */
export default class MidiMapOverlay extends Component<MidiMapOverlaySignature> {
  @service('midi-map') declare map: MidiMapService;

  @tracked boxes: readonly Box[] = [];
  #root: HTMLElement | undefined;
  #described = new Set<Element>();
  #last = '';

  /** The mappable elements on screen, found again whenever the page changes or scrolls. */
  watch = modifier<{ Element: HTMLElement }>((root) => {
    this.#root = root;
    const refresh = (): void => {
      this.#measure();
      this.#describe();
    };
    let frame = 0;
    const schedule = (): void => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        refresh();
      });
    };
    const observer = new MutationObserver(refresh);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [MIDI_TARGET_ATTR, 'hidden'],
    });
    const options = { capture: true, passive: true };
    window.addEventListener('scroll', schedule, options);
    window.addEventListener('resize', schedule);
    const resized = new ResizeObserver(schedule);
    resized.observe(document.body);
    // (not now: this runs inside the render that drew the overlay)
    queueMicrotask(refresh);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resized.disconnect();
      window.removeEventListener('scroll', schedule, options);
      window.removeEventListener('resize', schedule);
      this.#forget();
      this.#root = undefined;
      this.#last = '';
    };
  });

  /** Runs again when the mappings or the selection change, so each element's description follows. */
  describe = modifier<{
    Element: HTMLElement;
    Args: { Positional: [state: string] };
  }>(() => {
    // (after the render, and untracked: the descriptions are written to elements, nothing here is drawn)
    queueMicrotask(() => this.#describe());
  });

  get state(): string {
    return JSON.stringify([this.map.mappings, this.map.learning]);
  }

  #measure(): void {
    const root = this.#root;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    // (inside a transformed box, as the tests' container is, the overlay's pixels are not the window's)
    const scale = root.offsetWidth > 0 ? origin.width / root.offsetWidth : 1;
    const boxes: Box[] = [];
    for (const element of document.querySelectorAll(`[${MIDI_TARGET_ATTR}]`)) {
      const rect = visibleRect(element);
      if (!rect) continue;
      boxes.push({
        key: element.getAttribute(MIDI_TARGET_ATTR)!,
        x: Math.round((rect.left - origin.left) / scale),
        y: Math.round((rect.top - origin.top) / scale),
        w: Math.round(rect.width / scale),
        h: Math.round(rect.height / scale),
        flip: rect.right < BADGE_PX,
      });
    }
    const seen = JSON.stringify(boxes);
    if (seen !== this.#last) {
      this.#last = seen;
      this.boxes = boxes;
    }
  }

  /** Each mappable element says that the mode is on, what it is mapped to, and whether it is selected. */
  #describe(): void {
    const seen = new Set<Element>();
    for (const element of document.querySelectorAll(`[${MIDI_TARGET_ATTR}]`)) {
      const key = element.getAttribute(MIDI_TARGET_ATTR)!;
      const mapping = this.map.mappingOf(key);
      const parts: string[] = [
        S.mapMode,
        mapping ? S.mapMapped(describeSource(mapping.source)) : S.mapUnmapped,
      ];
      if (this.map.learning === key) parts.push(S.mapSelected);
      element.setAttribute('aria-description', parts.join(', '));
      seen.add(element);
    }
    for (const element of this.#described) {
      if (!seen.has(element)) element.removeAttribute('aria-description');
    }
    this.#described = seen;
  }

  #forget(): void {
    for (const element of this.#described) {
      element.removeAttribute('aria-description');
    }
    this.#described.clear();
  }

  source = (key: string): string | undefined => {
    const mapping = this.map.mappingOf(key);
    return mapping ? describeSource(mapping.source) : undefined;
  };

  selected = (key: string): boolean => this.map.learning === key;

  removeLabel = (key: string): string =>
    S.removeMapping(
      this.map.rows.find((row) => row.target === key)?.what ?? key,
    );

  remove = (key: string): void => this.map.remove(key);

  <template>
    <div class="midi-map-live sr-only" role="status" aria-live="polite">
      {{this.map.announcement}}
    </div>
    {{#if this.map.mapMode}}
      <div
        class="midi-map"
        data-midi-ui
        data-test-midi-map
        {{this.watch}}
        {{this.describe this.state}}
      >
        {{#each this.boxes key="key" as |box|}}
          <div
            class="midi-map__box"
            data-selected={{if (this.selected box.key) "true"}}
            data-flip={{if box.flip "true"}}
            data-test-midi-map-box={{box.key}}
            {{cssVars x=box.x y=box.y w=box.w h=box.h}}
          >
            {{#if (this.source box.key)}}
              <span class="midi-map__badge" data-test-midi-badge={{box.key}}>
                <span
                  class="midi-map__source truncate"
                  title={{this.source box.key}}
                >{{this.source box.key}}</span>
                {{#if (this.selected box.key)}}
                  <button
                    type="button"
                    class="midi-map__remove"
                    aria-label={{this.removeLabel box.key}}
                    data-test-midi-badge-remove
                    {{on "click" (fn this.remove box.key)}}
                  >{{S.mapRemove}}</button>
                {{/if}}
              </span>
            {{/if}}
          </div>
        {{/each}}
        <div
          class="midi-map__bar"
          role="group"
          aria-label={{S.mapBarLabel}}
          data-test-midi-map-bar
        >
          <span class="midi-map__title">{{S.mapBar}}</span>
          <button
            type="button"
            class="btn btn--s"
            data-test-midi-map-done
            {{on "click" this.map.exitMapMode}}
          >{{S.mapDone}}</button>
        </div>
      </div>
    {{/if}}
  </template>
}
