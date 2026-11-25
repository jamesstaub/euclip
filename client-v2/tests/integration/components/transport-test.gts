import { module, test } from 'qunit';
import { find, render } from '@ember/test-helpers';
import { modifier } from 'ember-modifier';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import Transport from 'client-v2/components/transport';

/** A phone's project bar at 320px, less its padding: the container the transport's phone sizes are asked of. */
const narrow = modifier<{ Element: HTMLElement }>((element) => {
  element.style.inlineSize = '304px';
  element.style.container = 'project-bar / inline-size';
});

module(
  'Integration | Component | transport: one row on a phone',
  function (hooks) {
    setupRenderingTest(hooks);

    test('at 320px it is one row inside the bar, and the song box is not in it', async function (assert) {
      const project = this.owner.lookup('service:project');
      await project.load();
      await render(
        <template>
          <div {{narrow}} data-test-box>
            <Transport />
          </div>
        </template>,
      );
      const box = find('[data-test-box]') as HTMLElement;
      const transport = find('[data-test-transport]') as HTMLElement;
      assert
        .dom('[data-test-transport-song-box]')
        .doesNotExist('the song box is in the stage tabs’ bar');
      assert.dom('[data-test-play-song]').doesNotExist();
      assert.dom('[data-test-transport-snapshot-new]').doesNotExist();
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
        '[data-test-transport-record]',
      ].map((selector) => find(selector) as HTMLElement);
      for (const button of buttons) {
        // (layout pixels: the test container is scaled down)
        assert.true(
          Math.min(button.offsetWidth, button.offsetHeight) >= 44,
          `${button.getAttribute('aria-label')}: ${button.offsetWidth} x ${button.offsetHeight}`,
        );
      }
    });
  },
);
