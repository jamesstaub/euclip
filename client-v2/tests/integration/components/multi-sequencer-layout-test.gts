import { module, test } from 'qunit';
import { click, find, findAll, render, settled } from '@ember/test-helpers';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import type ViewService from 'client-v2/services/view';

/** The host the app is drawn in is this wide (the app's layout follows its own width, not the test window's). */
function sized(width: number): void {
  const host = find('.sweep-host') as HTMLElement;
  host.style.width = `${width}px`;
  host.style.height = '900px';
  host.style.overflow = 'hidden';
}

module('Integration | Multi-sequencer layout', function (hooks) {
  setupRenderingTest(hooks);

  let view: ViewService;
  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    view = this.owner.lookup('service:view');
  });
  hooks.afterEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
  });

  for (const [phone, width] of [
    [true, 360],
    [true, 400],
    [true, 767],
    [false, 1100],
  ] as const) {
    test(`${phone ? 'phone' : 'desktop'} ${width}px: four grids in the sequence pane stay inside it, and the pane scrolls`, async function (assert) {
      view.phone = phone;
      view.sheetSize = 'half';
      await render(
        <template>
          <div class="sweep-host">
            <AppShell />
          </div>
        </template>,
      );
      sized(width);
      await click('[data-test-new-track-kinds]');
      await click('[data-test-new-preset="kit-chain"]');
      view.footerOpen = true;
      view.footerPane = 'sequence';
      await settled();

      const pane = find('[data-test-pane="sequence"]') as HTMLElement;
      const cards = findAll('[data-test-pane="sequence"] [data-test-sequence]');
      assert.strictEqual(cards.length, 4, 'a card for each sequence');
      const sideways = pane.scrollWidth - pane.clientWidth;
      assert.true(sideways <= 1, `no sideways overflow (${sideways}px)`);
      const box = pane.getBoundingClientRect();
      const outside = cards.filter((card) => {
        const r = card.getBoundingClientRect();
        return r.left < box.left - 1 || r.right > box.right + 1;
      });
      assert.strictEqual(outside.length, 0, 'every grid is inside the pane');
      // it scrolls: the last grid can be brought into view, whatever the pane's height
      const last = cards.at(-1) as HTMLElement;
      last.scrollIntoView({ block: 'end' });
      assert.true(
        last.getBoundingClientRect().bottom <= box.bottom + 1,
        'the last grid can be scrolled to',
      );
    });
  }
});
