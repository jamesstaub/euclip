import { module, test } from 'qunit';
import { click, find, render, triggerKeyEvent } from '@ember/test-helpers';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import { PRESETS, presetGroups } from 'client-v2/project/presets';
import { PRESET_GROUP_TITLES } from 'client-v2/help/presets-text';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import type ProjectService from 'client-v2/services/project';
import type ViewService from 'client-v2/services/view';

module('Integration | New menu', function (hooks) {
  setupRenderingTest(hooks);

  let view: ViewService;
  let project: ProjectService;
  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    view = this.owner.lookup('service:view');
    project = this.owner.lookup('service:project');
  });
  hooks.afterEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
  });

  test('it lists every preset under its group, with its one line', async function (assert) {
    view.phone = false;
    await render(<template><AppShell /></template>);
    await click('[data-test-new-track-kinds]');
    assert
      .dom('[data-test-new-group]')
      .exists({ count: presetGroups().length });
    for (const { group, presets } of presetGroups()) {
      assert
        .dom(`[data-test-new-group="${group}"] .menu__heading`)
        .hasText(PRESET_GROUP_TITLES[group]);
      for (const preset of presets) {
        assert
          .dom(
            `[data-test-new-group="${group}"] [data-test-new-preset="${preset.id}"]`,
          )
          .includesText(preset.name)
          .includesText(preset.description);
      }
    }
    const menu = find('[data-test-new-menu]')!.getBoundingClientRect();
    assert.true(menu.bottom <= window.innerHeight, 'inside the viewport');
  });

  test('a preset adds its track and selects it; New Track adds the default', async function (assert) {
    view.phone = false;
    await render(<template><AppShell /></template>);
    const before = project.doc.tracks.length;
    for (const [i, preset] of PRESETS.entries()) {
      await click('[data-test-new-track-kinds]');
      await click(`[data-test-new-preset="${preset.id}"]`);
      assert.strictEqual(project.doc.tracks.length, before + i + 1);
      assert.strictEqual(
        project.doc.tracks.at(-1)!.script,
        preset.build('').script,
        preset.id,
      );
      assert.dom('[data-test-new-menu]').doesNotExist('the menu closes');
    }
    await click('[data-test-new-track]');
    assert.strictEqual(
      project.doc.tracks.at(-1)!.script,
      PRESETS[0]!.build('').script,
    );
  });

  test('arrows move between items; Esc closes and returns to the button', async function (assert) {
    view.phone = false;
    await render(<template><AppShell /></template>);
    await click('[data-test-new-track-kinds]');
    await triggerKeyEvent(
      '[data-test-new-track-kinds]',
      'keydown',
      'ArrowDown',
    );
    const items = [
      ...document.querySelectorAll('[data-test-new-menu] [role="menuitem"]'),
    ];
    assert.strictEqual(document.activeElement, items[0]);
    await triggerKeyEvent(
      document.activeElement as HTMLElement,
      'keydown',
      'ArrowUp',
    );
    assert.strictEqual(document.activeElement, items.at(-1), 'wraps');
    await triggerKeyEvent(
      document.activeElement as HTMLElement,
      'keydown',
      'Escape',
    );
    assert.dom('[data-test-new-menu]').doesNotExist();
    assert.dom('[data-test-new-track-kinds]').isFocused();
  });

  test('at phone width it is a scrolling sheet with full-size rows', async function (assert) {
    view.phone = true;
    await render(<template><AppShell /></template>);
    await click('[data-test-new-track-kinds]');
    const menu = find('[data-test-new-menu]') as HTMLElement;
    assert.strictEqual(getComputedStyle(menu).position, 'fixed');
    assert.strictEqual(getComputedStyle(menu).overflowY, 'auto');
    // (the test container is scaled, so where it is on screen is not asserted: how tall it may be is)
    assert.true(
      parseFloat(getComputedStyle(menu).maxHeight) <= window.innerHeight,
      'it stays inside the viewport',
    );
    const item = find('[data-test-new-preset]') as HTMLElement;
    const min = parseFloat(getComputedStyle(item).minBlockSize);
    assert.true(min >= 32, `a row of at least --target-min (min ${min})`);
    await click('[data-test-new-preset="synth"]');
    assert.dom('[data-test-rail-track]').exists({ count: 4 });
  });

  for (const phone of [false, true]) {
    test(`${phone ? 'phone' : 'desktop'}: with every preset in it, the menu stays in the viewport and its last row can be scrolled to`, async function (assert) {
      view.phone = phone;
      await render(<template><AppShell /></template>);
      await click('[data-test-new-track-kinds]');
      const menu = find('[data-test-new-menu]') as HTMLElement;
      const last = find(
        `[data-test-new-preset="${PRESETS.at(-1)!.id}"]`,
      ) as HTMLElement;
      last.scrollIntoView({ block: 'nearest' });
      const box = menu.getBoundingClientRect();
      const row = last.getBoundingClientRect();
      assert.true(
        box.height <= window.innerHeight,
        'no taller than the viewport',
      );
      assert.true(
        row.bottom <= box.bottom + 1,
        'the last row is inside the menu',
      );
      assert.true(row.top >= box.top - 1, 'and not above it');
      assert.strictEqual(
        menu.querySelectorAll('[data-test-new-preset]').length,
        PRESETS.length,
        'every preset is in it',
      );
    });
  }
});
