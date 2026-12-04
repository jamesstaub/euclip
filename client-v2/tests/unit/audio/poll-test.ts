import { module, test } from 'qunit';
import {
  PROJECT_SCOPE,
  emptyValues,
  type ProjectDocument,
} from 'client-v2/project/schema';
import { POLL_MIN_INTERVAL_MS } from 'client-v2/audio/engine-nodes';
import {
  arrayDefaultProject,
  startProject,
} from 'client-v2/tests/helpers/runner';

const ONE = 't-1';

function oneTrack(script: string, project = ''): ProjectDocument {
  return {
    ...arrayDefaultProject(),
    script: project,
    tracks: [
      { id: ONE, name: 'one', script, level: 1, pan: 0, values: emptyValues() },
    ],
  };
}

type Counter = { calls: number; values: number[] };
const counter = (): Counter =>
  (globalThis as unknown as { __poll: Counter }).__poll;
const reset = (): void => {
  (globalThis as unknown as { __poll: Counter }).__poll = {
    calls: 0,
    values: [],
  };
};

const WATCH = `__().lfo({ frequency: 1 }).poll({ id: 'watch', interval: 50 });
__('#watch').first().on('value', (v) => { globalThis.__poll.calls++; globalThis.__poll.values.push(v); });`;

module('Unit | Audio | poll in scripts', function (hooks) {
  hooks.beforeEach(reset);

  test('a track script listens to a poll: it hears readings, and a re-run leaves one listener', async function (assert) {
    const h = await startProject(oneTrack(WATCH), 1);
    await h.setScript(ONE, `${WATCH}\n// edited`);
    await h.setScript(ONE, `${WATCH}\n// edited again`);
    await h.render();
    assert.strictEqual(h.runner.error(ONE), null);
    const calls = counter().calls;
    // 1 s at 50 ms: about 20 readings, not 40 or 60 (a listener for each run)
    assert.true(calls >= 15, `${calls} readings`);
    assert.true(calls <= 25, `${calls} readings`);
  });

  test('the project script can poll too', async function (assert) {
    const h = await startProject(oneTrack('', WATCH), 1);
    await h.render();
    assert.true(counter().calls >= 15, `${counter().calls} readings`);
    assert.strictEqual(h.runner.error(PROJECT_SCOPE), null);
  });

  test('removing the track stops its readings', async function (assert) {
    const h = await startProject(oneTrack(WATCH), 1);
    h.apply({ type: 'removeTrack', id: ONE });
    await h.render();
    assert.strictEqual(counter().calls, 0, 'nothing listens any more');
  });

  test('a script’s interval is held at the floor: a number, and a note length at a fast tempo', async function (assert) {
    const script = `__().lfo({ frequency: 1 }).poll({ id: 'a', interval: 5 });
__('#a').first().on('value', () => { globalThis.__poll.calls++; });`;
    const h = await startProject(oneTrack(script), 1);
    await h.render();
    // 1 s at no less than 30 ms: 34 readings at the most (at 5 ms it would be 200)
    assert.true(counter().calls <= 35, `${counter().calls} readings`);
    assert.true(counter().calls >= 25, `${counter().calls} readings`);
  });

  test('a note length that comes to less than the floor at the tempo is held at it', async function (assert) {
    const script = `__().lfo({ frequency: 1 }).poll({ id: 'b', interval: '1/64' });
__().lfo({ frequency: 1 }).poll({ id: 'c', interval: 100 });`;
    const h = await startProject(oneTrack(script), 1);
    h.engine.transport.bpm = 480;
    await h.setScript(ONE, `${script}\n// again`);
    const interval = (id: string): number =>
      Number(
        [...h.engine.scope(ONE).select(`#${id}`)][0]!.param('interval').value,
      );
    assert.strictEqual(interval('b'), POLL_MIN_INTERVAL_MS, '4 ms at 480 bpm');
    assert.strictEqual(interval('c'), 100, 'a slower one is left alone');
  });

  test('a poll listener’s set is the script on its own; one made inside a person’s onChange is theirs', async function (assert) {
    const script = `__().lfo({ frequency: 1 }).poll({ id: 'watch', interval: 50 });
const follow = slider('follow', { min: -1, max: 1, default: 0 });
const mirror = slider('mirror', { min: -1, max: 1, default: 0 });
const mine = slider('mine', { min: -1, max: 1, default: 0 });
__('#watch').first().on('value', (v) => follow.set(v));
mine.onChange((v) => mirror.set(v));`;
    const h = await startProject(oneTrack(script), 1);
    await h.render();
    const own = (key: string) =>
      h.automated.filter(
        (op) => op.type === 'setControlValue' && op.key === key,
      );
    assert.true(own('follow').length >= 15, 'the poll listener’s sets');
    assert.strictEqual(
      h.derived.filter((op) => op.type === 'setControlValue').length,
      own('follow').length,
      'all of them are the script’s own',
    );
    h.apply({ type: 'setControlValue', scope: ONE, key: 'mine', value: 0.5 });
    const last = h.derived.at(-1);
    assert.deepEqual(
      last && last.type === 'setControlValue' ? [last.key, last.value] : null,
      ['mirror', 0.5],
      'the set an onChange listener made was dispatched',
    );
    assert.strictEqual(
      own('mirror').length,
      0,
      'but it is a person’s gesture’s',
    );
  });
});
