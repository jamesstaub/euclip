import { module, test } from 'qunit';
import {
  fillIn,
  find,
  render,
  settled,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import { MemoryFiles, MemoryStorage } from 'client-v2/project/storage';
import { AUTOSAVE_DELAY_MS } from 'client-v2/services/project';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import {
  CLOCK_CONTINUE,
  CLOCK_START,
  CLOCK_STOP,
  CLOCK_TICK,
} from 'client-v2/midi/clock';
import {
  FakeAccess,
  FakeInput,
  FakeOutput,
  NOTE_ON,
} from 'client-v2/tests/helpers/midi';

const MODE = '[data-test-midi-clock-mode]';
const PORT = '[data-test-midi-clock-port]';
const TEMPO = '[data-test-transport-tempo]';

/** `count` clock pulses at a tempo, from a time (ms), as the device sends them. */
function pulses(
  pad: FakeInput,
  bpm: number,
  count: number,
  from: number,
): number {
  const gap = 60000 / (bpm * 24);
  for (let n = 0; n < count; n++) pad.sendAt(from + n * gap, CLOCK_TICK);
  return from + count * gap;
}

module('Integration | MIDI clock', function (hooks) {
  setupRenderingTest(hooks);

  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    const project = this.owner.lookup('service:project');
    project.storage = new MemoryStorage();
    project.files = new MemoryFiles();
    const view = this.owner.lookup('service:view');
    view.phone = false;
  });
  hooks.afterEach(() => window.localStorage.removeItem(VIEW_STORAGE_KEY));

  function withDevices(owner: { lookup: (name: 'service:midi') => unknown }) {
    const midi = owner.lookup(
      'service:midi',
    ) as import('client-v2/services/midi').default;
    const pad = new FakeInput('in', 'Pad');
    const synth = new FakeOutput('out', 'Synth');
    const access = new FakeAccess(pad).withOutput(synth);
    let asked = 0;
    midi.requestAccess = () => {
      asked++;
      return Promise.resolve(access);
    };
    return { pad, synth, asked: () => asked };
  }

  async function openPanel(): Promise<void> {
    const { click } = await import('@ember/test-helpers');
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-menu]');
  }

  test('a saved clock mode asks for nothing on load, and nothing is sent', async function (assert) {
    const { synth, asked } = withDevices(this.owner);
    window.localStorage.setItem(
      VIEW_STORAGE_KEY,
      JSON.stringify({
        midiClock: { mode: 'send', output: null, input: null },
      }),
    );
    await render(<template><AppShell /></template>);

    assert.strictEqual(asked(), 0, 'no prompt');
    this.owner.lookup('service:audio').play();
    await settled();
    assert.deepEqual(synth.sent, []);
  });

  test('the Clock setting: choosing a mode asks for MIDI, the port chooser is there in every mode, and nothing moves', async function (assert) {
    const { asked } = withDevices(this.owner);
    await render(<template><AppShell /></template>);
    await openPanel();
    assert.strictEqual(asked(), 1, 'the panel asked');
    const box = (selector: string) => {
      const { width, height } = find(selector)!.getBoundingClientRect();
      return { width, height };
    };
    assert.dom(MODE).hasValue('off');
    assert.dom(PORT).isDisabled('off: no port to choose');
    const before = {
      clock: box('[data-test-midi-clock]'),
      panel: box('[data-test-midi-panel]'),
    };
    const transportBefore = box('[data-test-transport]');

    await fillIn(MODE, 'send');
    assert.dom(PORT).isNotDisabled();
    assert.dom(`${PORT} option`).hasText('Synth', 'outputs for Send');
    await fillIn(MODE, 'follow');
    assert.dom(`${PORT} option`).hasText('Pad', 'inputs for Follow');
    assert.deepEqual(box('[data-test-midi-clock]'), before.clock);
    assert.deepEqual(box('[data-test-midi-panel]'), before.panel);
    assert.deepEqual(
      box('[data-test-transport]'),
      transportBefore,
      'the transport keeps its width',
    );
    assert.dom(TEMPO).hasAttribute('readonly');
    assert.dom('[data-test-transport-unit]').hasText('ext');
    await fillIn(MODE, 'off');
    assert.dom(TEMPO).doesNotHaveAttribute('readonly');
    assert.dom('[data-test-transport-unit]').hasText('bpm');
    const stored = JSON.parse(
      window.localStorage.getItem(VIEW_STORAGE_KEY) ?? '{}',
    ) as {
      midiClock: { mode: string };
    };
    assert.strictEqual(
      stored.midiClock.mode,
      'off',
      'kept in this browser’s settings, not the project',
    );
  });

  test('Follow: Start and Stop drive the transport, pulses set the tempo with no undo step and no change mark', async function (assert) {
    const { pad } = withDevices(this.owner);
    const project = this.owner.lookup('service:project');
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    await openPanel();
    await fillIn(MODE, 'follow');
    await project.flush();
    const writes = { n: 0 };
    const write = project.storage.writeProject.bind(project.storage);
    project.storage.writeProject = (...args: Parameters<typeof write>) => {
      writes.n++;
      return write(...args);
    };
    const canUndo = project.canUndo;

    await audio.runner!.samplesReady();
    pad.send(CLOCK_START);
    await waitUntil(() => audio.playing);
    await project.flush();
    // (starting the transport writes something of its own: only what the clock does is looked at)
    writes.n = 0;
    let at = pulses(pad, 100, 48, 1000);
    await settled();
    assert.true(
      Math.abs(project.doc.bpm - 100) <= 1,
      `100: ${project.doc.bpm}`,
    );
    assert.dom(TEMPO).hasValue(String(project.doc.bpm));

    at = pulses(pad, 140, 60, at + 10);
    await settled();
    assert.true(
      Math.abs(project.doc.bpm - 140) <= 1,
      `140: ${project.doc.bpm}`,
    );

    // garbage: pulses a hair apart, then none of them a tempo
    const held = project.doc.bpm;
    for (let n = 0; n < 60; n++) pad.sendAt(at + n * 0.001, CLOCK_TICK);
    pad.send(0xfe);
    pad.send(0xff);
    assert.strictEqual(project.doc.bpm, held, 'garbage changes nothing');

    assert.strictEqual(project.canUndo, canUndo, 'no undo step');
    await new Promise((resolve) =>
      setTimeout(resolve, AUTOSAVE_DELAY_MS + 100),
    );
    assert.strictEqual(writes.n, 0, 'the project was not written for it');
    assert.strictEqual(project.saveState, 'saved', 'and is not marked changed');

    pad.send(CLOCK_STOP);
    await waitUntil(() => !audio.playing);
    pad.send(CLOCK_CONTINUE);
    await waitUntil(() => audio.playing);
    pad.send(CLOCK_STOP);
    await waitUntil(() => !audio.playing);
    assert.true(true);
  });

  test('Clock bytes are not mappable: Learn waits through them and takes the next note', async function (assert) {
    const { pad } = withDevices(this.owner);
    const project = this.owner.lookup('service:project');
    await render(<template><AppShell /></template>);
    const map = this.owner.lookup('service:midi-map');
    await map.midi.request();
    map.learn('strip:t-kick:mute');
    pad.send(CLOCK_TICK);
    pad.send(CLOCK_START);
    pad.send(CLOCK_STOP);
    assert.strictEqual(map.learning, 'strip:t-kick:mute', 'still waiting');
    pad.send(...NOTE_ON(1, 36));
    await settled();
    assert.strictEqual(project.doc.midiMappings[0]?.source.kind, 'note');
  });

  test('Off follows and sends nothing', async function (assert) {
    const { pad, synth } = withDevices(this.owner);
    const project = this.owner.lookup('service:project');
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    await openPanel();
    const bpm = project.doc.bpm;
    pad.send(CLOCK_START);
    pulses(pad, 77, 60, 500);
    await settled();
    assert.false(audio.playing);
    assert.strictEqual(project.doc.bpm, bpm);
    await audio.runner!.samplesReady();
    audio.play();
    await waitUntil(() => audio.playing);
    audio.stop();
    assert.deepEqual(synth.sent, []);
  });

  test('Send: Start, then pulses 24 to the beat at the tempo, and Stop', async function (assert) {
    const { synth } = withDevices(this.owner);
    const project = this.owner.lookup('service:project');
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    await openPanel();
    await fillIn(MODE, 'send');
    project.apply({ type: 'setBpm', bpm: 150 });
    await audio.runner!.samplesReady();
    audio.play();
    await waitUntil(
      () => synth.sent.filter((s) => s.data[0] === CLOCK_TICK).length >= 3,
    );
    assert.deepEqual(synth.sent[0]?.data, [CLOCK_START], 'Start first');
    // (the audio context of a headless browser is suspended, its clock standing at 0: only the pulses of
    // the look-ahead are due, which is all this needs. Arrival is real time and the two clocks are read a little differently each time: what is
    // asserted here is the shape; the exact stamps are the unit tests', on an injected clock)
    const times = synth.sent
      .filter((s) => s.data[0] === CLOCK_TICK)
      .map((s) => s.timestamp!);
    const gap = 60000 / (150 * 24);
    for (let n = 1; n < times.length; n++) {
      const step = times[n]! - times[n - 1]!;
      assert.true(Math.abs(step - gap) < gap / 2, `pulse ${n}: ${step}`);
    }
    audio.stop();
    assert.deepEqual(synth.sent.at(-1)?.data, [CLOCK_STOP]);
  });

  const bytes = (synth: FakeOutput): number[] =>
    synth.sent.map((s) => s.data[0]!).filter((b) => b !== CLOCK_TICK);

  test('Send: every way the transport starts and stops is told to the device; Send on while playing joins at a bar; off or another port stops the old one', async function (assert) {
    const { synth } = withDevices(this.owner);
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    await openPanel();
    await fillIn(MODE, 'send');

    await audio.runner!.samplesReady();
    // the Space key
    await triggerKeyEvent(document.body, 'keydown', ' ');
    await waitUntil(() => audio.playing);
    await settled();
    await triggerKeyEvent(document.body, 'keydown', ' ');
    await waitUntil(() => !audio.playing);
    assert.deepEqual(
      bytes(synth),
      [CLOCK_START, CLOCK_STOP],
      'Space and Space',
    );

    // the song's end: stopAt
    synth.sent.length = 0;
    await audio.runner!.samplesReady();
    audio.play();
    await waitUntil(() => audio.playing);
    audio.stopAt(0);
    await waitUntil(() => !audio.playing);
    assert.deepEqual(bytes(synth), [CLOCK_START, CLOCK_STOP], 'stopAt');

    // Send turned on while playing: Song Position and Continue at a bar, no Start
    await fillIn(MODE, 'off');
    await audio.runner!.samplesReady();
    audio.play();
    await waitUntil(() => audio.playing);
    synth.sent.length = 0;
    await fillIn(MODE, 'send');
    await waitUntil(
      () => synth.sent.some((s) => s.data[0] === CLOCK_CONTINUE),
      {
        timeout: 6000,
      },
    );
    const told = bytes(synth);
    assert.strictEqual(told[0], 0xf2, 'Song Position first');
    assert.strictEqual(told[1], CLOCK_CONTINUE);
    assert.false(told.includes(CLOCK_START), 'no Start');

    // Send turned off while playing: the device is stopped
    await fillIn(MODE, 'off');
    assert.strictEqual(synth.sent.at(-1)?.data[0], CLOCK_STOP, 'off: Stop');
    audio.stop();
    await settled();
  });
});
