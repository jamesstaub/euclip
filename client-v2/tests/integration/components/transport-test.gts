import type Owner from '@ember/owner';
import { module, test } from 'qunit';
import { click, find, render, settled } from '@ember/test-helpers';
import { controlKey } from 'client-v2/project/schema';
import { modifier } from 'ember-modifier';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import Transport from 'client-v2/components/transport';

/** A phone's project bar at 320px, less its padding: the container the transport's phone sizes are asked of. */
const narrow = modifier<{ Element: HTMLElement }>((element) => {
  element.style.inlineSize = '304px';
  element.style.container = 'project-bar / inline-size';
});

module(
  'Integration | Component | transport: the song toggle',
  function (hooks) {
    setupRenderingTest(hooks);

    test('at 320px it is one row inside the bar, with the song toggle and the longest readout', async function (assert) {
      const project = this.owner.lookup('service:project');
      const snapshots = this.owner.lookup('service:snapshots');
      const arrangement = this.owner.lookup('service:arrangement');
      await project.load();
      snapshots.take();
      arrangement.add();
      arrangement.setMode('song');
      await render(
        <template>
          <div {{narrow}} data-test-box>
            <Transport />
          </div>
        </template>,
      );
      const box = find('[data-test-box]') as HTMLElement;
      const transport = find('[data-test-transport]') as HTMLElement;
      const where = find('[data-test-song-where]') as HTMLElement;
      where.textContent = 'M 64/64'; // the longest it says in practice (sections past Z are rare)
      const edge = box.getBoundingClientRect();
      const tops = new Set<number>();
      for (const child of Array.from(transport.children)) {
        const rect = child.getBoundingClientRect();
        if (rect.width === 0) continue;
        tops.add(Math.round(rect.top + rect.height / 2)); // (centred in the row)
        assert.deepEqual(
          [rect.left >= edge.left - 0.5, rect.right <= edge.right + 0.5],
          [true, true],
          `inside the bar: ${(child as HTMLElement).className || child.tagName}`,
        );
      }
      assert.strictEqual(tops.size, 1, 'one row');
      assert.true(
        transport.scrollWidth <= box.clientWidth,
        `${transport.scrollWidth} of ${box.clientWidth}`,
      );
      assert.true(
        where.scrollWidth <= where.clientWidth,
        'the readout is not cut off',
      );
    });

    test('on a phone-width bar every transport button is a touch target, still on one row', async function (assert) {
      const project = this.owner.lookup('service:project');
      await project.load();
      await render(
        <template>
          <div {{narrow}} data-test-box>
            <Transport />
          </div>
        </template>,
      );
      const buttons = [
        '[data-test-transport-play]',
        '[data-test-transport-stop]',
        '[data-test-play-song]',
        '[data-test-transport-record]',
      ].map((selector) => find(selector) as HTMLElement);
      for (const button of buttons) {
        // (layout pixels: the test container is scaled down)
        assert.true(
          Math.min(button.offsetWidth, button.offsetHeight) >= 44,
          `${button.getAttribute('aria-label')}: ${button.offsetWidth} x ${button.offsetHeight}`,
        );
      }
      const song = find('[data-test-play-song]') as HTMLElement;
      assert.strictEqual(
        song.offsetWidth,
        buttons[0]!.offsetWidth,
        'a square like the others',
      );
      assert.strictEqual(song.textContent?.trim(), '', 'no word on it');
    });
  },
);

/** A bar just over the phone breakpoint (30rem): the full song box has to fit here. */
const justWide = modifier<{ Element: HTMLElement }>((element) => {
  element.style.inlineSize = '30rem';
  element.style.container = 'project-bar / inline-size';
});

const BUTTON = '.transport__snap-menu .popup-menu__button';

module('Integration | Component | transport: the song box', function (hooks) {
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

  test('wide: the stepper and both camera buttons are there; the phone button is not; the box is one width in both modes', async function (assert) {
    const { arrangement } = await prepare(this.owner, 'loop');
    await render(
      <template>
        <div {{justWide}} data-test-box><Transport /></div>
      </template>,
    );
    const box = () =>
      (find('[data-test-transport-song-box]') as HTMLElement).offsetWidth;
    const transport = find('[data-test-transport]') as HTMLElement;
    const bar = find('[data-test-box]') as HTMLElement;
    assert.dom('[data-test-snapshot-stepper]').isVisible();
    assert.dom('[data-test-transport-snapshot-new]').isVisible();
    assert.dom('[data-test-transport-snapshot-update]').isVisible();
    assert.dom(BUTTON).isNotVisible();
    const snapshotWidth = box();
    assert.true(
      transport.scrollWidth <= bar.clientWidth,
      `fits just over the breakpoint (${transport.scrollWidth} of ${bar.clientWidth})`,
    );
    arrangement.setMode('song');
    await settled();
    assert.dom('[data-test-song-where]').isVisible();
    assert.strictEqual(box(), snapshotWidth, 'song mode: the same width');
    assert.true(transport.scrollWidth <= bar.clientWidth);
  });

  test('phone: the box is the toggle and one button; in song mode that is the readout, the same width', async function (assert) {
    const { arrangement } = await prepare(this.owner, 'loop');
    await render(
      <template>
        <div {{narrow}} data-test-box><Transport /></div>
      </template>,
    );
    const box = () =>
      (find('[data-test-transport-song-box]') as HTMLElement).offsetWidth;
    const transport = find('[data-test-transport]') as HTMLElement;
    const bar = find('[data-test-box]') as HTMLElement;
    assert.dom('[data-test-snapshot-stepper]').isNotVisible();
    assert.dom('[data-test-transport-snapshot-new]').isNotVisible();
    assert.dom(BUTTON).isVisible();
    const button = find(BUTTON) as HTMLElement;
    assert.true(
      Math.min(button.offsetWidth, button.offsetHeight) >= 44,
      `a touch target: ${button.offsetWidth} x ${button.offsetHeight}`,
    );
    assert.dom(BUTTON).hasText('B', 'the current snapshot');
    const snapshotWidth = box();
    assert.true(transport.scrollWidth <= bar.clientWidth, 'one row, fits');
    arrangement.setMode('song');
    await settled();
    assert.dom(BUTTON).doesNotExist('not a button in song mode');
    assert.dom('[data-test-song-where]').isVisible();
    assert.strictEqual(box(), snapshotWidth, 'the same width');
  });

  test('phone: the button opens a menu: the snapshots as a radio list, New snapshot, Update', async function (assert) {
    const { snapshots, project } = await prepare(this.owner, 'loop');
    await render(
      <template>
        <div {{narrow}} data-test-box><Transport /></div>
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
});
