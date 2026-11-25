import type Owner from '@ember/owner';
import { module, test } from 'qunit';
import { click, find, findAll, render, settled } from '@ember/test-helpers';
import { modifier } from 'ember-modifier';
import { controlKey } from 'client-v2/project/schema';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import StageTabs from 'client-v2/components/stage-tabs';
import Transport from 'client-v2/components/transport';

/** A bar of this width, in a window of any. A coarse pointer's 2.75rem is `coarse`; the default is the fine 2rem. */
function bar(width: number, coarse = false, phone = false) {
  return modifier<{ Element: HTMLElement }>((element) => {
    element.style.inlineSize = `${width}px`;
    if (coarse) element.style.setProperty('--target-min', '2.75rem');
    if (phone) element.setAttribute('data-phone', 'true');
  });
}

const BOX = '[data-test-transport-song-box]';
const TOGGLE = '[data-test-play-song]';
const BUTTON = '.song-box__snap-menu .popup-menu__button';
const VIOLET = 'rgb(181, 148, 255)';

module(
  'Integration | Component | the song box in the stage tabs',
  function (hooks) {
    setupRenderingTest(hooks);

    async function prepare(owner: Owner, mode: 'song' | 'loop') {
      const project = owner.lookup('service:project');
      const snapshots = owner.lookup('service:snapshots');
      const arrangement = owner.lookup('service:arrangement');
      await project.load();
      const audio = owner.lookup('service:audio');
      await audio.boot();
      await audio.runner!.samplesReady();
      snapshots.take();
      snapshots.take();
      arrangement.add();
      arrangement.setMode(mode);
      return { snapshots, arrangement, project };
    }

    const width = (selector: string) =>
      (find(selector) as HTMLElement).getBoundingClientRect().width;

    const tabWidths = () =>
      findAll('[role="tab"]').map((tab) => tab.getBoundingClientRect().width);

    test('the box is in the stage tabs’ bar, after the tab list and not inside it, and not in the transport', async function (assert) {
      await prepare(this.owner, 'loop');
      const wide = bar(900);
      await render(
        <template>
          <div {{wide}}><StageTabs /><Transport /></div>
        </template>,
      );
      assert.dom(`.stage-tabs ${BOX}`).exists();
      assert
        .dom(`[role="tablist"] ${BOX}`)
        .doesNotExist('outside the tab list');
      assert.dom(`[data-test-transport] ${BOX}`).doesNotExist();
      assert.dom(`[data-test-transport] ${TOGGLE}`).doesNotExist();
      const tabs = (
        find('[role="tablist"]') as HTMLElement
      ).getBoundingClientRect();
      const box = (find(BOX) as HTMLElement).getBoundingClientRect();
      const barBox = (
        find('.stage-tabs') as HTMLElement
      ).getBoundingClientRect();
      assert.true(
        box.left >= tabs.right,
        'tabs on the left, the box on the right',
      );
      assert.true(
        barBox.right - box.right <= 12,
        `right-aligned (${barBox.right - box.right}px from the edge)`,
      );
    });

    test('the box is as high as the tabs, and the bar is the tab, its padding and its rule', async function (assert) {
      await prepare(this.owner, 'loop');
      const wide = bar(900);
      await render(
        <template>
          <div {{wide}}><StageTabs /></div>
        </template>,
      );
      // (layout pixels: the test container is scaled down)
      const tab = (find('[role="tab"]') as HTMLElement).offsetHeight;
      assert.strictEqual(
        (find(BOX) as HTMLElement).offsetHeight,
        tab,
        'the height of a tab',
      );
      assert.strictEqual(
        (find('.stage-tabs') as HTMLElement).offsetHeight,
        tab + 2 * 4 + 2,
        'nothing the box adds',
      );
    });

    for (const [name, w, coarse] of [
      ['wide (900px)', 900, false],
      ['wide, coarse pointer', 900, true],
      ['collapsed (480px)', 480, false],
      ['320px', 320, false],
      ['320px, coarse pointer', 320, true],
    ] as const) {
      test(`${name}: the same width in both modes and in every state; the tabs, and the bar, keep their sizes`, async function (assert) {
        const { arrangement, snapshots, project } = await prepare(
          this.owner,
          'loop',
        );
        const sized = bar(w, coarse, w <= 320);
        await render(
          <template>
            <div {{sized}}><StageTabs /></div>
          </template>,
        );
        const box = width(BOX);
        const tabs = tabWidths();
        const height = (find('.stage-tabs') as HTMLElement).offsetHeight;
        const same = (state: string) => {
          assert.strictEqual(width(BOX), box, `${state}: the box`);
          assert.deepEqual(tabWidths(), tabs, `${state}: the tabs`);
          assert.strictEqual(
            (find('.stage-tabs') as HTMLElement).offsetHeight,
            height,
            `${state}: the bar`,
          );
        };
        same('snapshot mode');
        arrangement.setMode('song');
        await settled();
        same('song mode');
        assert.dom('[data-test-song-where]').exists();
        (find('[data-test-song-where]') as HTMLElement).textContent = 'M 64/64';
        same('the longest readout');
        arrangement.setMode('loop');
        await settled();
        project.apply({
          type: 'setControlValue',
          scope: 't-kick',
          key: controlKey('#filter', 'frequency'),
          value: 321,
        });
        snapshots.recall('snap_1');
        await settled();
        same('with a changed mark');
        await click('[data-test-rows-view-option="song"]');
        same('the Song tab chosen');
      });
    }

    test('one row at 320px, at every width above it, for fine and coarse pointers: nothing overflows, nothing overlaps, every target is --target-min', async function (assert) {
      await prepare(this.owner, 'song');
      for (const coarse of [false, true]) {
        for (const w of [320, 360, 390, 480, 600, 640, 700, 768, 1024]) {
          const sized = bar(w, coarse, w < 600);
          await render(
            <template>
              <div {{sized}}><StageTabs /></div>
            </template>,
          );
          const label = `${w}px${coarse ? ', coarse' : ''}`;
          (find('[data-test-song-where]') as HTMLElement).textContent =
            'M 64/64';
          const stage = find('.stage-tabs') as HTMLElement;
          assert.true(
            stage.scrollWidth <= stage.clientWidth,
            `${label}: no sideways scroll (${stage.scrollWidth} of ${stage.clientWidth})`,
          );
          const edge = stage.getBoundingClientRect();
          const tops = new Set<number>();
          const rects: DOMRect[] = [];
          for (const part of [
            ...findAll('[role="tab"]'),
            find(BOX) as Element,
          ]) {
            const rect = part.getBoundingClientRect();
            tops.add(Math.round(rect.top + rect.height / 2));
            rects.push(rect);
            assert.deepEqual(
              [rect.left >= edge.left - 0.5, rect.right <= edge.right + 0.5],
              [true, true],
              `${label}: inside the bar`,
            );
          }
          assert.strictEqual(tops.size, 1, `${label}: one row`);
          rects.sort((a, b) => a.left - b.left);
          rects.slice(1).forEach((rect, at) => {
            assert.true(
              rect.left >= rects[at]!.right - 0.5,
              `${label}: no overlap`,
            );
          });
          const min = coarse ? 44 : 32;
          for (const target of findAll(
            `${BOX} button, [role="tab"]`,
          ) as HTMLElement[]) {
            if (target.offsetWidth === 0) continue; // (the stepper is not drawn when collapsed)
            assert.true(
              Math.min(target.offsetWidth, target.offsetHeight) >= min,
              `${label}: ${target.getAttribute('aria-label') ?? target.textContent?.trim()} is ${target.offsetWidth} x ${target.offsetHeight}`,
            );
          }
          const where = find('[data-test-song-where]') as HTMLElement;
          assert.true(
            where.scrollWidth <= where.clientWidth,
            `${label}: the readout is not cut off`,
          );
        }
      }
    });

    test('wide: the stepper and both camera buttons are there, the menu button is not', async function (assert) {
      await prepare(this.owner, 'loop');
      const wide = bar(900);
      await render(
        <template>
          <div {{wide}}><StageTabs /></div>
        </template>,
      );
      assert.dom('[data-test-snapshot-stepper]').isVisible();
      assert.dom('[data-test-transport-snapshot-new]').isVisible();
      assert.dom('[data-test-transport-snapshot-update]').isVisible();
      assert.dom(BUTTON).isNotVisible();
      assert.dom('[data-test-rows-view-option] .icon').exists();
      assert
        .dom('[data-test-rows-view-option="sequence"] .icon')
        .isVisible('the tabs keep their icons');
    });

    test('narrow: the toggle and one button; in song mode that is the readout, the same width; the tabs are their words', async function (assert) {
      const { arrangement } = await prepare(this.owner, 'loop');
      const narrow = bar(320, true, true);
      await render(
        <template>
          <div {{narrow}}><StageTabs /></div>
        </template>,
      );
      assert.dom('[data-test-snapshot-stepper]').isNotVisible();
      assert.dom('[data-test-transport-snapshot-new]').isNotVisible();
      assert.dom(BUTTON).isVisible();
      assert.dom(BUTTON).hasText('B', 'the current snapshot');
      const button = find(BUTTON) as HTMLElement;
      assert.true(
        Math.min(button.offsetWidth, button.offsetHeight) >= 44,
        `a touch target: ${button.offsetWidth} x ${button.offsetHeight}`,
      );
      assert
        .dom('[data-test-rows-view-option="sequence"] .icon')
        .isNotVisible('no icons on a tab at 320px');
      assert.dom('[data-test-rows-view-option="sequence"]').hasText('Sequence');
      const snapshotWidth = width(BOX);
      arrangement.setMode('song');
      await settled();
      assert.dom(BUTTON).doesNotExist('not a button in song mode');
      assert.dom('[data-test-song-where]').isVisible();
      assert.strictEqual(width(BOX), snapshotWidth, 'the same width');
    });

    test('narrow: the button opens a menu: the snapshots as a radio list, New snapshot, Update', async function (assert) {
      const { snapshots, project } = await prepare(this.owner, 'loop');
      const narrow = bar(320, true, true);
      await render(
        <template>
          <div {{narrow}}><StageTabs /></div>
        </template>,
      );
      await click(BUTTON);
      assert
        .dom('[role="menuitemradio"]')
        .exists({ count: 2 }, 'a radio for each project snapshot');
      assert.dom('[data-test-menu-item="A Snapshot 1"]').exists();
      assert.dom('[data-test-menu-item="New snapshot"]').exists();
      assert
        .dom('[data-test-menu-item="Update B"]')
        .hasAria('disabled', 'true', 'nothing changed');
      await click('[data-test-menu-item="A Snapshot 1"]');
      assert.strictEqual(snapshots.currentId, 'snap_1');
      assert.dom(BUTTON).hasText('A');
      project.apply({
        type: 'setControlValue',
        scope: 't-kick',
        key: controlKey('#filter', 'frequency'),
        value: 321,
      });
      await settled();
      assert.dom(BUTTON).hasText('A•', 'changed since');
      await click(BUTTON);
      assert
        .dom('[role="menuitemradio"][aria-checked="true"]')
        .hasText('A Snapshot 1');
      await click('[data-test-menu-item="Update A"]');
      assert.dom(BUTTON).hasText('A');
      await click(BUTTON);
      await click('[data-test-menu-item="New snapshot"]');
      assert.strictEqual(project.doc.snapshots.length, 3);
      assert.dom(BUTTON).hasText('C');
    });

    test('a recall that waits for the bar: the stepper shows the letter that is coming in, marked pending and animated, at the same width', async function (assert) {
      const { snapshots } = await prepare(this.owner, 'loop');
      const wide = bar(900);
      await render(
        <template>
          <div {{wide}}><StageTabs /></div>
        </template>,
      );
      snapshots.recall('snap_2');
      await settled();
      const before = width(BOX);
      const current = '[data-test-snapshot-current]';
      assert.dom(current).hasAttribute('data-pending', 'false');
      assert.dom('[data-test-snapshot-current-letter]').hasText('B');

      snapshots.armedId = 'snap_1';
      await settled();
      assert.dom(current).hasAttribute('data-pending', 'true');
      assert.dom('[data-test-snapshot-current-letter]').hasText('A');
      assert
        .dom(current)
        .hasAttribute('aria-label', /comes in at the next bar/);
      assert.strictEqual(width(BOX), before, 'the box keeps its width');

      snapshots.armedId = null;
      await settled();
      assert.dom(current).hasAttribute('data-pending', 'false');
      assert.dom('[data-test-snapshot-current-letter]').hasText('B');
    });

    test('the toggle is one icon in both states: on is filled violet, off is plain like the buttons beside it', async function (assert) {
      const { arrangement } = await prepare(this.owner, 'loop');
      const wide = bar(900);
      await render(
        <template>
          <div {{wide}}><StageTabs /></div>
        </template>,
      );
      const off = (find(TOGGLE) as HTMLElement).innerHTML;
      const plain = getComputedStyle(find(TOGGLE) as HTMLElement);
      const neighbour = getComputedStyle(
        find('[data-test-snapshot-prev]') as HTMLElement,
      );
      assert.dom(TOGGLE).hasAria('pressed', 'false');
      assert.strictEqual(plain.backgroundColor, neighbour.backgroundColor);
      assert.strictEqual(plain.color, neighbour.color);
      arrangement.setMode('song');
      await settled();
      assert.dom(TOGGLE).hasAria('pressed', 'true');
      assert.strictEqual(
        (find(TOGGLE) as HTMLElement).innerHTML,
        off,
        'the same icon',
      );
      assert.strictEqual(
        getComputedStyle(find(TOGGLE) as HTMLElement).backgroundColor,
        VIOLET,
      );
      assert.strictEqual(findAll(`${TOGGLE} svg`).length, 1);
      assert.dom(TOGGLE).hasText('', 'no word on it');
    });

    test('the readout is violet on the bar’s own background, at WCAG AA', async function (assert) {
      await prepare(this.owner, 'song');
      const wide = bar(900);
      await render(
        <template>
          <div {{wide}}><StageTabs /></div>
        </template>,
      );
      const rgb = (css: string) =>
        (css.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
      const luminance = (css: string) => {
        const [r, g, b] = rgb(css).map((v) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const text = getComputedStyle(
        find('[data-test-song-where]') as HTMLElement,
      ).color;
      const ground = getComputedStyle(
        find('.stage-tabs') as HTMLElement,
      ).backgroundColor;
      assert.strictEqual(text, VIOLET);
      const [hi, lo] = [luminance(text), luminance(ground)].sort(
        (a, b) => b - a,
      );
      assert.true((hi! + 0.05) / (lo! + 0.05) >= 4.5, 'at least 4.5:1');
    });
  },
);
