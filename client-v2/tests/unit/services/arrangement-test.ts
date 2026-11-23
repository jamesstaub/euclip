import { module, test } from 'qunit';
import { settled } from '@ember/test-helpers';
import { setupTest } from 'client-v2/tests/helpers';
import { controlKey, stepGridKey } from 'client-v2/project/schema';
import type { SectionPosition } from 'client-v2/services/arrangement';
import type Owner from '@ember/owner';

const STEPS = stepGridKey('steps');
const CUTOFF = controlKey('#filter', 'frequency');
const KICK = 't-kick';

/** Two patterns that differ at the first step and the last, so a bar says which snapshot it played. */
const A = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
const B = [0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0];

async function setup(owner: Owner) {
  const audio = owner.lookup('service:audio');
  const project = owner.lookup('service:project');
  const snapshots = owner.lookup('service:snapshots');
  const arrangement = owner.lookup('service:arrangement');
  await audio.boot();
  await audio.runner!.samplesReady();
  await settled();
  // 480 bpm: a bar is half a second, so ten seconds of offline audio is twenty bars
  project.apply({ type: 'setBpm', bpm: 480 });
  const setSteps = (value: number[]) =>
    project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: STEPS,
      value,
    });
  setSteps(A);
  const a = snapshots.take();
  setSteps(B);
  const b = snapshots.take();
  const section = (
    id: string,
    snapshotId: string,
    bars: number,
    index?: number,
  ) =>
    project.apply({
      type: 'addSection',
      section: { id, snapshotId, bars },
      ...(index === undefined ? {} : { index }),
    });
  const song = (loop: boolean) => {
    project.apply({ type: 'setPlayMode', mode: 'song' });
    project.apply({ type: 'setArrangementLoop', loop });
  };
  const stored = () =>
    project.tracks.find((t) => t.id === KICK)?.values.controls[STEPS]?.value;

  /** The first step of every bar, as the sequence read it: the pattern in it at that moment. */
  const firstSteps: { bar: number; time: number; steps: number[] }[] = [];
  const seq = audio.engine!.scope(KICK).scope('script').transport.get('steps')!;
  audio.engine!.transport.on('step', (event) => {
    if (event.sequence === seq && event.index === 0) {
      firstSteps.push({
        bar: event.bar,
        time: event.time,
        steps: [...event.steps],
      });
    }
  });
  const hooks: SectionPosition[] = [];
  arrangement.boundaryHook = (position) => hooks.push(position);
  const stops: number[] = [];
  audio.stopAt = (time) => {
    stops.push(time);
    return () => undefined;
  };
  const which = (steps: number[]) =>
    steps.join() === A.join() ? 'A' : steps.join() === B.join() ? 'B' : '?';
  return {
    audio,
    project,
    snapshots,
    arrangement,
    a,
    b,
    section,
    song,
    setSteps,
    stored,
    firstSteps,
    hooks,
    stops,
    which,
    seq,
  };
}

/** Which snapshot's pattern each bar began with, by bar number. */
function played(t: Awaited<ReturnType<typeof setup>>, bars: number): string {
  return t.firstSteps
    .filter((entry) => entry.bar < bars)
    .map((entry) => t.which(entry.steps))
    .join('');
}

module('Unit | Service | arrangement', function (hooks) {
  setupTest(hooks);

  test('Song: the sections play in order, and each section’s first step is read with the new pattern, on the bar line', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 2);
    t.section('sec_3', t.a, 1);
    t.song(false);
    t.setSteps(B); // (the pattern at the moment Play is pressed is neither the first section's)
    t.audio.play();
    assert.deepEqual(
      t.arrangement.position,
      { id: 'sec_1', index: 0, name: 'Snapshot 1', bars: 1, bar: 0 },
      'at the first section at once',
    );
    assert.deepEqual(
      t.stored(),
      A,
      'its snapshot is in before the transport runs',
    );
    await t.audio.engine!.render();
    await settled();

    assert.strictEqual(
      played(t, 4),
      'ABBA',
      'each bar began with its section’s pattern',
    );
    const times = t.firstSteps.filter((e) => e.bar < 4).map((e) => e.time);
    assert.deepEqual(times, [0, 0.5, 1, 1.5], 'on the bar lines');
    assert.deepEqual(
      t.hooks.map((p) => [p.index, p.name, p.bars, p.bar]),
      [
        [0, 'Snapshot 1', 1, 0],
        [1, 'Snapshot 2', 2, 0],
        [2, 'Snapshot 1', 1, 0],
      ],
      'the hook is called at each boundary, the start included',
    );
    assert.deepEqual(
      t.stops,
      [2],
      'after the last section it stops, on the next bar line',
    );
    assert.strictEqual(t.arrangement.position?.index, 2);
    t.audio.stop();
    assert.strictEqual(t.arrangement.position, null, 'stopped: no position');
  });

  test('Song with Repeat goes back to the first section and never stops', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 2);
    t.song(true);
    t.audio.play();
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(
      played(t, 9),
      'ABBABBABB',
      'round and round, each bar with its own pattern',
    );
    assert.deepEqual(t.stops, [], 'no stop');
    assert.deepEqual(
      t.hooks.slice(0, 4).map((p) => p.index),
      [0, 1, 0, 1],
    );
    t.audio.stop();
  });

  test('Play starts at the selected section', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 2);
    t.section('sec_3', t.a, 1);
    t.song(false);
    t.arrangement.select('sec_2');
    t.audio.play();
    assert.strictEqual(t.arrangement.position?.id, 'sec_2');
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(played(t, 3), 'BBA', 'B, B, then the section after it');
    assert.deepEqual(t.stops, [1.5]);
    t.audio.stop();
  });

  test('a section whose snapshot is missing is skipped, with no error', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', 'snap_gone', 2);
    t.section('sec_2', t.b, 1);
    t.section('sec_3', 'snap_gone', 1);
    t.section('sec_4', t.a, 1);
    t.song(false);
    t.audio.play();
    assert.strictEqual(
      t.arrangement.position?.id,
      'sec_2',
      'starts at the first that has one',
    );
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(played(t, 2), 'BA');
    assert.deepEqual(
      t.hooks.map((p) => p.id),
      ['sec_2', 'sec_4'],
    );
    t.audio.stop();
  });

  test('Song with nothing to play plays the pattern as Loop does', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', 'snap_gone', 2);
    t.song(false);
    assert.false(t.arrangement.wantsSong());
    t.audio.play();
    assert.true(t.audio.playing);
    assert.strictEqual(t.arrangement.position, null);
    t.audio.stop();
  });

  test('Loop mode ignores the arrangement', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.setSteps(B);
    t.audio.play();
    assert.strictEqual(t.arrangement.position, null);
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(played(t, 4), 'BBBB');
    assert.deepEqual(t.hooks, []);
    t.audio.stop();
  });

  test('Stop cancels what waits, and puts the position back', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 2);
    t.section('sec_2', t.b, 2);
    t.song(false);
    t.audio.play();
    t.snapshots.press(t.b); // a pad by hand: waits for the bar
    assert.strictEqual(t.snapshots.armedId, t.b);
    t.audio.stop();
    assert.strictEqual(t.snapshots.armedId, null);
    assert.strictEqual(t.arrangement.position, null);
    assert.false(t.audio.playing);
    // the stopped song has left nothing behind: playing again starts at the beginning
    t.audio.play();
    assert.strictEqual(t.arrangement.position?.id, 'sec_1');
    assert.strictEqual(t.arrangement.position?.bar, 0);
    t.audio.stop();
  });

  test('the player’s recalls are no undo steps and do not mark the project changed', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.song(false);
    await t.project.flush();
    assert.strictEqual(t.project.saveState, 'saved');
    const depth = (t.project as unknown as { past: unknown[] }).past.length;
    const doc = t.project.doc;
    t.audio.play(); // recalls A, then B at the next bar line
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(played(t, 2), 'AB');
    assert.deepEqual(
      t.stored(),
      B,
      'the last section’s values are the live ones',
    );
    assert.notStrictEqual(t.project.doc, doc, 'the values did change');
    assert.strictEqual(
      (t.project as unknown as { past: unknown[] }).past.length,
      depth,
      'no step to undo was added',
    );
    assert.strictEqual(
      t.project.saveState,
      'saved',
      'the project is not marked changed',
    );
    t.audio.stop();
    // a step of the person's own is still one
    t.setSteps(A);
    t.project.undo();
    assert.deepEqual(t.stored(), B);
  });

  test('a pad pressed by hand during Song applies at the next bar and is overridden at the next boundary', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 2);
    t.section('sec_2', t.a, 2);
    t.song(false);
    // the scheduler stands in: its bar lines are fired by the test
    const ticks: ((e: { time: number }) => void)[] = [];
    t.audio.everyBar = (callback) => {
      ticks.push(callback);
      return () => undefined;
    };
    t.audio.play();
    const bar = (time: number) => ticks[0]!({ time });
    bar(0);
    assert.deepEqual(t.stored(), A);
    t.snapshots.press(t.b);
    assert.strictEqual(t.snapshots.armedId, t.b, 'armed for the next bar');
    bar(0.5); // bar 1 of section 1: the pad's own bar line (the real transport fires its callback here)
    assert.strictEqual(t.arrangement.position?.bar, 1);
    t.snapshots.recall(t.b, 'now');
    assert.deepEqual(t.stored(), B, 'the hand’s recall is in');
    t.snapshots.press(t.b);
    bar(1); // the boundary: section 2 begins
    await settled();
    assert.strictEqual(t.arrangement.position?.id, 'sec_2');
    assert.deepEqual(t.stored(), A, 'the section’s snapshot overrides it');
    assert.strictEqual(
      t.snapshots.armedId,
      null,
      'and what was waiting is gone',
    );
    t.audio.stop();
  });

  test('editing while a section plays edits the live values, not the snapshot, until Update', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.song(false);
    t.audio.play();
    t.project.apply({
      type: 'setControlValue',
      scope: KICK,
      key: CUTOFF,
      value: 333,
    });
    const snap = t.project.doc.snapshots.find((s) => s.id === t.a)!;
    assert.notStrictEqual(
      snap.values[KICK]?.controls?.[CUTOFF],
      333,
      'the snapshot is as it was',
    );
    assert.strictEqual(t.snapshots.stateOf(t.a), 'changed');
    t.snapshots.update(t.a);
    assert.strictEqual(
      t.project.doc.snapshots.find((s) => s.id === t.a)!.values[KICK]
        ?.controls?.[CUTOFF],
      333,
    );
    t.audio.stop();
  });

  test('switching to Loop while a song plays ends the song and leaves the pattern playing', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.song(true);
    t.audio.play();
    t.arrangement.setMode('loop');
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(t.arrangement.position, null);
    assert.strictEqual(played(t, 3), 'AAA', 'no more recalls');
    t.audio.stop();
  });

  test('sections: add takes the current snapshot at four bars; duplicate, move and remove', async function (assert) {
    const t = await setup(this.owner);
    t.snapshots.recall(t.b, 'now');
    const first = t.arrangement.add()!;
    assert.deepEqual(t.arrangement.sections, [
      { id: first, snapshotId: t.b, bars: 4 },
    ]);
    assert.strictEqual(t.arrangement.selectedId, first);
    const copy = t.arrangement.duplicate(first)!;
    t.arrangement.setSnapshot(copy, t.a);
    t.arrangement.setBars(copy, 8);
    t.arrangement.move(copy, -1);
    assert.deepEqual(
      t.arrangement.sections.map((s) => [s.id, s.snapshotId, s.bars]),
      [
        [copy, t.a, 8],
        [first, t.b, 4],
      ],
    );
    t.arrangement.remove(first);
    assert.strictEqual(t.arrangement.sections.length, 1);
    t.project.undo();
    assert.strictEqual(t.arrangement.sections.length, 2, 'one undo step each');
  });
});
