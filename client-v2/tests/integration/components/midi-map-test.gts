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
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import { MemoryFiles, MemoryStorage } from 'client-v2/project/storage';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import { controlKey } from 'client-v2/project/schema';
import { controlTarget } from 'client-v2/midi/mapping';
import {
  CC,
  FakeAccess,
  FakeInput,
  NOTE_ON,
} from 'client-v2/tests/helpers/midi';

const CUTOFF = controlKey('#filter', 'frequency');
const CUTOFF_TARGET = controlTarget('t-kick', CUTOFF);
const row = (key: string): string => `[data-test-control="${key}"]`;
const target = (key: string): string => `[data-midi-target="${key}"]`;
const box = (key: string): string => `[data-test-midi-map-box="${key}"]`;
const badge = (key: string): string => `[data-test-midi-badge="${key}"]`;
const MUTE = 'strip:t-kick:mute';

module('Integration | MIDI map mode', function (hooks) {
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

  // the page is drawn at twice the container's size (scaled to half): tall enough that the footer's
  // controls are on screen, as the overlay only marks what can be seen
  hooks.beforeEach(function () {
    const container = document.getElementById('ember-testing-container')!;
    const was = container.getAttribute('style');
    container.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;';
    (this as unknown as { restore: () => void }).restore = () =>
      was === null
        ? container.removeAttribute('style')
        : container.setAttribute('style', was);
  });
  hooks.afterEach(function () {
    (this as unknown as { restore: () => void }).restore();
  });

  function withPad(owner: { lookup: (name: 'service:midi') => unknown }) {
    const midi = owner.lookup(
      'service:midi',
    ) as import('client-v2/services/midi').default;
    const pad = new FakeInput('a', 'Pad');
    let asked = 0;
    midi.requestAccess = () => {
      asked++;
      return Promise.resolve(new FakeAccess(pad));
    };
    return { pad, asked: () => asked };
  }

  const size = (selector: string): [number, number] => {
    const rect = find(selector)!.getBoundingClientRect();
    return [rect.width, rect.height];
  };

  const cutoff = (owner: {
    lookup: (name: 'service:audio') => unknown;
  }): unknown =>
    (
      owner.lookup(
        'service:audio',
      ) as import('client-v2/services/audio').default
    )
      .allControls('t-kick')
      .find((control) => control.key === CUTOFF)?.value;

  test('entering and leaving: the project menu item, the panel toggle, Esc and Done', async function (assert) {
    const { asked } = withPad(this.owner);
    const map = this.owner.lookup('service:midi-map');
    await render(<template><AppShell /></template>);
    assert.strictEqual(asked(), 0, 'nothing is asked on load');
    assert.dom('[data-test-midi-map]').doesNotExist();
    assert.dom('[data-test-midi-map-bar]').doesNotExist();

    // from the menu, without opening the panel
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');
    assert.true(map.mapMode);
    assert.strictEqual(asked(), 1, 'entering is a gesture: it asks');
    assert
      .dom('[data-test-project-panel]')
      .doesNotExist('the menu got out of the way');
    assert.dom('[data-test-midi-map-bar]').hasText('MIDI map Done');
    assert.dom(document.documentElement).hasAttribute('data-midi-map', 'on');
    assert.dom('.midi-map-live').includesText('MIDI map mode on');

    await click('[data-test-midi-map-done]');
    assert.false(map.mapMode);
    assert.dom('[data-test-midi-map-bar]').doesNotExist();
    assert.dom(document.documentElement).doesNotHaveAttribute('data-midi-map');
    assert.dom('.midi-map-live').hasText('MIDI map mode off');

    // from the panel
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-menu]');
    assert.dom('[data-test-midi-map-toggle]').hasAria('checked', 'false');
    await click('[data-test-midi-map-toggle]');
    assert.true(map.mapMode);
    assert.dom('[data-test-midi-map-bar]').exists();

    // Esc leaves
    await triggerKeyEvent(document.body, 'keydown', 'Escape');
    assert.false(map.mapMode);

    // the menu item turns it off again, and the panel's switch shows the state
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');
    await click('[data-test-project-menu-button]');
    assert.dom('[data-test-midi-map-menu]').hasAria('pressed', 'true');
    await click('[data-test-midi-map-menu]');
    assert.false(map.mapMode);
    assert.false(
      JSON.stringify(
        JSON.parse(window.localStorage.getItem(VIEW_STORAGE_KEY) ?? '{}'),
      ).includes('mapMode'),
      'view state only: not stored',
    );
  });

  test('without Web MIDI the mode cannot be entered', async function (assert) {
    await render(<template><AppShell /></template>);
    await click('[data-test-project-menu-button]');
    assert.dom('[data-test-midi-map-menu]').isDisabled();
  });

  test('every kind of target is highlighted and declares its key', async function (assert) {
    withPad(this.owner);
    const project = this.owner.lookup('service:project');
    await render(<template><AppShell /></template>);
    await click('[data-test-rows-view-option="song"]');
    await click('[data-test-snapshot-save]');
    const id = project.doc.snapshots[0]!.id;
    await click('[data-test-rows-view-option="sequence"]');
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');

    const keys = [
      CUTOFF_TARGET,
      'strip:t-kick:level',
      'strip:t-kick:pan',
      MUTE,
      'strip:t-kick:solo',
      'transport:play',
      'transport:stop',
    ];
    assert.dom(row(CUTOFF)).hasAttribute('data-midi-target', CUTOFF_TARGET);
    assert
      .dom('[data-test-strip-level]')
      .hasAttribute('data-midi-target', keys[1]!);
    assert
      .dom('[data-test-strip-pan]')
      .hasAttribute('data-midi-target', keys[2]!);
    assert.dom('[data-test-strip-mute]').hasAttribute('data-midi-target', MUTE);
    assert
      .dom('[data-test-strip-solo]')
      .hasAttribute('data-midi-target', keys[4]!);
    assert
      .dom('[data-test-transport-play]')
      .hasAttribute('data-midi-target', 'transport:play');
    assert
      .dom('[data-test-transport-stop]')
      .hasAttribute('data-midi-target', 'transport:stop');
    for (const key of keys) {
      assert.dom(box(key)).exists(`${key} is highlighted`);
      const mark = find(box(key))!.getBoundingClientRect();
      const real = find(target(key))!.getBoundingClientRect();
      assert.true(
        Math.abs(mark.width - real.width) <= 2,
        `${key} is covered exactly, across`,
      );
      assert.true(
        Math.abs(mark.height - real.height) <= 2,
        `${key} is covered exactly, down`,
      );
    }

    // snapshot cards
    await click('[data-test-rows-view-option="song"]');

    find(`[data-test-snapshot="${id}"]`)!.scrollIntoView();
    await waitUntil(() => find(box(`snapshot:${id}`)));
    assert
      .dom(`[data-test-snapshot="${id}"]`)
      .hasAttribute('data-midi-target', `snapshot:${id}`);
    assert.dom(box(`snapshot:${id}`)).exists();

    // each says that the mode is on, in its description
    assert
      .dom(`[data-test-snapshot="${id}"]`)
      .hasAttribute('aria-description', 'MIDI map mode, not mapped');
  });

  test('a click selects and does not operate: slider, mute, play, snapshot', async function (assert) {
    withPad(this.owner);
    const project = this.owner.lookup('service:project');
    const audio = this.owner.lookup('service:audio');
    const snapshots = this.owner.lookup('service:snapshots');
    const map = this.owner.lookup('service:midi-map');
    await render(<template><AppShell /></template>);
    await click('[data-test-rows-view-option="song"]');
    await click('[data-test-snapshot-save]');
    const id = project.doc.snapshots[0]!.id;
    snapshots.currentId = null;
    await click('[data-test-rows-view-option="sequence"]');
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');
    const before = cutoff(this.owner);

    // a drag on the slider
    const slider = `${row(CUTOFF)} [role="slider"]`;
    const rect = find(slider)!.getBoundingClientRect();
    await triggerEvent(slider, 'pointerdown', {
      clientX: rect.left + 2,
      clientY: rect.top + rect.height / 2,
      pointerId: 1,
      isPrimary: true,
      button: 0,
    });
    await triggerEvent(slider, 'pointermove', {
      clientX: rect.left + 2,
      clientY: rect.top + 2,
      pointerId: 1,
    });
    await triggerEvent(slider, 'pointerup', { pointerId: 1 });
    await click(slider);
    assert.strictEqual(cutoff(this.owner), before, 'the slider did not move');
    assert.strictEqual(map.learning, CUTOFF_TARGET, 'it is selected');
    assert.dom(row(CUTOFF)).hasAttribute('data-midi-learning', 'true');
    assert.dom(box(CUTOFF_TARGET)).hasAttribute('data-selected', 'true');

    // keys on the slider do not move it; Enter selects
    await triggerKeyEvent(slider, 'keydown', 'ArrowRight');
    assert.strictEqual(cutoff(this.owner), before);

    const mute = project.tracks[0]!.mute;
    await click('[data-test-strip-mute]');
    assert.strictEqual(project.tracks[0]!.mute, mute, 'mute did not toggle');
    assert.strictEqual(map.learning, MUTE);
    assert
      .dom('[data-test-strip-mute]')
      .hasAttribute('data-midi-learning', 'true');
    assert
      .dom(row(CUTOFF))
      .doesNotHaveAttribute('data-midi-learning', 'selecting another moves it');

    await click('[data-test-transport-play]');
    assert.false(audio.playing, 'Play did not start');
    assert.strictEqual(map.learning, 'transport:play');

    await click('[data-test-rows-view-option="song"]');
    await click(`[data-test-snapshot="${id}"] [data-test-snapshot-pad]`);
    assert.strictEqual(
      snapshots.currentId,
      null,
      'the snapshot was not recalled',
    );
    assert.strictEqual(map.learning, `snapshot:${id}`);

    // Enter selects from the keyboard
    await click('[data-test-rows-view-option="sequence"]');
    await triggerKeyEvent('[data-test-strip-solo]', 'keydown', 'Enter');
    assert.strictEqual(map.learning, 'strip:t-kick:solo');
    assert.notOk(project.tracks[0]!.solo);

    // empty space deselects; tabs still work
    await click('[data-test-app-shell]');
    assert.strictEqual(map.learning, null);
    assert.dom('[data-test-rows-view-option="song"]').exists();
  });

  test('the next message maps the selected element; a wrong move is corrected; mapped messages still drive', async function (assert) {
    const { pad } = withPad(this.owner);
    const project = this.owner.lookup('service:project');
    const map = this.owner.lookup('service:midi-map');
    await render(<template><AppShell /></template>);
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');

    assert.dom(badge(MUTE)).doesNotExist();
    await click('[data-test-strip-mute]');
    assert.notOk(project.tracks[0]!.mute, 'the click did not toggle');
    pad.send(...NOTE_ON(1, 36));
    await settled();
    assert.strictEqual(project.doc.midiMappings[0]?.target, MUTE);
    assert.notOk(
      project.tracks[0]!.mute,
      'the learned message does not toggle it',
    );
    assert.dom(badge(MUTE)).includesText('Note 36 ch 1');
    assert.strictEqual(map.learning, MUTE, 'it stays selected');

    // a wrong move: another control replaces the mapping
    pad.send(...CC(1, 9, 100));
    await settled();
    assert.deepEqual(
      project.doc.midiMappings.map((item) => [item.target, item.source.number]),
      [[MUTE, 9]],
    );
    assert.dom(badge(MUTE)).includesText('CC 9 ch 1');

    // another element: its own mapping; the first keeps its
    await click(`${row(CUTOFF)} [role="slider"]`);
    pad.send(...CC(1, 21, 64));
    await settled();
    assert.strictEqual(project.doc.midiMappings.length, 2);
    assert.dom(badge(CUTOFF_TARGET)).includesText('CC 21 ch 1');
    assert.dom(badge(MUTE)).exists('the mapped elements keep their badges');

    // mapped messages drive the app while the mode is on, and do not remap the selected element
    const level = cutoff(this.owner);
    pad.send(...CC(1, 21, 127));
    await settled();
    assert.notStrictEqual(
      cutoff(this.owner),
      level,
      'the mapped controller moves the slider',
    );
    pad.send(...CC(1, 9, 127));
    await settled();
    assert.true(project.tracks[0]!.mute, 'CC 9 throws mute');
    assert.strictEqual(project.doc.midiMappings.length, 2);
    assert.strictEqual(map.learning, CUTOFF_TARGET);

    // and the learned source steals nothing: a source mapped elsewhere that is learned moves the mapping
    await click('[data-test-transport-stop]');
    pad.send(...CC(1, 9, 100));
    await settled();
    assert.deepEqual(
      project.doc.midiMappings.map((item) => item.target).sort(),
      [CUTOFF_TARGET, 'transport:stop'].sort(),
      'an unmapped target that is waiting takes the source, as Learn does',
    );
  });

  test('remove a mapping: Delete on the selected element, and its badge’s ×', async function (assert) {
    const { pad } = withPad(this.owner);
    const project = this.owner.lookup('service:project');
    await render(<template><AppShell /></template>);
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');

    await click('[data-test-strip-mute]');
    pad.send(...NOTE_ON(1, 36));
    await settled();
    assert.strictEqual(project.doc.midiMappings.length, 1);

    await triggerKeyEvent(document.body, 'keydown', 'Delete');

    assert.deepEqual(project.doc.midiMappings, []);
    assert.dom(badge(MUTE)).doesNotExist();
    assert
      .dom('[data-test-strip-mute]')
      .hasAttribute('data-midi-learning', 'true');
    assert
      .dom('[data-test-strip-mute]')
      .hasAttribute('aria-description', /selected, waiting for MIDI/);

    pad.send(...NOTE_ON(1, 37));
    await settled();
    assert
      .dom('[data-test-strip-mute]')
      .hasAttribute('aria-description', /mapped to Note 37 ch 1/);
    assert.dom('[data-test-midi-badge-remove]').exists({ count: 1 });
    assert
      .dom('[data-test-midi-badge-remove]')
      .hasAria('label', /^Remove mapping for .*Mute/);
    const hit = getComputedStyle(
      find('[data-test-midi-badge-remove]')!,
      '::after',
    );
    assert.true(parseFloat(hit.width) >= 32, `a hit area of ${hit.width}`);
    await click('[data-test-midi-badge-remove]');
    assert.deepEqual(project.doc.midiMappings, []);
    project.undo();
    assert.strictEqual(
      project.doc.midiMappings.length,
      1,
      'removing is an undo step',
    );
  });

  test('nothing changes size when the mode toggles or an element is selected and mapped', async function (assert) {
    const { pad } = withPad(this.owner);
    await render(<template><AppShell /></template>);
    const shapes = (): [number, number][] =>
      [
        row(CUTOFF),
        '[data-test-strip-mute]',
        '[data-test-strip-level]',
        '[data-test-transport-play]',
        '[data-test-app-shell]',
        '[data-test-transport]',
      ].map(size);
    const before = shapes();
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');

    assert.deepEqual(shapes(), before, 'on');
    const bar = size('[data-test-midi-map-bar]');
    await click('[data-test-strip-mute]');
    assert.deepEqual(shapes(), before, 'selected');
    pad.send(...NOTE_ON(1, 36));
    await settled();
    assert.deepEqual(shapes(), before, 'mapped');
    assert.deepEqual(
      size('[data-test-midi-map-bar]'),
      bar,
      'the bar is the same size',
    );
    await click('[data-test-midi-map-done]');
    assert.deepEqual(shapes(), before, 'off');
  });

  test('the track row’s menu no longer holds the channel strip’s MIDI groups', async function (assert) {
    withPad(this.owner);
    await render(<template><AppShell /></template>);
    await click(
      '[data-test-track="1"] .track__actions [data-test-menu-button]',
    );
    assert.dom('[data-test-menu-item="Learn MIDI"]').doesNotExist();
    assert.false(
      findAll('.menu *').some((node) =>
        /Channel .* MIDI/.test(node.textContent ?? ''),
      ),
    );
  });

  test('on a phone, at 320px: the bar fits and does not cover Play', async function (assert) {
    withPad(this.owner);
    this.owner.lookup('service:view').phone = true;
    const host = document.getElementById('ember-testing')!;
    const wasWidth = host.style.width;
    host.style.width = '320px';
    try {
      await render(<template><AppShell /></template>);
      await click('[data-test-project-menu-button]');
      await click('[data-test-midi-map-menu]');

      const bar = find('[data-test-midi-map-bar]')!.getBoundingClientRect();
      const root = find('[data-test-midi-map]')!.getBoundingClientRect();
      const play = find('[data-test-transport-play]')!.getBoundingClientRect();
      assert.true(bar.width <= root.width / 2, `${bar.width} of ${root.width}`);
      assert.true(bar.left >= root.left, 'inside the screen, left');
      assert.true(bar.right <= root.right, 'inside the screen, right');
      const overlap =
        bar.left < play.right &&
        bar.right > play.left &&
        bar.top < play.bottom &&
        bar.bottom > play.top;
      assert.false(overlap, 'the bar is not over Play');
      assert.dom('[data-test-midi-map-done]').exists();
      const done = find('[data-test-midi-map-done]') as HTMLElement;
      assert.true(done.offsetHeight >= 28, 'Done is a target');
    } finally {
      host.style.width = wasWidth;
    }
  });
});
