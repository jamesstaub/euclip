import { module, test } from 'qunit';
import { settled, waitUntil } from '@ember/test-helpers';
import { setupTest } from 'client-v2/tests/helpers';
import type Owner from '@ember/owner';
import { CaptureTap, type Tap } from 'client-v2/audio/recording/tap';
import { WAV_HEADER_BYTES } from 'client-v2/audio/recording/wav';

const RATE = 44100;

/** A tap that does what it is told: no audio, so a test says when a take starts, hears something and ends. */
class FakeTap implements Tap {
  sampleRate = RATE;
  maxFrames = RATE * 600;
  time = 0;
  starts: number[] = [];
  stops = 0;
  started = false;
  onChunk: Tap['onChunk'] = null;
  onEnd: Tap['onEnd'] = null;
  now(): number {
    return this.time;
  }
  startAt(time: number): void {
    this.starts.push(time);
    this.started = true;
  }
  stop(): void {
    this.stops++;
    if (this.started) queueMicrotask(() => this.onEnd?.(false));
  }
  hear(frames: number, level = 0.5): void {
    this.time = Math.max(this.time, 10);
    this.onChunk?.(
      new Float32Array(frames).fill(level),
      new Float32Array(frames).fill(-level),
      0,
    );
  }
}

async function setup(owner: Owner) {
  const audio = owner.lookup('service:audio');
  const recorder = owner.lookup('service:recorder');
  const project = owner.lookup('service:project');
  const view = owner.lookup('service:view');
  await audio.boot();
  await audio.runner!.samplesReady();
  const tap = new FakeTap();
  audio.tap = tap;
  const shelf = async () => (await audio.shelf()).filter((f) => f.group);
  return { audio, recorder, project, view, tap, shelf };
}

module('Unit | Service | recorder', function (hooks) {
  setupTest(hooks);

  test('stopped: Record arms, and Play starts the take with the first step', async function (assert) {
    const t = await setup(this.owner);
    // what the scheduler hands out for bar 0, asked for the way the recorder asks
    let bar0 = -1;
    t.audio.everyBar((event) => {
      if (bar0 < 0) bar0 = event.time;
    });
    t.recorder.toggle();
    assert.strictEqual(t.recorder.state, 'armed');
    assert.deepEqual(t.tap.starts, [], 'nothing is recorded yet');

    t.audio.play();
    await t.audio.engine!.render();
    assert.strictEqual(t.recorder.state, 'recording');
    assert.strictEqual(t.tap.starts.length, 1, 'one take');
    assert.strictEqual(
      t.tap.starts[0],
      bar0,
      'on the time the first step is scheduled for',
    );
    t.audio.stop();
    await settled();
  });

  test('Record while playing waits for the next bar', async function (assert) {
    const t = await setup(this.owner);
    t.audio.playing = true;
    let release: ((event: { time: number }) => void) | undefined;
    let everyBar = 0;
    t.audio.atNextBar = (callback) => {
      release = callback;
      return () => undefined;
    };
    t.audio.everyBar = () => {
      everyBar++;
      return () => undefined;
    };
    t.recorder.toggle();
    assert.strictEqual(t.recorder.state, 'armed');
    assert.deepEqual(t.tap.starts, [], 'waiting for the bar');
    assert.strictEqual(everyBar, 0, 'it is the next bar, not Play');

    release!({ time: 7.5 });
    assert.strictEqual(t.recorder.state, 'recording');
    assert.deepEqual(t.tap.starts, [7.5]);
  });

  test('Record again while armed gives up; Stop does too', async function (assert) {
    const t = await setup(this.owner);
    t.recorder.toggle();
    t.recorder.toggle();
    assert.strictEqual(t.recorder.state, 'idle');
    t.recorder.toggle();
    t.audio.stop();
    assert.strictEqual(t.recorder.state, 'idle');
    t.audio.play();
    await t.audio.engine!.render();
    assert.deepEqual(t.tap.starts, [], 'nothing began');
  });

  test('stop ends the take and saves it to the shelf, in Recordings, named for the project and the time', async function (assert) {
    const t = await setup(this.owner);
    const persisted: boolean[] = [];
    const storage = navigator.storage;
    const original = storage.persist.bind(storage);
    storage.persist = () => {
      persisted.push(true);
      return Promise.resolve(false);
    };
    window.localStorage.removeItem('euclip:persist-asked');
    try {
      t.audio.playing = true;
      let release!: (event: { time: number }) => void;
      t.audio.atNextBar = (callback) => {
        release = callback;
        return () => undefined;
      };
      t.recorder.toggle();
      const before = new Date();
      release({ time: 1 });
      t.tap.hear(RATE); // a second
      t.tap.hear(RATE / 2);
      t.audio.stop();
      await waitUntil(async () => (await t.shelf()).length === 1);
      await settled();

      assert.strictEqual(t.recorder.state, 'idle');
      const [take] = await t.shelf();
      const stamp = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
      assert.true(
        [
          `Untitled project ${stamp(before)}`,
          `Untitled project ${stamp(new Date())}`,
        ].includes(take!.name),
        take!.name,
      );
      assert.strictEqual(take!.group, 'Recordings');
      assert.strictEqual(take!.type, 'audio/wav');
      assert.strictEqual(take!.duration, 1.5);
      assert.strictEqual(take!.size, WAV_HEADER_BYTES + RATE * 1.5 * 4);
      assert.true(t.view.newRecording, 'the browser was closed: only marked');
      assert.strictEqual(persisted.length, 1, 'persistence was asked for');

      // a second take in the same minute has a name of its own
      t.audio.playing = true;
      t.recorder.toggle();
      release({ time: 2 });
      t.tap.hear(RATE);
      t.audio.stop();
      await waitUntil(async () => (await t.shelf()).length === 2);
      await settled();
      const names = (await t.shelf()).map((f) => f.name);
      assert.strictEqual(new Set(names).size, 2, names.join(' | '));
      assert.strictEqual(persisted.length, 1, 'only asked once');
    } finally {
      storage.persist = original;
    }
  });

  test('a take saved while the browser is open goes to it', async function (assert) {
    const t = await setup(this.owner);
    t.view.soundsOpen = true;
    t.audio.playing = true;
    let release!: (event: { time: number }) => void;
    t.audio.atNextBar = (callback) => {
      release = callback;
      return () => undefined;
    };
    t.recorder.toggle();
    release({ time: 1 });
    t.tap.hear(RATE);
    t.recorder.toggle(); // Record again ends it
    await waitUntil(async () => (await t.shelf()).length === 1);
    await settled();
    const [take] = await t.shelf();
    assert.strictEqual(t.view.soundsTab, 'mine');
    assert.strictEqual(t.view.shelfGroup, 'Recordings');
    assert.strictEqual(t.view.showRecording, `file:${take!.id}`);
    assert.false(t.view.newRecording, 'no mark: it is on screen');
  });

  test('a take that ends at the cap is saved as if stopped by hand', async function (assert) {
    const t = await setup(this.owner);
    t.audio.playing = true;
    let release!: (event: { time: number }) => void;
    t.audio.atNextBar = (callback) => {
      release = callback;
      return () => undefined;
    };
    t.recorder.toggle();
    release({ time: 1 });
    t.tap.hear(RATE);
    t.tap.onEnd!(true);
    await waitUntil(async () => (await t.shelf()).length === 1);
    assert.strictEqual(t.recorder.state, 'idle');
  });

  test('rename, download and delete work on the shelf; a take that could not be saved stays here, with Download', async function (assert) {
    const t = await setup(this.owner);
    const downloads: { name: string; size: number }[] = [];
    t.recorder.download = (blob, name) =>
      downloads.push({ name, size: blob.size });
    const record = async (count: number) => {
      t.audio.playing = true;
      let release!: (event: { time: number }) => void;
      t.audio.atNextBar = (callback) => {
        release = callback;
        return () => undefined;
      };
      t.recorder.toggle();
      release({ time: 1 });
      t.tap.hear(RATE / 10);
      t.audio.stop();
      await waitUntil(
        async () =>
          (await t.shelf()).length + t.recorder.unsaved.length === count,
      );
      await settled();
    };
    await record(1);
    const [take] = await t.shelf();

    assert.true(await t.recorder.rename(take!.id, '  Kick loop  '));
    assert.strictEqual((await t.shelf())[0]!.name, 'Kick loop');
    assert.false(await t.recorder.rename(take!.id, '   '), 'not nothing');

    await t.recorder.downloadFile(take!.id, 'Kick loop');
    assert.deepEqual(downloads, [
      { name: 'Kick loop.wav', size: WAV_HEADER_BYTES + (RATE / 10) * 4 },
    ]);

    // a save that fails keeps the take in memory
    const put = t.project.files.put.bind(t.project.files);
    t.project.files.put = () => Promise.resolve(false);
    await record(2);
    assert.strictEqual((await t.shelf()).length, 1, 'not on the shelf');
    assert.strictEqual(t.recorder.unsaved.length, 1, 'kept here');
    const lost = t.recorder.unsaved[0]!;
    await t.recorder.downloadFile(lost.id, lost.name);
    assert.strictEqual(downloads.length, 2, 'it can still be downloaded');
    t.project.files.put = put;
    assert.true(await t.recorder.saveAgain(lost.id));
    assert.strictEqual(t.recorder.unsaved.length, 0);
    assert.strictEqual((await t.shelf()).length, 2);

    await t.recorder.remove(take!.id);
    assert.false(
      (await t.shelf()).map((f) => f.id).includes(take!.id),
      'deleted',
    );
  });

  test('through the real tap: what the main output made is what the take holds, sample for sample, and a script rebuilt meanwhile does not matter', async function (assert) {
    const t = await setup(this.owner);
    const engine = t.audio.engine!;
    const tap = await CaptureTap.create(
      engine.context,
      engine.bus('main').output,
      {
        maxSeconds: 1.5,
      },
    );
    t.audio.tap = tap;
    let bar0 = -1;
    t.audio.everyBar((event) => {
      if (bar0 < 0) bar0 = event.time;
    });
    t.recorder.toggle();
    // scripts rebuilt while the take is armed (and so, in the same graph, while it runs)
    await t.audio.runNow('t-kick');
    await t.audio.runNow('t-kick');
    t.audio.play();
    const rendered = await engine.render();
    await waitUntil(async () => (await t.shelf()).length === 1, {
      timeout: 5000,
    });
    const [take] = await t.shelf();
    const file = await t.project.files.get(take!.id);
    const bytes = new DataView(file!.bytes);
    const frames = (file!.bytes.byteLength - WAV_HEADER_BYTES) / 4;
    assert.strictEqual(frames, Math.round(1.5 * RATE), 'the cap: 1.5 s here');
    assert.strictEqual(take!.duration, 1.5);

    const first = Math.round(bar0 * RATE);
    const left = rendered.getChannelData(0);
    const right = rendered.getChannelData(1);
    const heard: number[] = [];
    const want: number[] = [];
    for (let i = 0; i < frames; i++) {
      const l = bytes.getInt16(WAV_HEADER_BYTES + 4 * i, true) / 32768;
      const r = bytes.getInt16(WAV_HEADER_BYTES + 4 * i + 2, true) / 32768;
      heard.push(l, r);
      want.push(left[first + i]!, right[first + i]!);
    }
    const loud = heard.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0);
    assert.true(loud > 0.01, `there is sound in it (peak ${loud})`);
    // The context's destination scales what it is given by a hair (0.99984 in Chrome, with or without a
    // tap): that one factor is fitted, and what is left must be 16-bit rounding. A start one sample off
    // would leave errors a hundred times that size.
    let dot = 0;
    let norm = 0;
    for (let i = 0; i < heard.length; i++) {
      dot += heard[i]! * want[i]!;
      norm += want[i]! * want[i]!;
    }
    const scale = dot / norm;
    assert.true(Math.abs(scale - 1) < 1e-3, `scale ${scale}`);
    let worst = 0;
    for (let i = 0; i < heard.length; i++) {
      if (Math.abs(want[i]!) < 0.99) {
        worst = Math.max(worst, Math.abs(heard[i]! - want[i]! * scale));
      }
    }
    assert.true(worst <= 1 / 32768, `worst error ${worst}`);
  });
});
