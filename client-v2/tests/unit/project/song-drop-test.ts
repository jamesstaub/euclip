import { module, test } from 'qunit';
import { dropTargetAt, type SectionBox } from 'client-v2/project/song-drop';

/** Three sections, 100px each, side by side from x = 10. */
const BOXES: SectionBox[] = [
  { id: 'a', left: 10, right: 110 },
  { id: 'b', left: 110, right: 210 },
  { id: 'c', left: 210, right: 310 },
];

module('Unit | Project | song drop target', function () {
  test('the middle of a block replaces it; its outer quarters are the gaps either side', function (assert) {
    assert.deepEqual(dropTargetAt(60, BOXES, true), {
      kind: 'replace',
      id: 'a',
    });
    assert.deepEqual(dropTargetAt(150, BOXES, true), {
      kind: 'replace',
      id: 'b',
    });
    assert.deepEqual(dropTargetAt(12, BOXES, true), {
      kind: 'insert',
      index: 0,
    });
    assert.deepEqual(dropTargetAt(108, BOXES, true), {
      kind: 'insert',
      index: 1,
    });
    assert.deepEqual(dropTargetAt(112, BOXES, true), {
      kind: 'insert',
      index: 1,
    });
    assert.deepEqual(dropTargetAt(208, BOXES, true), {
      kind: 'insert',
      index: 2,
    });
  });

  test('past the last block, and on an empty timeline, it is the end', function (assert) {
    assert.deepEqual(dropTargetAt(400, BOXES, true), {
      kind: 'insert',
      index: 3,
    });
    assert.deepEqual(dropTargetAt(308, BOXES, true), {
      kind: 'insert',
      index: 3,
    });
    assert.deepEqual(dropTargetAt(50, [], true), { kind: 'insert', index: 0 });
  });

  test('a section being moved never replaces: each block is two gaps, split in the middle', function (assert) {
    assert.deepEqual(dropTargetAt(60, BOXES, false), {
      kind: 'insert',
      index: 1,
    });
    assert.deepEqual(dropTargetAt(40, BOXES, false), {
      kind: 'insert',
      index: 0,
    });
    assert.deepEqual(dropTargetAt(190, BOXES, false), {
      kind: 'insert',
      index: 2,
    });
  });
});
