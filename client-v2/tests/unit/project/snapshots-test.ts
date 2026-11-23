import { module, test } from 'qunit';
import { defaultProject, newTrack } from 'client-v2/project/default-project';
import { applyOperation, type Operation } from 'client-v2/project/operations';
import {
  PROJECT_SCOPE,
  controlKey,
  stepGridKey,
  type ProjectDocument,
  type Snapshot,
} from 'client-v2/project/schema';
import {
  captureValues,
  differsFromPresent,
  newSnapshotId,
  recallOperations,
  soundsOf,
} from 'client-v2/project/snapshots';

const CUTOFF = controlKey('#filter', 'frequency');
const STEPS = stepGridKey('steps');
const SOUND = controlKey('#sampler', 'buffer');
const KICK = 't-kick';

function run(doc: ProjectDocument, ops: Operation[]): ProjectDocument {
  return ops.reduce(applyOperation, doc);
}

/** A document where the kick track has one of every kind of value set. */
function furnished(): ProjectDocument {
  return run(defaultProject(), [
    { type: 'setControlValue', scope: KICK, key: CUTOFF, value: 820 },
    { type: 'setControlValue', scope: KICK, key: STEPS, value: [1, 0, 1, 0] },
    { type: 'setControlValue', scope: KICK, key: SOUND, value: 'snare' },
    {
      type: 'setControlOptions',
      scope: KICK,
      key: CUTOFF,
      options: { stepValues: [100, null, 300, null] },
    },
    {
      type: 'setControlOptions',
      scope: KICK,
      key: STEPS,
      options: { length: 8, step: '1/8', swing: 0.3 },
    },
    { type: 'setTrackLevel', id: KICK, level: 0.6 },
    { type: 'setTrackPan', id: KICK, pan: -0.5 },
    { type: 'setTrackMute', id: KICK, mute: true },
    { type: 'setTrackSolo', id: KICK, solo: true },
    {
      type: 'setControlValue',
      scope: PROJECT_SCOPE,
      key: controlKey('bus drums', 'gain'),
      value: 0.4,
    },
  ]);
}

function take(doc: ProjectDocument, scope: string, id = 'snap_1'): Snapshot {
  return {
    id,
    name: 'A',
    scope,
    values: captureValues(doc, scope),
    createdAt: '2026-11-23T10:00:00Z',
  };
}

function recall(doc: ProjectDocument, snapshot: Snapshot): ProjectDocument {
  return applyOperation(doc, {
    type: 'recallSnapshot',
    id: snapshot.id,
    ops: recallOperations(doc, snapshot),
  });
}

module('Unit | Project | snapshots', function () {
  test('taking keeps every kind of value, sorted, and no script', function (assert) {
    const doc = furnished();
    const values = take(doc, PROJECT_SCOPE).values;
    const kick = values[KICK]!;
    assert.strictEqual(kick.controls?.[CUTOFF], 820, 'a control value');
    assert.deepEqual(kick.patterns?.[STEPS], [1, 0, 1, 0], 'a step pattern');
    assert.deepEqual(kick.lanes?.[CUTOFF], [100, null, 300, null], 'a lane');
    assert.deepEqual(
      kick.grid?.[STEPS],
      { length: 8, step: '1/8', swing: 0.3 },
      'grid options',
    );
    assert.strictEqual(kick.sound?.[SOUND], 'snare', 'the sound choice');
    assert.deepEqual(
      [kick.level, kick.pan, kick.mute, kick.solo],
      [0.6, -0.5, true, true],
      'the channel strip',
    );
    assert.strictEqual(
      values[PROJECT_SCOPE]?.controls?.[controlKey('bus drums', 'gain')],
      0.4,
      'the project script’s controls are under the project scope',
    );
    const text = JSON.stringify(values);
    assert.false(text.includes('__('), 'no script is in it');
    assert.false('bpm' in values, 'and no tempo');
  });

  test('round trip: recalling puts every kind of value back', function (assert) {
    const doc = furnished();
    const snapshot = take(doc, PROJECT_SCOPE);
    const moved = run(doc, [
      { type: 'setControlValue', scope: KICK, key: CUTOFF, value: 100 },
      { type: 'setControlValue', scope: KICK, key: STEPS, value: [0, 0, 0, 1] },
      { type: 'setControlValue', scope: KICK, key: SOUND, value: 'hat' },
      {
        type: 'setControlOptions',
        scope: KICK,
        key: CUTOFF,
        options: { stepValues: [null, null, null, null] },
      },
      {
        type: 'setControlOptions',
        scope: KICK,
        key: STEPS,
        options: { length: 16, step: '1/16', swing: 0.6 },
      },
      { type: 'setTrackLevel', id: KICK, level: 1 },
      { type: 'setTrackPan', id: KICK, pan: 0.5 },
      { type: 'setTrackMute', id: KICK, mute: false },
      { type: 'setTrackSolo', id: KICK, solo: false },
      {
        type: 'setControlValue',
        scope: PROJECT_SCOPE,
        key: controlKey('bus drums', 'gain'),
        value: 1,
      },
    ]);
    assert.true(differsFromPresent(moved, snapshot));
    const back = recall(moved, snapshot);
    assert.deepEqual(captureValues(back, PROJECT_SCOPE), snapshot.values);
    assert.strictEqual(
      back.tracks[0]!.values.controls[STEPS]?.options?.swing,
      0.3,
      'the grid’s swing is back',
    );
    assert.false(differsFromPresent(back, snapshot), 'nothing differs now');
    assert.strictEqual(back.script, moved.script, 'scripts are not touched');
    assert.strictEqual(back.bpm, moved.bpm, 'tempo is not touched');
  });

  test('a key the snapshot lacks keeps its present value', function (assert) {
    const doc = furnished();
    const snapshot = take(doc, PROJECT_SCOPE);
    // a control added since: it has a value now, and the snapshot has none for it
    const added = controlKey('#filter', 'q');
    const later = run(doc, [
      { type: 'setControlValue', scope: KICK, key: added, value: 7 },
      { type: 'setControlValue', scope: KICK, key: CUTOFF, value: 5 },
    ]);
    const back = recall(later, snapshot);
    assert.strictEqual(back.tracks[0]!.values.controls[added]?.value, 7);
    assert.strictEqual(back.tracks[0]!.values.controls[CUTOFF]?.value, 820);
    assert.false(
      differsFromPresent(back, snapshot),
      'a control the snapshot lacks is not a difference',
    );
  });

  test('a key whose control no longer exists is ignored, and kept in the snapshot', function (assert) {
    const doc = furnished();
    const snapshot = take(doc, PROJECT_SCOPE);
    const moved = run(doc, [
      { type: 'setControlValue', scope: KICK, key: CUTOFF, value: 5 },
      { type: 'setControlValue', scope: KICK, key: STEPS, value: [1, 1] },
    ]);
    // the script no longer declares the filter's frequency
    const declared = (_scope: string, key: string): boolean => key !== CUTOFF;
    const back = applyOperation(moved, {
      type: 'recallSnapshot',
      id: snapshot.id,
      ops: recallOperations(moved, snapshot, declared),
    });
    assert.strictEqual(
      back.tracks[0]!.values.controls[CUTOFF]?.value,
      5,
      'not applied',
    );
    assert.deepEqual(
      back.tracks[0]!.values.controls[STEPS]?.value,
      [1, 0, 1, 0],
      'the others are',
    );
    assert.strictEqual(
      snapshot.values[KICK]?.controls?.[CUTOFF],
      820,
      'it is still in the snapshot, to return with the script',
    );
    assert.false(differsFromPresent(back, snapshot, declared));
  });

  test('a track added since is untouched; a track removed since is passed over', function (assert) {
    const doc = furnished();
    const snapshot = take(doc, PROJECT_SCOPE);
    const extra = newTrack('extra');
    const grown = run(doc, [{ type: 'addTrack', track: extra }]);
    const back = recall(grown, snapshot);
    assert.deepEqual(back.tracks.at(-1), extra, 'the new track is as it was');

    const shrunk = run(doc, [{ type: 'removeTrack', id: KICK }]);
    const after = recall(shrunk, snapshot);
    assert.deepEqual(
      after.tracks,
      shrunk.tracks,
      'nothing for a missing track',
    );
    assert.strictEqual(
      snapshot.values[KICK]?.level,
      0.6,
      'and its values stay in the snapshot',
    );
  });

  test('a track-scope snapshot touches only its track, and a project one covers all', function (assert) {
    const doc = furnished();
    const snapshot = take(doc, KICK);
    assert.deepEqual(Object.keys(snapshot.values), [KICK]);
    const moved = run(doc, [
      { type: 'setControlValue', scope: KICK, key: CUTOFF, value: 1 },
      { type: 'setControlValue', scope: 't-snare', key: CUTOFF, value: 2 },
      {
        type: 'setControlValue',
        scope: PROJECT_SCOPE,
        key: controlKey('bus drums', 'gain'),
        value: 1,
      },
      { type: 'setTrackMute', id: 't-snare', mute: true },
    ]);
    const back = recall(moved, snapshot);
    assert.strictEqual(back.tracks[0]!.values.controls[CUTOFF]?.value, 820);
    assert.strictEqual(back.tracks[1]!.values.controls[CUTOFF]?.value, 2);
    assert.true(back.tracks[1]!.mute, 'another track’s strip is untouched');
    assert.strictEqual(
      back.values.controls[controlKey('bus drums', 'gain')]?.value,
      1,
      'and so is the project script’s',
    );
    // a track snapshot pointed at another track's values still only touches its own
    const forged: Snapshot = {
      ...snapshot,
      values: { ...snapshot.values, 't-snare': { level: 0.1 } },
    };
    assert.strictEqual(
      recall(moved, forged).tracks[1]!.level,
      moved.tracks[1]!.level,
    );
  });

  test('the sounds a snapshot names are those of the pool, for tracks that exist', function (assert) {
    const doc = furnished();
    const snapshot = take(doc, PROJECT_SCOPE);
    assert.deepEqual(soundsOf(doc, snapshot), ['snare', 'hat']);
    const without = run(doc, [{ type: 'removeSample', name: 'snare' }]);
    assert.false(soundsOf(without, snapshot).includes('snare'));
  });

  test('add, update, rename and remove are operations, and ids are not reused while later ones stand', function (assert) {
    let doc = defaultProject();
    const one = take(doc, PROJECT_SCOPE, newSnapshotId(doc));
    doc = run(doc, [{ type: 'addSnapshot', snapshot: one }]);
    assert.strictEqual(newSnapshotId(doc), 'snap_2');
    doc = run(doc, [
      { type: 'renameSnapshot', id: 'snap_1', name: 'Verse' },
      { type: 'setSnapshotValues', id: 'snap_1', values: {} },
    ]);
    assert.strictEqual(doc.snapshots[0]?.name, 'Verse');
    assert.deepEqual(doc.snapshots[0]?.values, {});
    const same = applyOperation(doc, {
      type: 'addSnapshot',
      snapshot: one,
    });
    assert.strictEqual(same, doc, 'an id already there is not added twice');
    doc = run(doc, [{ type: 'removeSnapshot', id: 'snap_1' }]);
    assert.deepEqual(doc.snapshots, []);
  });
});
