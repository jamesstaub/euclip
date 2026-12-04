import { module, test } from 'qunit';
import { AutomatedSets, type AutomatedSet } from 'client-v2/project/automation';
import { applyOperation } from 'client-v2/project/operations';
import { sanitiseProject } from 'client-v2/project/sanitise';
import { defaultProject } from 'client-v2/project/default-project';

const set = (value: number, key = 'a'): AutomatedSet => ({
  type: 'setControlValue',
  scope: 't-kick',
  key,
  value,
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

module('Unit | Project | automated sets', function () {
  test('a stream of sets is written once per wait, the latest, and the last when it stops', async function (assert) {
    const written: AutomatedSet[] = [];
    const sets = new AutomatedSets((op) => written.push(op), 100);
    for (let i = 1; i <= 25; i++) {
      sets.hold(set(i));
      await wait(10);
    }
    await wait(150);
    assert.true(written.length >= 3, `${written.length} writes`);
    assert.true(written.length <= 5, `${written.length} writes`);
    assert.strictEqual(written.at(-1)?.value, 25, 'the last value is written');
    assert.true(
      written.every((op) => op.auto),
      'each is marked as the script’s own',
    );
    assert.strictEqual(sets.size, 0);
  });

  test('a quiet control is written at once; flush writes what is held after that, now; drop and clear forget it', function (assert) {
    const written: AutomatedSet[] = [];
    const sets = new AutomatedSets((op) => written.push(op), 10_000);
    sets.hold(set(1, 'a'));
    assert.strictEqual(written.length, 1, 'the first set: at once');
    sets.hold(set(2, 'a'));
    sets.hold(set(3, 'a'));
    sets.hold(set(4, 'b'));
    sets.hold(set(5, 'b'));
    sets.hold(set(6, 'b'));
    sets.drop('t-kick', 'b');
    assert.strictEqual(sets.size, 1);
    sets.flush();
    assert.deepEqual(
      written.map((op) => [op.key, op.value]),
      [
        ['a', 1],
        ['b', 4],
        ['a', 3],
      ],
    );
    sets.hold(set(7, 'a'));
    sets.clear();
    sets.flush();
    assert.strictEqual(written.length, 3, 'cleared: never written');
  });

  test('over() is the document with what is held in it, without changing it', function (assert) {
    const sets = new AutomatedSets(() => undefined, 10_000);
    const doc = defaultProject();
    sets.hold(set(6, 'x')); // (written at once: nothing held)
    assert.strictEqual(sets.over(doc), doc, 'nothing held: the same document');
    sets.hold(set(7, 'x'));
    const over = sets.over(doc);
    assert.strictEqual(
      over.tracks.find((t) => t.id === 't-kick')?.values.controls['x']?.value,
      7,
    );
    assert.strictEqual(
      sets.over(doc),
      over,
      'the same one again, until something changes',
    );
    assert.strictEqual(
      doc.tracks.find((t) => t.id === 't-kick')?.values.controls['x'],
      undefined,
    );
    sets.clear();
  });

  test('the mark is the script’s: a person’s move or a reset clears it, and a file keeps it only with a value', function (assert) {
    const doc = defaultProject();
    const auto = applyOperation(doc, { ...set(0.3, 'x'), auto: true });
    const state = (d: typeof doc) =>
      d.tracks.find((t) => t.id === 't-kick')?.values.controls['x'];
    assert.true(state(auto)?.scripted);
    assert.true(
      sanitiseProject(auto).doc.tracks[0]?.values.controls['x']?.scripted,
    );
    assert.notOk(
      state(applyOperation(auto, set(0.3, 'x')))?.scripted,
      'the same value, moved by hand',
    );
    assert.notOk(
      state(applyOperation(auto, set(0.4, 'x')))?.scripted,
      'another value, by hand',
    );
    assert.strictEqual(
      state(
        applyOperation(auto, {
          type: 'resetControl',
          scope: 't-kick',
          key: 'x',
        }),
      ),
      undefined,
      'reset forgets both',
    );
  });
});
