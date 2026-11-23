import { module, test } from 'qunit';
import { settled } from '@ember/test-helpers';
import { setupTest } from 'client-v2/tests/helpers';
import {
  PROJECT_SCOPE,
  controlKey,
  stepGridKey,
} from 'client-v2/project/schema';
import type Owner from '@ember/owner';

const CUTOFF = controlKey('#filter', 'frequency');
const STEPS = stepGridKey('steps');
const KICK = 't-kick';

async function setup(owner: Owner) {
  const audio = owner.lookup('service:audio');
  const project = owner.lookup('service:project');
  const snapshots = owner.lookup('service:snapshots');
  const view = owner.lookup('service:view');
  await audio.boot();
  await audio.runner!.samplesReady();
  await settled();
  const stored = (id = KICK, key = CUTOFF) =>
    project.tracks.find((t) => t.id === id)?.values.controls[key]?.value;
  const running = (id = KICK) =>
    audio.engine?.scope(id).scope('script').transport.get('steps')?.steps;
  return { audio, project, snapshots, view, stored, running };
}

/** Stands in for the scheduler: what is asked for "at the next bar" is kept, to be fired by the test. */
function fakeBars(audio: Awaited<ReturnType<typeof setup>>['audio']) {
  const transport = audio.engine!.transport;
  const asked: {
    interval: unknown;
    order: unknown;
    fire: () => void;
    off: boolean;
  }[] = [];
  const every = transport.every.bind(transport);
  transport.every = (interval, callback, options) => {
    const entry = {
      interval,
      order: options?.order,
      off: false,
      fire: () => callback({ time: 0, beat: 0, bar: 0 }),
    };
    asked.push(entry);
    const real = every(interval, callback, options);
    return () => {
      entry.off = true;
      real();
    };
  };
  return asked;
}

module('Unit | Service | snapshots', function (hooks) {
  setupTest(hooks);

  test('take, change, recall: the values come back, in the document and in the running sequence, with no script run again', async function (assert) {
    const { audio, project, snapshots, stored, running } = await setup(
      this.owner,
    );
    const first = [...(running() ?? [])];
    const id = snapshots.take();
    assert.strictEqual(snapshots.currentId, id);
    assert.strictEqual(snapshots.stateOf(id), 'current');
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: STEPS,
      value: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    });
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 333,
    });
    assert.strictEqual(snapshots.stateOf(id), 'changed', 'edited since');

    let runs = 0;
    const runner = audio.runner!;
    const run = runner.run.bind(runner);
    runner.run = (...args) => {
      runs++;
      return run(...args);
    };
    const undoable = project.canUndo;
    assert.true(undoable);
    assert.strictEqual(snapshots.recall(id), 'done', 'stopped: at once');
    await settled();

    assert.strictEqual(
      stored(),
      2000,
      'the script’s own value, which was never stored',
    );
    assert.notStrictEqual(stored(), 333);
    assert.deepEqual(
      [...(running() ?? [])],
      first,
      'the running sequence has the steps again',
    );
    assert.strictEqual(runs, 0, 'no script was run again');
    assert.strictEqual(snapshots.stateOf(id), 'current');
  });

  test('recall is one undo step', async function (assert) {
    const { project, snapshots, stored } = await setup(this.owner);
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 500,
    });
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: STEPS,
      value: [1, 0, 0, 0],
    });
    project.apply({ type: 'setTrackMute', id: KICK, mute: true });
    const id = snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 900,
    });
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: STEPS,
      value: [0, 0, 0, 1],
    });
    project.apply({ type: 'setTrackMute', id: KICK, mute: false });
    const before = project.doc;
    snapshots.recall(id);
    await settled();
    assert.strictEqual(stored(), 500);
    assert.deepEqual(stored(KICK, STEPS), [1, 0, 0, 0]);
    assert.true(project.tracks[0]!.mute);
    project.undo();
    assert.strictEqual(project.doc, before, 'one undo takes all of it back');
    assert.strictEqual(stored(), 900);
  });

  test('update overwrites the values; rename and delete are undoable', async function (assert) {
    const { project, snapshots } = await setup(this.owner);
    const id = snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 1234,
    });
    assert.strictEqual(snapshots.stateOf(id), 'changed');
    snapshots.update(id);
    assert.strictEqual(snapshots.stateOf(id), 'current');
    assert.strictEqual(
      project.doc.snapshots[0]?.values[KICK]?.controls?.[CUTOFF],
      1234,
    );
    snapshots.rename(id, '  Chorus ');
    assert.strictEqual(project.doc.snapshots[0]?.name, 'Chorus');
    snapshots.rename(id, '   ');
    assert.strictEqual(
      project.doc.snapshots[0]?.name,
      'Chorus',
      'a blank name is not taken',
    );
    snapshots.remove(id);
    assert.strictEqual(project.doc.snapshots.length, 0);
    assert.strictEqual(snapshots.currentId, null);
    project.undo();
    assert.strictEqual(
      project.doc.snapshots.length,
      1,
      'delete is an undo step',
    );
  });

  test('a track snapshot is taken from the track and recalls only it', async function (assert) {
    const { project, snapshots, stored } = await setup(this.owner);
    const id = snapshots.take(KICK);
    assert.strictEqual(project.doc.snapshots[0]?.scope, KICK);
    assert.deepEqual(Object.keys(project.doc.snapshots[0]!.values), [KICK]);
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 1,
    });
    project.apply({
      type: 'setControlValue',
      scope: 't-snare',
      key: CUTOFF,
      value: 2,
    });
    snapshots.recall(id);
    await settled();
    assert.notStrictEqual(stored(), 1);
    assert.strictEqual(stored('t-snare'), 2);
  });

  test('while playing, recall waits for the next bar; it can be cancelled, and replaced', async function (assert) {
    const { audio, project, snapshots, stored } = await setup(this.owner);
    const a = snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 700,
    });
    const b = snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 111,
    });
    const asked = fakeBars(audio);
    audio.play();

    assert.strictEqual(snapshots.recall(a), 'armed');
    assert.strictEqual(snapshots.stateOf(a), 'armed');
    assert.strictEqual(stored(), 111, 'nothing yet');
    assert.strictEqual(asked.length, 1);
    assert.strictEqual(asked[0]!.interval, '1 bar', 'on the bar line');
    assert.true(
      (asked[0]!.order as number) < 0,
      'ahead of the bar’s first step',
    );

    // pressing it again cancels
    snapshots.press(a);
    assert.strictEqual(snapshots.armedId, null);
    assert.true(asked[0]!.off, 'the scheduled call is taken back');
    asked[0]!.fire();
    assert.strictEqual(stored(), 111, 'a cancelled recall never happens');

    // another replaces it
    snapshots.press(a);
    snapshots.press(b);
    assert.strictEqual(snapshots.armedId, b);
    assert.true(asked[1]!.off, 'the first was replaced');
    assert.strictEqual(stored(), 111);
    asked[2]!.fire();
    await settled();
    assert.strictEqual(
      stored(),
      700,
      'the bar came: the replacement was recalled',
    );
    assert.strictEqual(snapshots.armedId, null);
    assert.strictEqual(snapshots.currentId, b);
    audio.stop();
  });

  test('the bar of the real transport fires it', async function (assert) {
    const { audio, project, snapshots, stored } = await setup(this.owner);
    const id = snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 55,
    });
    audio.play();
    assert.strictEqual(snapshots.recall(id), 'armed');
    assert.strictEqual(stored(), 55);
    // the offline context runs the scheduler to its end: past several bars at 120 bpm
    await audio.engine!.render();
    await settled();
    assert.notStrictEqual(stored(), 55, 'recalled when the bar came');
    assert.strictEqual(snapshots.armedId, null);
  });

  test('Quantise off, and a stopped transport, recall at once; stopping drops what waits', async function (assert) {
    const { audio, project, snapshots, view, stored } = await setup(this.owner);
    const id = snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 3,
    });
    audio.play();
    view.setSnapQuantise('off');
    assert.strictEqual(snapshots.recall(id), 'done');
    assert.notStrictEqual(stored(), 3);

    view.setSnapQuantise('bar');
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 4,
    });
    assert.strictEqual(snapshots.recall(id), 'armed');
    audio.stop();
    assert.strictEqual(snapshots.armedId, null, 'stopped: nothing waits');
    assert.strictEqual(stored(), 4);
    assert.strictEqual(
      snapshots.recall(id, 'bar'),
      'done',
      'not playing: at once, whatever was asked',
    );
    assert.notStrictEqual(stored(), 4);
  });

  test('a sound the snapshot names is loaded before the swap', async function (assert) {
    const { audio, project, snapshots } = await setup(this.owner);
    const soundKey = controlKey('#sampler', 'buffer');
    project.apply({
      type: 'addSample',
      name: 'late',
      source: { url: '/samples/hat.wav?late' },
    });
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: soundKey,
      value: 'late',
    });
    const id = snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: soundKey,
      value: 'kick',
    });
    assert.false(audio.soundsLoaded(['late']), 'not decoded yet');
    snapshots.recall(id);
    assert.strictEqual(
      project.tracks[0]!.values.controls[soundKey]?.value,
      'kick',
      'the swap waits for the sound',
    );
    await settled();
    assert.true(audio.soundsLoaded(['late']));
    assert.strictEqual(
      project.tracks[0]!.values.controls[soundKey]?.value,
      'late',
    );
  });

  test('the mark follows another project and a deleted snapshot', async function (assert) {
    const { project, snapshots } = await setup(this.owner);
    const id = snapshots.take();
    assert.strictEqual(snapshots.stateOf(id), 'current');
    await project.newProject();
    assert.strictEqual(snapshots.currentId, null);
    assert.strictEqual(snapshots.recall('snap_99'), 'missing');
    assert.strictEqual(snapshots.take(PROJECT_SCOPE), 'snap_1');
  });
});
