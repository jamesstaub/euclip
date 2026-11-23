import { module, test } from 'qunit';
import {
  PICTURE_CELLS,
  pictureOf,
  snapshotLetter,
} from 'client-v2/project/snapshot-picture';
import { PROJECT_SCOPE } from 'client-v2/project/schema';

module('Unit | Project | snapshot picture', function () {
  test('letters run A to Z, then AA, AB …, from the number in the id', function (assert) {
    assert.strictEqual(snapshotLetter('snap_1'), 'A');
    assert.strictEqual(snapshotLetter('snap_2'), 'B');
    assert.strictEqual(snapshotLetter('snap_26'), 'Z');
    assert.strictEqual(snapshotLetter('snap_27'), 'AA');
    assert.strictEqual(snapshotLetter('snap_28'), 'AB');
    assert.strictEqual(snapshotLetter('snap_52'), 'AZ');
    assert.strictEqual(snapshotLetter('snap_53'), 'BA');
    assert.strictEqual(snapshotLetter('snap_702'), 'ZZ');
    assert.strictEqual(snapshotLetter('snap_703'), 'AAA');
    assert.strictEqual(snapshotLetter('other'), '?');
    assert.strictEqual(snapshotLetter('snap_0'), '?');
  });

  test('one row per track, lit where the first grid is on; the project script is not a row', function (assert) {
    const rows = pictureOf({
      values: {
        [PROJECT_SCOPE]: { patterns: { 'x/steps': [1, 1] } },
        kick: { patterns: { 'a/steps': [1, 0, 1, 0, 1, 0, 1, 0] } },
        snare: { patterns: { 'a/steps': [0, 1], 'b/steps': [1, 1] } },
      },
    });
    assert.deepEqual(
      rows.map((row) => row.scope),
      ['kick', 'snare'],
    );
    const kick = rows[0]!.cells!;
    assert.strictEqual(kick.length, PICTURE_CELLS);
    assert.deepEqual(kick.slice(0, 4), ['on', 'off', 'on', 'off']);
    assert.strictEqual(rows[1]!.cells!.filter((c) => c === 'on').length, 1);
  });

  test('cells past the grid’s length are out; a short pattern is off; an ended pattern is off', function (assert) {
    const [row] = pictureOf({
      values: {
        t: {
          patterns: { 'a/steps': [1, 1, 1, 1, 1, 1] },
          grid: { 'a/steps': { length: 4 } },
        },
      },
    });
    assert.deepEqual(row!.cells!.slice(0, 6), [
      'on',
      'on',
      'on',
      'on',
      'out',
      'out',
    ]);
    const [short] = pictureOf({
      values: {
        t: {
          patterns: { 'a/steps': [1] },
          grid: { 'a/steps': { length: 4 } },
        },
      },
    });
    assert.deepEqual(short!.cells!.slice(0, 5), [
      'on',
      'off',
      'off',
      'off',
      'out',
    ]);
    const [long] = pictureOf({
      values: { t: { patterns: { 'a/steps': new Array(32).fill(1) } } },
    });
    assert.strictEqual(long!.cells!.length, PICTURE_CELLS);
    assert.true(long!.cells!.every((cell) => cell === 'on'));
  });

  test('a muted track is marked; a track with no grid is a plain line', function (assert) {
    const rows = pictureOf({
      values: {
        a: { patterns: { 's/steps': [1] }, mute: true },
        b: { controls: { 'x/gain': 1 } },
        c: { mute: true },
      },
    });
    assert.true(rows[0]!.muted);
    assert.false(rows[1]!.muted);
    assert.strictEqual(rows[1]!.cells, null);
    assert.true(rows[2]!.muted);
    assert.strictEqual(rows[2]!.cells, null);
  });

  test('a snapshot of one track is one row; an empty one has none', function (assert) {
    assert.strictEqual(
      pictureOf({ values: { t: { patterns: { 's/steps': [1] } } } }).length,
      1,
    );
    assert.deepEqual(pictureOf({ values: {} }), []);
  });
});
