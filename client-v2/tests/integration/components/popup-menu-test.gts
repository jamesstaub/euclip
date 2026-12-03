import { module, test } from 'qunit';
import { click, render, settled, triggerKeyEvent } from '@ember/test-helpers';
import { tracked } from '@glimmer/tracking';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';

class State {
  @tracked items: MenuItem[] = [];
  @tracked open = true;
  picked = '';
}

module('Integration | Component | popup menu', function (hooks) {
  setupRenderingTest(hooks);

  test('items made again by the owner (every step while playing) are the same buttons, so a press on one still lands', async function (assert) {
    const state = new State();
    const make = (): MenuItem[] => [
      { label: 'Pattern generators', onSelect: () => (state.picked = 'gen') },
      {
        label: 'Remove',
        separated: true,
        onSelect: () => (state.picked = 'remove'),
      },
    ];
    state.items = make();
    const setOpen = (open: boolean): void => {
      state.open = open;
    };
    await render(
      <template>
        <PopupMenu
          @label="Track menu"
          @items={{state.items}}
          @open={{state.open}}
          @onOpenChange={{setOpen}}
        />
      </template>,
    );
    const menu = document.querySelector('[data-test-menu]');
    const remove = document.querySelector('[data-test-menu-item="Remove"]');
    const items = [...document.querySelectorAll('[data-test-menu-item]')];
    for (let tick = 0; tick < 5; tick++) {
      state.items = make(); // new objects, as the row's getter gives on every change
      await settled();
    }
    assert.strictEqual(
      document.querySelector('[data-test-menu]'),
      menu,
      'the menu',
    );
    assert.strictEqual(
      document.querySelector('[data-test-menu-item="Remove"]'),
      remove,
      'the item',
    );
    assert.deepEqual(
      [...document.querySelectorAll('[data-test-menu-item]')],
      items,
      'every button is the one that was there',
    );
    await click('[data-test-menu-item="Remove"]');
    assert.strictEqual(state.picked, 'remove');
  });
  test('the keyboard: opening puts focus in the menu, arrows move, Escape and choosing give focus back to the button', async function (assert) {
    const state = new State();
    state.open = false;
    state.items = [
      { label: 'First', onSelect: () => (state.picked = 'first') },
      { label: 'Second', onSelect: () => (state.picked = 'second') },
      { label: 'Third', disabled: true },
    ];
    const setOpen = (open: boolean): void => {
      state.open = open;
    };
    await render(
      <template>
        <PopupMenu
          @label="Track menu"
          @items={{state.items}}
          @open={{state.open}}
          @onOpenChange={{setOpen}}
        />
      </template>,
    );
    const button = '[data-test-menu-button]';
    assert.dom(button).hasAria('expanded', 'false').hasAria('haspopup', 'menu');
    await click(button);
    assert.dom(button).hasAria('expanded', 'true');
    assert.dom('[data-test-menu-item="First"]').isFocused('the first item');
    assert.dom('[data-test-menu]').hasAttribute('role', 'menu');

    await triggerKeyEvent(
      '[data-test-menu-item="First"]',
      'keydown',
      'ArrowDown',
    );
    assert.dom('[data-test-menu-item="Second"]').isFocused();
    await triggerKeyEvent(
      '[data-test-menu-item="Second"]',
      'keydown',
      'ArrowDown',
    );
    assert
      .dom('[data-test-menu-item="First"]')
      .isFocused('round to the first, past the one that cannot be chosen');
    await triggerKeyEvent('[data-test-menu-item="First"]', 'keydown', 'End');
    assert.dom('[data-test-menu-item="Second"]').isFocused('End');

    await triggerKeyEvent(
      '[data-test-menu-item="Second"]',
      'keydown',
      'Escape',
    );
    assert.dom('[data-test-menu]').doesNotExist('Escape closes it');
    assert.dom(button).isFocused('and focus goes back to the button');

    await click(button);
    await click('[data-test-menu-item="Second"]');
    assert.strictEqual(state.picked, 'second');
    assert.dom('[data-test-menu]').doesNotExist();
    assert.dom(button).isFocused('choosing an item gives focus back too');
  });
});
