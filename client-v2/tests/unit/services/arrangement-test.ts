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
    t.arrangement.pick('sec_2');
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

  test('a snapshot recalled by hand during Song leaves the song: it is not overridden at the next boundary', async function (assert) {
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
    assert.strictEqual(t.arrangement.arrangement.mode, 'song', 'still Song');
    bar(0.5);
    assert.strictEqual(t.arrangement.position?.bar, 1);
    t.snapshots.recall(t.b, 'now');
    assert.deepEqual(t.stored(), B, 'the hand’s recall is in');
    assert.strictEqual(t.arrangement.arrangement.mode, 'loop', 'Song is left');
    assert.strictEqual(t.arrangement.position, null, 'the position is gone');
    bar(1); // where section 2 would have begun
    await settled();
    assert.deepEqual(t.stored(), B, 'nothing overrides it');
    t.audio.stop();
  });

  test('a recall by hand leaves Song when it lands, not before: armed, the song plays on; cancelled, it never leaves', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 4);
    t.section('sec_2', t.a, 4);
    t.song(false);
    t.audio.play();
    const seen: unknown[] = [];
    atBeat(t, 1, () => {
      assert.strictEqual(t.snapshots.recall(t.b, 'bar'), 'armed');
    });
    atBeat(t, 3, () => {
      seen.push(
        t.arrangement.arrangement.mode,
        t.arrangement.position?.id,
        t.snapshots.armedId,
      );
    });
    atBeat(t, 5, () => {
      seen.push(
        t.arrangement.arrangement.mode,
        t.arrangement.position,
        t.snapshots.armedId,
        JSON.stringify(t.stored()),
      );
    });
    await t.audio.engine!.render();
    await settled();
    assert.deepEqual(
      seen,
      ['song', 'sec_1', t.b, 'loop', null, null, JSON.stringify(B)],
      'armed, still the song; at the bar line it lands and the song is left',
    );
    assert.strictEqual(
      played(t, 8),
      'ABBBBBBB',
      'B loops on past the song’s boundary',
    );
    t.audio.stop();
  });

  test('cancelling an armed recall before the bar leaves the song running', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 2);
    t.section('sec_2', t.b, 2);
    t.song(false);
    t.audio.play();
    atBeat(t, 1, () => {
      t.snapshots.press(t.b); // armed (the pad is Quantised)
      t.snapshots.press(t.b); // pressed again: cancelled
    });
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(t.arrangement.arrangement.mode, 'song');
    assert.strictEqual(played(t, 4), 'AABB', 'the song played through');
    t.audio.stop();
  });

  test('a hand recall armed for the same bar line as a section boundary wins over the song’s own recall', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.a, 1);
    t.song(false);
    t.audio.play();
    atBeat(t, 1, () => {
      t.snapshots.recall(t.b, 'bar');
    });
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(played(t, 3), 'ABB', 'B from the boundary on');
    assert.strictEqual(t.arrangement.arrangement.mode, 'loop');
    assert.strictEqual(t.arrangement.position, null);
    t.audio.stop();
  });

  test('a track snapshot recalled by hand leaves Song too; the player’s own recalls do not', async function (assert) {
    const t = await setup(this.owner);
    const track = t.snapshots.take(KICK);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.song(true);
    t.audio.play(); // the player recalls A, then B
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(
      t.arrangement.arrangement.mode,
      'song',
      'the song’s recalls keep it',
    );
    t.audio.stop();
    t.snapshots.recall(track, 'now');
    assert.strictEqual(t.arrangement.arrangement.mode, 'loop');
  });

  test('a recall by hand, stopped, leaves Song at once', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.song(true);
    t.snapshots.recall(t.b);
    assert.strictEqual(t.arrangement.arrangement.mode, 'loop');
  });

  test('pick: stopped, it is where Play starts; a section added later is not', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.song(true);
    t.arrangement.add(t.a); // goes in, and is what the tools act on
    assert.strictEqual(t.arrangement.selectedId, t.arrangement.sections[2]!.id);
    assert.strictEqual(
      t.arrangement.startSection?.id,
      'sec_1',
      'Play still starts at the first',
    );
    t.arrangement.insertAt(t.b, 0);
    assert.strictEqual(
      t.arrangement.startSection?.id,
      t.arrangement.sections[0]!.id,
      'the first that plays is the first that is there',
    );
    t.arrangement.pick('sec_2');
    t.arrangement.add(t.b);
    assert.strictEqual(
      t.arrangement.startSection?.id,
      'sec_2',
      'a click is the start, adding after it does not move it',
    );
    t.arrangement.remove('sec_2');
    assert.notStrictEqual(t.arrangement.startSection?.id, 'sec_2');
    assert.strictEqual(
      t.arrangement.startId,
      null,
      'a removed start is forgotten',
    );
  });

  test('pick while the song plays jumps to that section at the next bar line, the old one showing until then', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 4);
    t.section('sec_2', t.b, 4);
    t.section('sec_3', t.a, 4);
    t.song(false);
    t.audio.play();
    const seen: unknown[] = [];
    atBeat(t, 1, () => t.arrangement.pick('sec_2'));
    atBeat(t, 3, () => seen.push(t.arrangement.position?.id));
    atBeat(t, 5, () =>
      seen.push(t.arrangement.position?.id, t.arrangement.position?.bar),
    );
    await t.audio.engine!.render();
    await settled();
    assert.deepEqual(seen, ['sec_1', 'sec_2', 0]);
    assert.strictEqual(played(t, 5), 'ABBBB', 'B from the next bar line on');
    assert.strictEqual(t.arrangement.arrangement.mode, 'song');
    t.audio.stop();
  });

  test('pick while the pattern loops turns Song on and joins at that section at the next bar line', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 2);
    t.section('sec_2', t.b, 2);
    t.arrangement.setRepeat(false);
    t.setSteps(A);
    t.audio.play(); // Loop
    atBeat(t, 1, () => {
      t.arrangement.pick('sec_2');
      assert.strictEqual(t.arrangement.arrangement.mode, 'song');
      assert.strictEqual(t.arrangement.position, null, 'not yet');
    });
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(played(t, 3), 'ABB');
    assert.strictEqual(t.arrangement.position?.id, 'sec_2');
    t.audio.stop();
  });

  test('the play mode is no undo step, undo and redo leave it as it is, and it is saved with the project', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    await t.project.flush();
    const past = () =>
      (t.project as unknown as { past: unknown[] }).past.length;
    const depth = past();
    t.arrangement.setMode('song');
    assert.strictEqual(past(), depth, 'no step added');
    assert.strictEqual(t.project.saveState, 'saving', 'but it is to be saved');
    await t.project.flush();
    const stored = await t.project.storage.readProject(t.project.currentId);
    assert.strictEqual(stored?.doc.arrangement.mode, 'song', 'saved');

    // an undo that goes back past the mode's change does not take it back
    t.project.undo(); // the section added before: back to a project with no section
    assert.strictEqual(t.arrangement.sections.length, 0);
    assert.strictEqual(t.arrangement.arrangement.mode, 'song');
    t.arrangement.setMode('loop');
    t.project.redo();
    assert.strictEqual(t.arrangement.sections.length, 1, 'the section is back');
    assert.strictEqual(
      t.arrangement.arrangement.mode,
      'loop',
      'the mode is as it was left',
    );
    // and it leaves the redo list alone
    t.project.undo();
    t.arrangement.setMode('song');
    assert.true(t.project.canRedo, 'redo is still there');
  });

  test('the song’s own recalls and edits while it plays leave it in Song', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.song(true);
    t.audio.play();
    atBeat(t, 1, () => t.setSteps(A));
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(
      t.arrangement.arrangement.mode,
      'song',
      'an edit does not leave it',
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

  /** Runs `action` once, at the given beat of the transport (after that bar's own callbacks). */
  function atBeat(
    t: Awaited<ReturnType<typeof setup>>,
    beat: number,
    action: () => void,
  ): void {
    let done = false;
    t.audio.engine!.transport.every(
      '1 bar',
      () => {
        if (done) return;
        done = true;
        action();
      },
      { offset: beat },
    );
  }

  test('Play, advance through three sections, Stop, Play again: it advances the second time too', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.section('sec_3', t.a, 1);
    t.song(false);
    // the scheduler stands in (an offline context renders once): its bar lines are fired by the test
    const ticks: ((e: { time: number }) => void)[] = [];
    const offs: boolean[] = [];
    t.audio.everyBar = (callback) => {
      ticks.push(callback);
      offs.push(false);
      const at = ticks.length - 1;
      return () => {
        offs[at] = true;
      };
    };
    for (const run of [0, 1]) {
      t.hooks.length = 0;
      t.audio.play();
      const tick = ticks[run]!;
      tick({ time: 0 });
      tick({ time: 0.5 });
      tick({ time: 1 });
      assert.deepEqual(
        t.hooks.map((p) => p.index),
        [0, 1, 2],
        `run ${run + 1} walks the three sections`,
      );
      t.audio.stop();
      assert.true(offs[run], 'its bar callback is taken off at Stop');
      assert.strictEqual(t.arrangement.position, null);
    }
    assert.strictEqual(ticks.length, 2, 'one registration per Play');
  });

  test('switching to Song while playing starts the song at the next bar line, from the selected section', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 2);
    t.section('sec_3', t.a, 1);
    t.arrangement.setRepeat(false);
    t.arrangement.pick('sec_2');
    t.setSteps(A);
    t.audio.play(); // Loop mode
    assert.strictEqual(t.arrangement.position, null);
    atBeat(t, 1, () => t.arrangement.setMode('song')); // during bar 0
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(
      played(t, 4),
      'ABBA',
      'bar 0 is the present pattern; the song starts at bar 1 with section B, then A',
    );
    assert.deepEqual(
      t.hooks.map((p) => [p.id, p.bar]),
      [
        ['sec_2', 0],
        ['sec_3', 0],
      ],
    );
    assert.strictEqual(t.stops.length, 1, 'and it stops after the last');
    t.audio.stop();
  });

  test('switching to Loop while playing clears the position at once; back to Song starts again at the next bar', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.song(true);
    t.audio.play();
    assert.strictEqual(t.arrangement.position?.id, 'sec_1');
    atBeat(t, 1, () => {
      t.arrangement.setMode('loop');
      assert.strictEqual(t.arrangement.position, null, 'cleared at once');
    }); // bar 0
    atBeat(t, 5, () => t.arrangement.setMode('song')); // bar 1
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(
      played(t, 6),
      'AAABAB'.slice(0, 2) + 'ABAB'.slice(0, 4),
      'bars 0-1 as they were, then the song goes on from its first section at bar 2',
    );
    assert.true(t.audio.playing);
    t.audio.stop();
  });

  test('a script edit and re-run in the middle of a song does not stop the walk', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.section('sec_3', t.a, 1);
    t.song(false);
    t.audio.play();
    const script = t.project.tracks.find((tr) => tr.id === KICK)!.script;
    atBeat(t, 1, () => {
      t.project.apply({
        type: 'setScript',
        scope: KICK,
        script: `${script}\n// edited`,
      });
      void t.audio.runNow(KICK);
    });
    await t.audio.engine!.render();
    await settled();
    await t.audio.runNow(KICK);
    assert.deepEqual(
      t.hooks.map((p) => p.index),
      [0, 1, 2],
      'every section still began',
    );
    t.audio.stop();
  });

  test('Repeat toggled during the last section: on goes round, off stops at the end', async function (assert) {
    const on = await setup(this.owner);
    on.section('sec_1', on.a, 1);
    on.section('sec_2', on.b, 1);
    on.song(false);
    on.audio.play();
    atBeat(on, 1 + 4, () => on.arrangement.setRepeat(true)); // in the last section
    await on.audio.engine!.render();
    await settled();
    assert.deepEqual(on.stops, [], 'no stop');
    assert.strictEqual(played(on, 4), 'ABAB');
    on.audio.stop();
  });

  test('Repeat switched off during the last section: it stops at the end', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 1);
    t.section('sec_2', t.b, 1);
    t.song(true);
    t.audio.play();
    atBeat(t, 1 + 4, () => t.arrangement.setRepeat(false)); // in the last section
    await t.audio.engine!.render();
    await settled();
    assert.strictEqual(t.stops.length, 1, 'stopped once');
    assert.strictEqual(played(t, 2), 'AB');
    assert.deepEqual(t.stops, [1], 'at the bar line after the last section');
    t.audio.stop();
  });

  test('Song stays in step across the audio service’s own stop and play, however many times', async function (assert) {
    const t = await setup(this.owner);
    t.section('sec_1', t.a, 2);
    t.section('sec_2', t.b, 2);
    t.song(true);
    for (let i = 0; i < 3; i++) {
      t.audio.play();
      assert.strictEqual(t.arrangement.position?.id, 'sec_1', `play ${i + 1}`);
      t.audio.stop();
    }
    t.audio.play();
    t.hooks.length = 0;
    await t.audio.engine!.render();
    await settled();
    assert.deepEqual(
      t.hooks.slice(0, 3).map((p) => p.index),
      [0, 1, 0],
    );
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

  test('add(id) is for that snapshot, after the selected section; insertAt, moveTo and setSnapshot are one undo step each', async function (assert) {
    const t = await setup(this.owner);
    const ids = () => t.arrangement.sections.map((s) => s.snapshotId);
    const one = t.arrangement.add(t.a)!;
    t.arrangement.add(t.b);
    assert.deepEqual(ids(), [t.a, t.b]);
    t.arrangement.pick(one);
    t.arrangement.add(t.b);
    assert.deepEqual(ids(), [t.a, t.b, t.b], 'after the selected one');
    assert.strictEqual(
      t.arrangement.add('snap_gone'),
      null,
      'no such snapshot',
    );
    assert.strictEqual(t.arrangement.insertAt('snap_gone', 0), null);

    const inserted = t.arrangement.insertAt(t.b, 0)!;
    assert.deepEqual(ids(), [t.b, t.a, t.b, t.b]);
    assert.strictEqual(t.arrangement.selectedId, inserted);
    t.project.undo();
    assert.strictEqual(t.arrangement.sections.length, 3);

    const [first, , last] = t.arrangement.sections.map((s) => s.id) as [
      string,
      string,
      string,
    ];
    t.arrangement.moveTo(first, 3); // before nothing: the end
    assert.strictEqual(t.arrangement.sections.at(-1)!.id, first);
    t.project.undo();
    t.arrangement.moveTo(last, 0);
    assert.strictEqual(t.arrangement.sections[0]!.id, last);
    t.project.undo();
    t.arrangement.moveTo(first, 1); // where it already stands
    assert.strictEqual(t.arrangement.sections[0]!.id, first, 'no change');

    t.arrangement.setSnapshot(first, t.b);
    assert.strictEqual(t.arrangement.sections[0]!.snapshotId, t.b);
    t.project.undo();
    assert.strictEqual(t.arrangement.sections[0]!.snapshotId, t.a);
    t.arrangement.setSnapshot(first, 'snap_gone');
    assert.strictEqual(
      t.arrangement.sections[0]!.snapshotId,
      t.a,
      'only a snapshot there is',
    );
  });
});

module('Unit | Service | arrangement (real-time engine)', function (hooks) {
  setupTest(hooks);

  test('on a running audio context: Play, Stop, Play walks the sections each time; Loop to Song while playing joins', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    audio.contextFactory = () =>
      new AudioContext({ latencyHint: 'interactive' });
    const project = this.owner.lookup('service:project');
    const snapshots = this.owner.lookup('service:snapshots');
    const arrangement = this.owner.lookup('service:arrangement');
    await audio.boot();
    await audio.runner!.samplesReady();
    await settled();
    project.apply({ type: 'setBpm', bpm: 480 }); // a bar is half a second
    const a = snapshots.take();
    const b = snapshots.take();
    for (const [id, snap] of [
      ['s1', a],
      ['s2', b],
      ['s3', a],
    ] as const) {
      project.apply({
        type: 'addSection',
        section: { id, snapshotId: snap, bars: 1 },
      });
    }
    project.apply({ type: 'setArrangementLoop', loop: false });
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const seen: string[] = [];
    arrangement.boundaryHook = (p) => seen.push(p.id);
    await Promise.race([
      audio.engine!.resume().catch(() => undefined),
      new Promise((r) => setTimeout(r, 500)),
    ]);
    /* eslint-disable qunit/no-conditional-assertions, qunit/no-early-return */
    if (audio.engine!.context.state !== 'running') {
      assert.true(
        true,
        'this browser will not run an audio context here: nothing to check',
      );
      return;
    }
    /* eslint-enable qunit/no-conditional-assertions, qunit/no-early-return */
    project.apply({ type: 'setPlayMode', mode: 'song' });
    for (let run = 0; run < 2; run++) {
      seen.length = 0;
      audio.play();
      await wait(2300);
      assert.deepEqual(
        JSON.stringify(seen),
        '["s1","s2","s3"]',
        `run ${run + 1}`,
      );
      assert.false(audio.playing, 'stopped itself after the last');
      audio.stop();
    }
    project.apply({ type: 'setPlayMode', mode: 'loop' });
    seen.length = 0;
    audio.play();
    await wait(700);
    project.apply({ type: 'setPlayMode', mode: 'song' });
    await wait(2800);
    assert.deepEqual(seen, ['s1', 's2', 's3'], 'joined while playing');
    audio.stop();
  });
});
