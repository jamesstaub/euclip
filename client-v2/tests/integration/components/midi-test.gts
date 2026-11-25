import { module, test } from 'qunit';
import {
  click,
  find,
  findAll,
  render,
  settled,
  triggerEvent,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers';
import { modifier } from 'ember-modifier';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import MidiPanel from 'client-v2/components/midi-panel';
import { MemoryFiles, MemoryStorage } from 'client-v2/project/storage';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import { controlKey } from 'client-v2/project/schema';
import { controlTarget } from 'client-v2/midi/mapping';
import {
  CC,
  FakeAccess,
  FakeInput,
  NOTE_ON,
  PROGRAM,
} from 'client-v2/tests/helpers/midi';

const CUTOFF = controlKey('#filter', 'frequency');
const row = (key: string): string => `[data-test-control="${key}"]`;
const UNAVAILABLE = 'MIDI is not available in this browser';

/** The MIDI ports kept in the view's storage. */
const ports = (): Record<string, unknown> => {
  const stored = JSON.parse(
    window.localStorage.getItem(VIEW_STORAGE_KEY) ?? '{}',
  ) as { midiPorts?: Record<string, unknown> };
  return stored.midiPorts ?? {};
};

const items = (): (string | undefined)[] =>
  findAll('[data-test-menu-item]').map((item) => item.textContent?.trim());

module('Integration | MIDI', function (hooks) {
  setupRenderingTest(hooks);

  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    const project = this.owner.lookup('service:project');
    project.storage = new MemoryStorage();
    project.files = new MemoryFiles();
    const view = this.owner.lookup('service:view');
    view.phone = false;
    view.footerOpen = true;
    view.footerPane = 'sound';
  });
  hooks.afterEach(() => window.localStorage.removeItem(VIEW_STORAGE_KEY));

  function withPad(owner: { lookup: (name: 'service:midi') => unknown }) {
    const midi = owner.lookup(
      'service:midi',
    ) as import('client-v2/services/midi').default;
    const pad = new FakeInput('a', 'Pad');
    const access = new FakeAccess(pad);
    let asked = 0;
    midi.requestAccess = () => {
      asked++;
      return Promise.resolve(access);
    };
    return { midi, pad, access, asked: () => asked };
  }

  test('without Web MIDI every entry point is disabled and says so', async function (assert) {
    await render(<template><AppShell /></template>);

    await click('[data-test-project-menu-button]');
    assert.dom('[data-test-midi-menu]').isDisabled();
    assert.dom('[data-test-midi-menu]').hasText('MIDI…');
    assert.dom('[data-test-midi-why]').hasText(UNAVAILABLE);
    assert
      .dom('[data-test-midi-menu]')
      .hasAttribute('aria-describedby', 'project-menu-midi-why');
    await click('[data-test-project-menu-button]');

    await click(`${row(CUTOFF)} [data-test-menu-button]`);
    assert.dom('[data-test-menu-item]').exists();
    assert.true(items().includes(UNAVAILABLE));
    assert
      .dom(`[data-test-menu-item="${UNAVAILABLE}"]`)
      .hasAria('disabled', 'true');
    await triggerKeyEvent('[role="menu"]', 'keydown', 'Escape');

    await triggerEvent('[data-test-strip-mute]', 'contextmenu');
    assert.deepEqual(items(), [UNAVAILABLE]);
    await triggerKeyEvent('[role="menu"]', 'keydown', 'Escape');
    await triggerEvent('[data-test-transport-play]', 'contextmenu');
    assert.deepEqual(items(), [UNAVAILABLE]);
  });

  test('a refusal is shown in the panel as the same words, and Learn is then disabled', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    midi.requestAccess = () => Promise.reject(new Error('no'));
    await render(<template><AppShell /></template>);
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-menu]');
    assert.dom('[data-test-midi-unavailable]').hasText(UNAVAILABLE);
    assert.dom('[data-test-midi-input]').doesNotExist();
    await click('[data-test-project-menu-button]');
    await click('[data-test-project-menu-button]');
    assert.dom('[data-test-midi-menu]').isDisabled();
  });

  test('MIDI is asked for only when the panel opens; inputs, on/off, channel, activity and mappings', async function (assert) {
    const { pad, access, asked } = withPad(this.owner);
    await render(<template><AppShell /></template>);
    assert.strictEqual(asked(), 0, 'not on load');

    await click('[data-test-project-menu-button]');
    assert.strictEqual(asked(), 0, 'not by opening the menu');
    await click('[data-test-midi-menu]');
    assert.strictEqual(asked(), 1, 'by opening the panel');
    assert.dom('[data-test-midi-input="Pad"]').exists();
    assert.dom('[data-test-midi-no-mappings]').exists();
    assert.dom('[data-test-midi-remove-all]').isDisabled();

    const mark = (): { width: number; height: number } => {
      const box = find('[data-test-midi-activity]')!.getBoundingClientRect();
      return { width: box.width, height: box.height };
    };
    const still = mark();
    pad.send(...CC(1, 5, 1));
    pad.send(...CC(1, 5, 2));
    await waitUntil(
      () =>
        find('[data-test-midi-activity]')?.getAttribute('data-blinks') !== null,
    );
    assert.strictEqual(
      find('[data-test-midi-activity]')!.getAttribute('data-blinks'),
      '1',
      'two messages in one frame are one blink',
    );
    assert.deepEqual(mark(), still, 'the mark keeps its size');

    // a device that appears while the panel is open
    access.plug(new FakeInput('b', 'Keys'));
    await settled();
    assert.dom('[data-test-midi-input]').exists({ count: 2 });

    // off, and one channel: remembered per browser
    await click('[data-test-midi-input="Pad"] [data-test-toggle]');
    const stored = ports();
    assert.deepEqual(Object.values(stored), [{ on: false, channel: 0 }]);
    const select = find(
      '[data-test-midi-input="Pad"] [data-test-midi-channel]',
    ) as HTMLSelectElement;
    assert.strictEqual(select.options.length, 17, 'All and 1 to 16');
    select.value = '3';
    await triggerEvent(select, 'change');
    assert.deepEqual(Object.values(ports())[0], {
      on: false,
      channel: 3,
    });

    access.unplug(access.map.get('b')!);
    await settled();
    assert.dom('[data-test-midi-input]').exists({ count: 1 });
  });

  test('Learn from a control’s menu: waiting, then the next message maps it; the panel lists it, the menu removes it', async function (assert) {
    const { pad } = withPad(this.owner);
    const project = this.owner.lookup('service:project');
    await render(<template><AppShell /></template>);
    const target = controlTarget('t-kick', CUTOFF);
    const size = (): { width: number; height: number } => {
      const box = find(row(CUTOFF))!.getBoundingClientRect();
      return { width: box.width, height: box.height };
    };
    const before = size();

    await click(`${row(CUTOFF)} [data-test-menu-button]`);
    assert.true(items().includes('Learn MIDI'));
    await click('[data-test-menu-item="Learn MIDI"]');
    assert.dom(row(CUTOFF)).hasAttribute('data-midi-learning', 'true');
    assert.deepEqual(size(), before, 'nothing shifts while it waits');

    // choosing it again cancels
    await click(`${row(CUTOFF)} [data-test-menu-button]`);
    assert.true(items().includes('Cancel learn MIDI'));
    await click('[data-test-menu-item="Cancel learn MIDI"]');
    assert.dom(row(CUTOFF)).doesNotHaveAttribute('data-midi-learning');

    await click(`${row(CUTOFF)} [data-test-menu-button]`);
    await click('[data-test-menu-item="Learn MIDI"]');
    await triggerKeyEvent(document.body, 'keydown', 'Escape');
    assert
      .dom(row(CUTOFF))
      .doesNotHaveAttribute('data-midi-learning', 'Escape cancels');

    await click(`${row(CUTOFF)} [data-test-menu-button]`);
    await click('[data-test-menu-item="Learn MIDI"]');
    pad.send(...CC(1, 21, 64));
    await settled();
    assert.dom(row(CUTOFF)).doesNotHaveAttribute('data-midi-learning');
    assert.strictEqual(project.doc.midiMappings[0]?.target, target);
    assert.deepEqual(size(), before);

    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-menu]');
    assert.dom('[data-test-midi-mapping]').exists({ count: 1 });
    assert.dom('[data-test-midi-mapping]').includesText('CC 21 ch 1');
    await click('[data-test-midi-back]');
    await click('[data-test-project-menu-button]');

    await click(`${row(CUTOFF)} [data-test-menu-button]`);
    assert.true(items().includes('MIDI: CC 21 ch 1 · Remove'));
    await click('[data-test-menu-item="MIDI: CC 21 ch 1 · Remove"]');
    assert.deepEqual(project.doc.midiMappings, []);
    project.undo();
    assert.strictEqual(
      project.doc.midiMappings.length,
      1,
      'removing is one step to undo',
    );
  });

  test('Learn from the channel strip and the transport (right click), through to the message', async function (assert) {
    const { pad } = withPad(this.owner);
    const project = this.owner.lookup('service:project');
    await render(<template><AppShell /></template>);

    await triggerEvent('[data-test-strip-mute]', 'contextmenu');
    assert.deepEqual(items(), ['Learn MIDI']);
    await click('[data-test-menu-item="Learn MIDI"]');
    assert
      .dom('[data-test-strip-mute]')
      .hasAttribute('data-midi-learning', 'true');
    pad.send(...NOTE_ON(1, 36));
    await settled();
    assert.strictEqual(
      project.doc.midiMappings[0]?.target,
      'strip:t-kick:mute',
    );
    pad.send(...NOTE_ON(1, 36));
    assert.true(project.tracks[0]!.mute);

    await triggerEvent('[data-test-transport-stop]', 'contextmenu');
    await click('[data-test-menu-item="Learn MIDI"]');
    assert
      .dom('[data-test-transport-stop]')
      .hasAttribute('data-midi-learning', 'true');
    pad.send(...CC(1, 9, 100));
    assert.strictEqual(project.doc.midiMappings[1]?.target, 'transport:stop');
  });
  test('Learn MIDI for the channel strip from the track row’s menu (a tap, no right click)', async function (assert) {
    const { pad } = withPad(this.owner);
    const project = this.owner.lookup('service:project');
    await render(<template><AppShell /></template>);
    const button =
      '[data-test-track="1"] .track__actions [data-test-menu-button]';
    const learnAt = (at: number) =>
      findAll('[data-test-menu-item="Learn MIDI"]')[at]!;

    await click(button);
    const labels = findAll('[data-test-menu] [role="menu"] *, .menu *').map(
      (node) => node.textContent?.trim(),
    );
    for (const group of ['Level', 'Pan', 'Mute', 'Solo']) {
      assert.true(
        labels.includes(`Channel ${group.toLowerCase()} MIDI`),
        group,
      );
    }
    assert.strictEqual(findAll('[data-test-menu-item="Learn MIDI"]').length, 4);

    // the second is pan: wait for a message, and it is that track's pan
    await click(learnAt(1));
    assert.strictEqual(
      this.owner.lookup('service:midi-map').learning,
      'strip:t-kick:pan',
    );
    pad.send(...CC(1, 10, 64));
    await settled();
    assert.strictEqual(project.doc.midiMappings[0]?.target, 'strip:t-kick:pan');

    // mapped: its source and Remove; every part can still be learned again
    await click(button);
    assert.dom('[data-test-menu-item="MIDI: CC 10 ch 1 · Remove"]').exists();
    assert.strictEqual(findAll('[data-test-menu-item="Learn MIDI"]').length, 4);
    await click('[data-test-menu-item="MIDI: CC 10 ch 1 · Remove"]');
    assert.deepEqual(project.doc.midiMappings, []);

    // learning can be cancelled from the same menu
    await click(button);
    await click(learnAt(3));
    assert.strictEqual(
      this.owner.lookup('service:midi-map').learning,
      'strip:t-kick:solo',
    );
    await click(button);
    await click('[data-test-menu-item="Cancel learn MIDI"]');
    assert.strictEqual(this.owner.lookup('service:midi-map').learning, null);
  });
});

module('Integration | MIDI snapshot cards', function (hooks) {
  setupRenderingTest(hooks);

  test('a snapshot card’s menu has Learn MIDI; the message then recalls the snapshot', async function (assert) {
    const project = this.owner.lookup('service:project');
    project.storage = new MemoryStorage();
    project.files = new MemoryFiles();
    this.owner.lookup('service:view').phone = false;
    const midi = this.owner.lookup('service:midi');
    const pad = new FakeInput('a', 'Pad');
    midi.requestAccess = () => Promise.resolve(new FakeAccess(pad));
    await render(<template><AppShell /></template>);
    await click('[data-test-rows-view-option="song"]');
    await click('[data-test-snapshot-save]');
    const id = project.doc.snapshots[0]!.id;
    const card = `[data-test-snapshot="${id}"]`;
    await click(`${card} [data-test-menu-button]`);
    await click('[data-test-menu-item="Learn MIDI"]');
    assert.dom(card).hasAttribute('data-midi-learning', 'true');
    pad.send(...PROGRAM(1, 4));
    await settled();
    assert.strictEqual(project.doc.midiMappings[0]?.target, `snapshot:${id}`);
    const snapshots = this.owner.lookup('service:snapshots');
    snapshots.currentId = null;
    pad.send(...PROGRAM(1, 4));
    await settled();
    assert.strictEqual(snapshots.currentId, id, 'recalled');
  });
});

module('Integration | MIDI panel at 320px', function (hooks) {
  setupRenderingTest(hooks);

  test('the panel fits 320px with long names, nothing overflows, and a blink moves nothing', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    const pad = new FakeInput(
      'a',
      'A controller with a very long name indeed',
      'Acme',
    );
    midi.requestAccess = () =>
      Promise.resolve(new FakeAccess(pad, new FakeInput('b', 'Keys')));
    await midi.request();
    const project = this.owner.lookup('service:project');
    project.apply({
      type: 'setMidiMapping',
      mapping: {
        target: controlTarget(
          't-kick',
          '#a-very-long-node-name › some-long-parameter',
        ),
        source: { kind: 'note', number: 127, channel: 16 },
      },
    });
    await render(
      <template>
        <div {{phoneWide}} data-test-box>
          <div class="menu project-menu__panel" {{phoneWide}} data-test-panel>
            <MidiPanel @onBack={{noop}} />
          </div>
        </div>
      </template>,
    );
    const box = find('[data-test-panel]') as HTMLElement;
    assert.true(
      box.scrollWidth <= box.clientWidth,
      `${box.scrollWidth} of ${box.clientWidth}`,
    );
    for (const element of findAll(
      '[data-test-panel] li, [data-test-panel] li *:not(option)',
    )) {
      const inner = element.getBoundingClientRect();
      const outer = box.getBoundingClientRect();
      assert.true(
        inner.right <= outer.right + 1,
        `${element.className || element.tagName} is inside the panel`,
      );
    }
    for (const control of findAll(
      '[data-test-panel] button, [data-test-panel] select',
    )) {
      const box = control as HTMLElement;
      assert.true(
        box.offsetHeight >= 30,
        `${control.textContent?.trim() || control.tagName} is a target`,
      );
    }
    const before = box.getBoundingClientRect().height;
    pad.send(...CC(1, 1, 1));
    await waitUntil(() =>
      find('[data-test-midi-activity]')?.hasAttribute('data-blinks'),
    );
    assert.strictEqual(box.getBoundingClientRect().height, before);
  });
});

function noop(): void {}

/** A phone's width, and in the flow (the panel is a floating menu in the app). */
const phoneWide = modifier<{ Element: HTMLElement }>((element) => {
  element.style.position = 'static';
  element.style.inlineSize = '320px';
});
