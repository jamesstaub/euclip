import { module, test } from 'qunit';
import { settled } from '@ember/test-helpers';
import { setupTest } from 'client-v2/tests/helpers';
import { controlKey, stepGridKey } from 'client-v2/project/schema';
import { AUTOMATED_WRITE_MS } from 'client-v2/project/automation';
import type Owner from '@ember/owner';

const KICK = 't-kick';
const LEVEL = controlKey('#g', 'gain');
const GRID = stepGridKey('steps');

type Handle = { set(value: number | number[]): void; value: unknown };
type Handles = { level: Handle; free: Handle; grid: Handle };
const handles = (): Handles =>
  (globalThis as unknown as { __auto: Handles }).__auto;

const SCRIPT = `__().sine(220).gain({ id: 'g', gain: 0.1 }).to('channel');
__.transport.sequence('steps', { steps: [1, 0, 0, 0] }, () => {});
globalThis.__auto = {
  level: slider('#g', 'gain', { min: 0, max: 1 }),
  free: slider('free', { min: 0, max: 1, default: 0 }),
  grid: stepGrid('steps'),
};`;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function setup(owner: Owner) {
  const audio = owner.lookup('service:audio');
  const project = owner.lookup('service:project');
  const snapshots = owner.lookup('service:snapshots');
  await audio.boot();
  await audio.runner!.samplesReady();
  project.apply({ type: 'setScript', scope: KICK, script: SCRIPT });
  await audio.runner!.run(KICK, false, true);
  await settled();
  const writes: string[] = [];
  project.subscribe((change) => {
    if (change.kind === 'operation' && change.op.type === 'setControlValue') {
      writes.push(change.op.key);
    }
  });
  const stored = (key: string) =>
    project.doc.tracks.find((t) => t.id === KICK)?.values.controls[key];
  const param = () =>
    [...audio.engine!.scope(KICK).select('#g')][0]!.param('gain');
  const view = (key: string) =>
    audio.runner!.allControls(KICK).find((c) => c.key === key)!;
  return { audio, project, snapshots, writes, stored, param, view };
}

module('Unit | Service | automated sets', function (hooks) {
  setupTest(hooks);

  test('a script’s own sets (a timer, here) reach the sound and the screen at once and the document rarely; the last value is stored; no undo step', async function (assert) {
    const { project, writes, stored, param, view } = await setup(this.owner);
    const undoable = project.canUndo;
    let n = 0;
    const seen: boolean[] = [];
    const timer = setInterval(() => {
      n++;
      const value = n / 100;
      handles().level.set(value);
      handles().free.set(value);
      // (the sound and the screen are where the script put them, before anything is written)
      seen.push(
        param().value === value &&
          view(LEVEL).value === value &&
          handles().level.value === value,
      );
    }, 30);
    await wait(2000);
    clearInterval(timer);
    assert.true(n >= 50, `${n} sets`);
    assert.true(
      seen.every(Boolean),
      'every set was on the sound, the screen and the handle at once',
    );
    const during = writes.length;
    // (two controls, one write each at the start and then each 500 ms: about 10 for 130 sets)
    assert.true(during >= 6, `${during} writes for ${n} sets of two controls`);
    assert.true(
      during <= 2 * (Math.ceil(2000 / AUTOMATED_WRITE_MS) + 1),
      `${during} writes for ${n} sets of two controls`,
    );
    await wait(AUTOMATED_WRITE_MS + 100);
    assert.strictEqual(
      stored(LEVEL)?.value,
      n / 100,
      'the last value is stored',
    );
    assert.strictEqual(stored('free')?.value, n / 100);
    assert.strictEqual(project.canUndo, undoable, 'no undo step was made');
  });

  test('a step grid’s set is held the same way, and a manual move writes at once and drops what was held', async function (assert) {
    const { project, writes, stored } = await setup(this.owner);
    handles().grid.set([0, 1, 1, 0]);
    handles().free.set(0.2);
    assert.strictEqual(
      writes.length,
      2,
      'the first set of each is written at once',
    );
    handles().grid.set([1, 1, 1, 0]);
    handles().free.set(0.4);
    assert.strictEqual(writes.length, 2, 'the next ones are held');
    assert.strictEqual(stored('free')?.value, 0.2);
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: 'free',
      value: 0.9,
    });
    assert.strictEqual(stored('free')?.value, 0.9, 'a person’s move: at once');
    assert.notOk(stored('free')?.scripted);
    project.flushAutomated();
    assert.strictEqual(
      stored('free')?.value,
      0.9,
      'what was held for it is not written over theirs',
    );
    assert.deepEqual(
      stored(GRID)?.value,
      [1, 1, 1, 0],
      'the grid is written by the flush',
    );
    assert.true(stored(GRID)?.scripted);
  });

  test('a save, an export and closing the project write what is held', async function (assert) {
    const { project, stored } = await setup(this.owner);
    handles().free.set(0.1);
    handles().free.set(0.3);
    assert.strictEqual(stored('free')?.value, 0.1, 'held');
    await project.flush();
    assert.strictEqual(stored('free')?.value, 0.3, 'a save');
    assert.strictEqual(
      (await project.storage.readProject(project.currentId))?.doc.tracks.find(
        (t) => t.id === KICK,
      )?.values.controls['free']?.value,
      0.3,
      'and it is in what was written',
    );

    handles().free.set(0.6);
    assert.strictEqual(stored('free')?.value, 0.3, 'held');
    await project.exportFile();
    assert.strictEqual(stored('free')?.value, 0.6, 'an export');

    handles().free.set(0.8);
    assert.strictEqual(stored('free')?.value, 0.6, 'held');
    const before = project.currentId;
    await project.newProject();
    assert.strictEqual(
      (await project.storage.readProject(before))?.doc.tracks.find(
        (t) => t.id === KICK,
      )?.values.controls['free']?.value,
      0.8,
      'closing it',
    );
  });

  test('the changed mark ignores a control a script keeps moving; a manual move of it counts', async function (assert) {
    const { project, snapshots, stored, writes } = await setup(this.owner);
    handles().free.set(0.2);
    const id = snapshots.take();
    assert.strictEqual(
      stored('free')?.value,
      0.2,
      'a take writes what is held first',
    );
    assert.strictEqual(snapshots.stateOf(id), 'current');
    const marked = writes.length;

    handles().free.set(0.4);
    handles().free.set(0.5);
    handles().level.set(0.6);
    handles().level.set(0.7);
    project.flushAutomated();
    assert.true(writes.length > marked, 'written');
    assert.strictEqual(
      snapshots.stateOf(id),
      'current',
      'the script moved it: not a change',
    );
    assert.false(snapshots.isChanged(id));

    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: 'free',
      value: 0.1,
    });
    assert.strictEqual(snapshots.stateOf(id), 'changed', 'a person moved it');
    assert.notOk(stored('free')?.scripted);

    // the recalled value applies; the script may move the control again after that
    snapshots.recall(id, 'now');
    await settled();
    assert.strictEqual(stored('free')?.value, 0.2, 'recalled');
    assert.strictEqual(snapshots.stateOf(id), 'current');
    handles().free.set(0.8);
    handles().free.set(0.9);
    project.flushAutomated();
    assert.strictEqual(stored('free')?.value, 0.9);
    assert.strictEqual(
      snapshots.stateOf(id),
      'current',
      'and that is not a change',
    );

    // an update takes the present values as they are
    snapshots.update(id);
    assert.strictEqual(
      project.doc.snapshots.find((s) => s.id === id)?.values[KICK]?.controls?.[
        'free'
      ],
      0.9,
    );
  });

  test('a snapshot taken or updated writes what is held first', async function (assert) {
    const { project, snapshots } = await setup(this.owner);
    handles().free.set(0.3);
    handles().free.set(0.35);
    const id = snapshots.take();
    assert.strictEqual(
      project.doc.snapshots.find((s) => s.id === id)?.values[KICK]?.controls?.[
        'free'
      ],
      0.35,
    );
    handles().free.set(0.5);
    handles().free.set(0.55);
    snapshots.update(id);
    assert.strictEqual(
      project.doc.snapshots.find((s) => s.id === id)?.values[KICK]?.controls?.[
        'free'
      ],
      0.55,
    );
  });
});
