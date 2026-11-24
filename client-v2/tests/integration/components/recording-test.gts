import { module, test } from 'qunit';
import {
  click,
  fillIn,
  find,
  findAll,
  render,
  settled,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers';
import { modifier } from 'ember-modifier';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import Transport from 'client-v2/components/transport';
import type AudioService from 'client-v2/services/audio';
import type RecorderService from 'client-v2/services/recorder';
import type { Tap } from 'client-v2/audio/recording/tap';

const RATE = 44100;

/** A tap that hears what a test says (see the recorder's unit tests). */
function fakeTap(): Tap & { hear(frames: number): void } {
  const tap = {
    sampleRate: RATE,
    maxFrames: RATE * 600,
    started: false,
    onChunk: null as Tap['onChunk'],
    onEnd: null as Tap['onEnd'],
    now: () => 10,
    startAt() {
      tap.started = true;
    },
    stop() {
      if (tap.started) queueMicrotask(() => tap.onEnd?.(false));
    },
    hear(frames: number) {
      tap.onChunk?.(
        new Float32Array(frames).fill(0.25),
        new Float32Array(frames).fill(-0.25),
        0,
      );
    },
  };
  return tap;
}

/** The width of a phone's project bar at 320px: the page less the bar's padding. */
const narrow = modifier<{ Element: HTMLElement }>((element) => {
  element.style.inlineSize = '304px';
  element.style.overflow = 'hidden';
  // (the project bar is the container the transport's phone sizes are asked of)
  element.style.container = 'project-bar / inline-size';
});

module('Integration | Component | recording', function (hooks) {
  setupRenderingTest(hooks);

  let audio: AudioService;
  let recorder: RecorderService;

  hooks.beforeEach(function () {
    audio = this.owner.lookup('service:audio');
    recorder = this.owner.lookup('service:recorder');
  });

  /** A take, made the way a person does: Record while playing, then Record again. */
  const takeOne = async (tap: ReturnType<typeof fakeTap>): Promise<void> => {
    audio.playing = true;
    let release!: (event: { time: number }) => void;
    audio.atNextBar = (callback) => {
      release = callback;
      return () => undefined;
    };
    await click('[data-test-transport-record]');
    release({ time: 1 });
    tap.hear(RATE);
    await click('[data-test-transport-record]');
    await waitUntil(
      async () =>
        (await audio.shelf()).some((file) => file.group) ||
        recorder.unsaved.length > 0,
      { timeout: 5000 },
    );
    audio.playing = false;
    await settled();
  };

  const width = (): number =>
    find('[data-test-transport]')!.getBoundingClientRect().width;

  test('the Record button is a named toggle, and the transport is the same width idle, armed and recording', async function (assert) {
    await render(<template><Transport /></template>);
    await audio.boot();
    audio.tap = fakeTap();
    await settled();

    assert.dom('[data-test-transport-record]').hasAria('label', 'Record');
    assert.dom('[data-test-transport-record]').hasAria('pressed', 'false');
    assert.dom('[data-test-transport-time]').exists('the time cell is there');
    assert.dom('[data-test-transport-time]').hasText('');
    const idle = width();

    recorder.state = 'armed';
    await settled();
    assert.dom('[data-test-transport-record]').hasAria('pressed', 'true');
    assert
      .dom('[data-test-transport-record]')
      .hasAttribute('data-state', 'armed');
    assert.strictEqual(width(), idle, 'armed');

    recorder.state = 'recording';
    recorder.elapsed = 605;
    await settled();
    assert.dom('[data-test-transport-time]').hasText('10:05');
    assert.strictEqual(width(), idle, 'recording');
  });

  test('the transport fits a 320px phone with the time showing', async function (assert) {
    await render(
      <template>
        {{! the project bar's padding on a phone is 0.5rem each side }}
        <div {{narrow}} data-test-box>
          <Transport />
        </div>
      </template>,
    );
    recorder.state = 'recording';
    recorder.elapsed = 599;
    await settled();
    const box = find('[data-test-box]')!;
    const bar = find('[data-test-transport]')!;
    assert.true(
      bar.scrollWidth <= box.clientWidth,
      `${bar.scrollWidth} of ${box.clientWidth}`,
    );
    // (layout sizes: the test container is drawn scaled down)
    const rec = find('[data-test-transport-record]') as HTMLElement;
    assert.true(rec.offsetWidth >= 32, 'still a target');
    assert.true(rec.offsetHeight >= 32, 'still a target');
    recorder.state = 'idle';
  });

  test('without AudioWorklet Record is disabled and says why', async function (assert) {
    await render(<template><Transport /></template>);
    await audio.boot();
    audio.tap = null;
    audio.tapError =
      'Recording needs AudioWorklet, which this browser does not have.';
    await settled();
    assert.dom('[data-test-transport-record]').isDisabled();
    const why = find('[data-test-transport-record]')!.getAttribute(
      'aria-describedby',
    )!;
    assert.dom(`#${why}`).includesText('needs AudioWorklet');
  });

  test('a take saved while Sounds is closed marks the button; seeing Recordings clears it', async function (assert) {
    await render(
      <template><AppShell @initialSidebarOpen={{false}} /></template>,
    );
    await audio.boot();
    const tap = fakeTap();
    audio.tap = tap;
    await settled();
    assert.dom('[data-test-new-recording]').hasAttribute('data-on', 'false');
    await takeOne(tap);
    assert.dom('[data-test-new-recording]').hasAttribute('data-on', 'true');
    assert.dom('[data-test-new-recording]').includesText('New recording');
    assert.dom('[data-test-sound-browser]').doesNotExist('it did not open');

    await click('[data-test-sidebar-toggle]');
    assert.dom('[data-test-sounds-tab="library"]').hasAria('selected', 'true');
    assert.dom('[data-test-new-recording]').hasAttribute('data-on', 'true');
    await click('[data-test-sounds-tab="mine"]');
    await click('[data-test-sound-folder="Recordings"]');
    assert.dom('[data-test-new-recording]').hasAttribute('data-on', 'false');
    assert.strictEqual(findAll('[data-test-sound-row]').length, 1);
  });

  test('a take saved while Sounds is open opens My sounds on Recordings with the take selected', async function (assert) {
    await render(
      <template><AppShell @initialSidebarOpen={{true}} /></template>,
    );
    await audio.boot();
    const tap = fakeTap();
    audio.tap = tap;
    await settled();
    await takeOne(tap);
    await settled();
    assert.dom('[data-test-sounds-tab="mine"]').hasAria('selected', 'true');
    assert.dom('[data-test-shelf-group="Recordings"]').exists();
    assert.strictEqual(findAll('[data-test-sound-row]').length, 1);
    assert.dom('[data-test-sound-row]').hasAttribute('data-selected', 'true');
    assert.dom('[data-test-sound-row]').includesText('Untitled project');
    assert.dom('[data-test-shelf-storage]').includesText('My sounds use');
    assert.dom('[data-test-new-recording]').hasAttribute('data-on', 'false');
  });

  test('a recording can be previewed, renamed in place, downloaded and deleted', async function (assert) {
    await render(
      <template><AppShell @initialSidebarOpen={{true}} /></template>,
    );
    await audio.boot();
    const tap = fakeTap();
    audio.tap = tap;
    await settled();
    await takeOne(tap);
    await settled();
    const downloads: string[] = [];
    recorder.download = (_blob, name) => downloads.push(name);
    const row = '[data-test-sound-row]';
    const name = find(row)!.getAttribute('data-test-sound-row')!;
    assert.dom(`${row} [data-test-sound-hear]`).exists('preview');
    assert.dom(row).includesText('0:01');

    await click(`${row} .popup-menu__button`);
    await click(findAll('[role="menuitem"]')[0]!);
    assert.dom('[data-test-shelf-rename-field]').exists('in the row');
    await fillIn('[data-test-shelf-rename-field]', 'Hats');
    await triggerKeyEvent('[data-test-shelf-rename-field]', 'keydown', 'Enter');
    assert.dom(row).hasAttribute('data-test-sound-row', 'Hats');
    assert.notStrictEqual(name, 'Hats');

    await click(`${row} .popup-menu__button`);
    const items = findAll('[role="menuitem"]').map((item) =>
      item.textContent.trim(),
    );
    assert.deepEqual(items, ['Rename…', 'Download .wav', 'Delete…']);
    await click(findAll('[role="menuitem"]')[1]!);
    assert.deepEqual(downloads, ['Hats.wav']);

    await click(`${row} .popup-menu__button`);
    await click(findAll('[role="menuitem"]')[2]!);
    assert.dom('[data-test-shelf-delete]').exists('asked first, in the panel');
    await click('[data-test-shelf-delete-cancel]');
    assert.strictEqual(findAll(row).length, 1);
    await click(`${row} .popup-menu__button`);
    await click(findAll('[role="menuitem"]')[2]!);
    await click('[data-test-shelf-delete-confirm]');
    assert.strictEqual(findAll(row).length, 0);
    assert.dom('[data-test-shelf-empty]').exists();
  });

  test('a take that could not be saved is in Recordings with Download', async function (assert) {
    await render(
      <template><AppShell @initialSidebarOpen={{true}} /></template>,
    );
    await audio.boot();
    const tap = fakeTap();
    audio.tap = tap;
    const project = this.owner.lookup('service:project');
    project.files.put = () => Promise.resolve(false);
    await settled();
    await takeOne(tap);
    await settled();
    assert.strictEqual(recorder.unsaved.length, 1);
    assert.dom('[data-test-sound-row]').includesText('not saved');
    assert.dom('[data-test-take-save-again]').exists();
    const downloads: string[] = [];
    recorder.download = (_blob, name) => downloads.push(name);
    await click('[data-test-sound-row] .popup-menu__button');
    const items = findAll('[role="menuitem"]').map((item) =>
      item.textContent.trim(),
    );
    assert.true(items.includes('Download .wav'));
    await click(findAll('[role="menuitem"]')[1]!);
    assert.strictEqual(downloads.length, 1);
  });
});
