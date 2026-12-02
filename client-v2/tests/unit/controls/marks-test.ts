import { module, test } from 'qunit';
import { LENGTH, LENGTH_MARKS } from 'client-v2/controls/grid-ops';
import {
  markPositions,
  nextMark,
  SNAP_RANGE,
  snapPosition,
} from 'client-v2/controls/marks';
import { mapping, noteName, hzToNote } from 'client-v2/controls/modes';

const names = (range: { min: number; max: number }): string[] =>
  (mapping('note', { ...range, unit: 'hz' }).marks ?? []).map(
    (mark) =>
      `${noteName(Math.round(hzToNote(mark.value)))}${mark.major ? '*' : ''}`,
  );

module('Unit | Controls | marks', function () {
  test('the Length dial marks the powers of two, and snaps to them', function (assert) {
    assert.deepEqual(LENGTH_MARKS, [1, 2, 4, 8, 16, 32, 64]);
    assert.true(LENGTH.snap);
    const sixteen = LENGTH.toPosition(16);
    assert.strictEqual(snapPosition(LENGTH, sixteen + SNAP_RANGE / 2), sixteen);
    const far = sixteen + SNAP_RANGE * 2;
    assert.strictEqual(snapPosition(LENGTH, far), far, 'out of reach: as is');
    assert.strictEqual(nextMark(LENGTH, sixteen, 1), LENGTH.toPosition(32));
    assert.strictEqual(nextMark(LENGTH, LENGTH.toPosition(20), -1), sixteen);
    assert.strictEqual(nextMark(LENGTH, 1, 1), null);
  });

  test('a mapping that does not snap is left where it is', function (assert) {
    const plain = mapping('note', { min: 100, max: 1000, unit: 'hz' });
    assert.notOk(plain.snap);
    assert.strictEqual(snapPosition(plain, 0.501), 0.501);
  });

  test('a note dial over a narrow range marks the white keys (C longer); over a wide one, its Cs', function (assert) {
    // C3 (130.8 Hz) to C4 (261.6 Hz)
    assert.deepEqual(names({ min: 130, max: 262 }), [
      'C3*',
      'D3',
      'E3',
      'F3',
      'G3',
      'A3',
      'B3',
      'C4*',
    ]);
    const wide = names({ min: 20, max: 20000 });
    assert.true(wide.every((name) => name.startsWith('C')));
    assert.strictEqual(wide.length, 10);
  });

  test('positions are in order and each once', function (assert) {
    const m = mapping('linear', { min: 0, max: 10 });
    assert.deepEqual(markPositions(m, [5, 1, 5, 10]), [0.1, 0.5, 1]);
  });
});
