import { module, test } from 'qunit';
import {
  click,
  find,
  fillIn,
  render,
  settled,
  waitUntil,
} from '@ember/test-helpers';
import { modifier } from 'ember-modifier';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import Transport from 'client-v2/components/transport';
import { MemoryFiles, MemoryStorage } from 'client-v2/project/storage';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import { CLOCK_START } from 'client-v2/midi/clock';
import { FakeAccess, FakeInput } from 'client-v2/tests/helpers/midi';
import { LOADING_SHOWN_AFTER_MS } from 'client-v2/audio/sounds-strings';

const PLAY = '[data-test-transport-play]';
const STOP = '[data-test-transport-stop]';
const RECORD = '[data-test-transport-record]';
const DECK = '[data-test-transport-deck]';

/**
 * A fetch of a built-in sound (`/samples/…`) that stays open until the test lets it go, then answers
 * with the real file (or, `fail`, with a 404): what the network does on a slow connection.
 */
function heldSamples(): {
  hold(): void;
  release(options?: { fail?: boolean }): void;
  restore(): void;
} {
  const real = window.fetch.bind(window);
  let open!: (fail: boolean) => void;
  let gate: Promise<boolean> | undefined;
  const hold = (): void => {
    gate = new Promise<boolean>((resolve) => (open = resolve));
  };
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : (input as Request).url;
    if (!gate || !url.includes('/samples/')) return real(input, init);
    return gate.then((fail) =>
      fail ? new Response('missing', { status: 404 }) : real(input, init),
    );
  };
  hold();
  return {
    hold,
    release: (options) => {
      open(options?.fail === true);
      gate = undefined;
    },
    restore: () => {
      window.fetch = real;
    },
  };
}

/** A phone's project bar at 320px, less its padding. */
const narrow = modifier<{ Element: HTMLElement }>((element) => {
  element.style.inlineSize = '304px';
  element.style.container = 'project-bar / inline-size';
});

module('Integration | Pending sounds', function (hooks) {
  setupRenderingTest(hooks);

  let net: ReturnType<typeof heldSamples>;

  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    const project = this.owner.lookup('service:project');
    project.storage = new MemoryStorage();
    project.files = new MemoryFiles();
    this.owner.lookup('service:view').phone = false;
    net = heldSamples();
  });
  hooks.afterEach(() => {
    net.restore();
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
  });

  const space = (): void => {
    find('[data-test-app-shell]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true }),
    );
  };

  const loaded = async (owner: {
    lookup: (name: 'service:audio') => { soundsPending: number };
  }): Promise<void> => {
    await waitUntil(() => owner.lookup('service:audio').soundsPending === 0);
    await settled();
  };

  test('the page draws and the scripts run while a sound’s fetch is held open', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    // (`render` has settled: boot is done and the fetches are still open)
    assert.true(audio.ready, 'the engine is up and the scripts have run');
    assert.true(audio.soundsPending > 0, 'sounds are on their way');
    assert.strictEqual(
      audio.engine!.buffers.get('kick')?.state,
      'loading',
      'the fetch has not answered',
    );
    assert.dom('[data-test-track-row]').exists('the track list is drawn');
    assert.dom(PLAY).exists();
    assert.true(
      audio.allControls('t-kick').length > 0,
      'a sampler without its sound still declares its controls',
    );
    assert.strictEqual(
      audio.runner!.missingSamples().length,
      0,
      'nothing failed',
    );
    net.release();
    await loaded(this.owner);
  });

  test('Play, the space bar, the MIDI clock and the song cannot start playback while sounds are pending, and can after', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    const midi = this.owner.lookup('service:midi');
    const pad = new FakeInput('in', 'Pad');
    midi.requestAccess = () => Promise.resolve(new FakeAccess(pad));
    await render(<template><AppShell /></template>);
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-menu]');
    await fillIn('[data-test-midi-clock-mode]', 'follow');
    // a song: two sections, Song mode (Play walks them)
    const project = this.owner.lookup('service:project');
    const arrangement = this.owner.lookup('service:arrangement');
    const snapshot = this.owner.lookup('service:snapshots').take();
    project.apply({
      type: 'addSection',
      section: { id: 'sec_1', snapshotId: snapshot, bars: 1 },
    });
    project.apply({ type: 'setPlayMode', mode: 'song' });
    assert.true(arrangement.wantsSong(), 'Play would walk the song');

    await waitUntil(() => audio.loadingShown);
    assert
      .dom(PLAY)
      .hasAttribute('aria-disabled', 'true', 'Play is disabled while pending');
    assert.dom(PLAY).hasAttribute('aria-label', /^Loading sounds, \d+ of \d+$/);
    assert.dom(RECORD).isDisabled('so is Record');
    assert.dom(STOP).isNotDisabled('Stop stays usable');

    await click(PLAY);
    space();
    pad.send(CLOCK_START);
    audio.toggle();
    audio.playNow();
    await settled();
    assert.false(audio.playing, 'nothing started it');
    assert.notStrictEqual(audio.engine!.transport.state, 'started');
    assert.strictEqual(
      arrangement.position,
      null,
      'the song did not begin either',
    );

    net.release();
    await loaded(this.owner);
    assert.dom(PLAY).doesNotHaveAttribute('aria-disabled');
    assert.dom(PLAY).hasAttribute('aria-label', 'Play');
    assert.dom(RECORD).isNotDisabled();
    await click(PLAY);
    assert.true(audio.playing, 'Play starts the song now');
    assert.notStrictEqual(arrangement.position, null, 'at its first section');
    await click(STOP);
    assert.false(audio.playing);

    space();
    assert.true(audio.playing, 'the space bar starts it now');
    audio.stop();
    pad.send(CLOCK_START);
    await waitUntil(() => audio.playing);
    assert.true(audio.playing, 'and so does the clock');
  });

  test('the indicator shows only after a moment, follows the load, and goes', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    assert.true(audio.soundsPending > 0);
    assert.dom(DECK).doesNotHaveAttribute('data-loading');
    await waitUntil(() => audio.loadingShown, { timeout: 2000 });
    assert.dom(DECK).hasAttribute('data-loading', 'true');
    assert
      .dom('[data-test-transport-loading]')
      .hasAttribute(
        'aria-hidden',
        'true',
        'a picture: the Play button says it',
      );
    assert.dom('[aria-live]', find(DECK)).doesNotExist();
    net.release();
    await loaded(this.owner);
    assert.dom(DECK).doesNotHaveAttribute('data-loading');
    assert.false(audio.loadingShown);
  });

  test('a load that ends before the moment is up never shows', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    net.release();
    await loaded(this.owner);
    await new Promise((resolve) =>
      setTimeout(resolve, LOADING_SHOWN_AFTER_MS + 100),
    );
    assert.false(audio.loadingShown, 'no flash');
    assert.dom(DECK).doesNotHaveAttribute('data-loading');
  });

  test('a sound that fails does not hold the transport: it is let go, reported, and the rest play', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    assert.true(audio.soundsPending > 0);
    net.release({ fail: true });
    await loaded(this.owner);
    assert.true(audio.canStart, 'the gate is open');
    assert.true(
      audio.runner!.missingSamples().length > 0,
      'the failure is reported the way it always was',
    );
    await click(PLAY);
    assert.true(audio.playing, 'Play works');
  });

  test('a sound added while playing does not stop playback, and Stop works while it loads', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    const project = this.owner.lookup('service:project');
    await render(<template><AppShell /></template>);
    net.release();
    await loaded(this.owner);
    await click(PLAY);
    assert.true(audio.playing);

    net.hold();
    project.apply({
      type: 'addSample',
      name: 'extra',
      source: { url: '/samples/snare.wav?x=1' },
    });
    await settled();
    assert.strictEqual(audio.soundsPending, 1, 'the new sound is pending');
    assert.true(audio.playing, 'still playing');
    assert.strictEqual(audio.engine!.transport.state, 'started');
    await click(STOP);
    assert.false(audio.playing, 'Stop is not held back');
    await click(PLAY);
    assert.false(audio.playing, 'but starting waits for the new sound');
    net.release();
    await loaded(this.owner);
    await click(PLAY);
    assert.true(audio.playing);
  });

  test('the transport is the same width whether sounds are loading or not, on a phone too', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    const size = (): { transport: number[]; play: number[] } => {
      const t = find('[data-test-transport]')!.getBoundingClientRect();
      const p = find(PLAY)!.getBoundingClientRect();
      return {
        transport: [t.width, t.height],
        play: [p.width, p.height],
      };
    };
    await this.owner.lookup('service:project').load();
    await render(
      <template>
        <div {{narrow}}><Transport /></div>
      </template>,
    );
    await audio.boot();
    await waitUntil(() => audio.loadingShown);
    const pending = size();
    net.release();
    await loaded(this.owner);
    assert.false(audio.loadingShown);
    assert.deepEqual(size(), pending, 'no shift, at 320px');
  });
});
