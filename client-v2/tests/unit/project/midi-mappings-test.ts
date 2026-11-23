import { module, test } from 'qunit';
import { setupTest } from 'client-v2/tests/helpers';
import {
  migrateProject,
  SCHEMA_VERSION,
  type ProjectDocument,
} from 'client-v2/project/schema';
import { applyOperation } from 'client-v2/project/operations';
import { buildExport, parseEuclipFile } from 'client-v2/project/file';
import { MemoryFiles } from 'client-v2/project/storage';
import { arrayDefaultProject } from 'client-v2/tests/helpers/runner';
import { controlTarget } from 'client-v2/midi/mapping';
import { settled } from '@ember/test-helpers';

const MAPPING = {
  target: controlTarget('t-kick', '#filter › frequency'),
  source: { kind: 'cc' as const, number: 21, channel: 1 },
};

module('Unit | Project | schema 9: MIDI mappings', function () {
  test('a version 8 document migrates with no mappings, and nothing else changes', function (assert) {
    const current = arrayDefaultProject();
    const old: Record<string, unknown> = { ...current, schemaVersion: 8 };
    delete old['midiMappings'];
    const doc = migrateProject(old);
    assert.strictEqual(doc?.schemaVersion, SCHEMA_VERSION);
    assert.deepEqual(doc?.midiMappings, []);
    assert.deepEqual(doc?.tracks, current.tracks);
    assert.deepEqual(doc?.arrangement, current.arrangement);
  });

  test('mappings of a current document are kept, and a malformed list is not opened', function (assert) {
    const current = { ...arrayDefaultProject(), midiMappings: [MAPPING] };
    assert.strictEqual(migrateProject(current), current);
    for (const bad of [
      undefined,
      [{ target: 1 }],
      [{ target: 'x', source: { kind: 'sysex', number: 1, channel: 1 } }],
      [{ target: 'x', source: { kind: 'cc', number: 'a', channel: 1 } }],
    ]) {
      assert.strictEqual(
        migrateProject({ ...current, midiMappings: bad }),
        null,
      );
    }
  });

  test('operations: set replaces by target and by source; remove and clear', function (assert) {
    let doc: ProjectDocument = arrayDefaultProject();
    doc = applyOperation(doc, { type: 'setMidiMapping', mapping: MAPPING });
    doc = applyOperation(doc, {
      type: 'setMidiMapping',
      mapping: { target: 'transport:play', source: MAPPING.source },
    });
    assert.deepEqual(
      doc.midiMappings.map((item) => item.target),
      ['transport:play'],
      'the source moved',
    );
    doc = applyOperation(doc, {
      type: 'setMidiMapping',
      mapping: {
        target: 'transport:play',
        source: { kind: 'note', number: 60, channel: 1 },
      },
    });
    assert.strictEqual(doc.midiMappings.length, 1, 'the target changed source');
    assert.strictEqual(doc.midiMappings[0]!.source.kind, 'note');
    const same = applyOperation(doc, {
      type: 'removeMidiMapping',
      target: 'nothing',
    });
    assert.strictEqual(same, doc);
    doc = applyOperation(doc, { type: 'clearMidiMappings' });
    assert.deepEqual(doc.midiMappings, []);
  });

  test('mappings travel with an exported file and an import', async function (assert) {
    const doc = { ...arrayDefaultProject(), midiMappings: [MAPPING] };
    const file = await buildExport(doc, new MemoryFiles());
    const back = parseEuclipFile(JSON.stringify(file));
    assert.deepEqual(back.doc.midiMappings, [MAPPING]);
  });
});

module('Unit | Service | project: MIDI mappings', function (hooks) {
  setupTest(hooks);

  test('a duplicated project keeps its mappings', async function (assert) {
    const project = this.owner.lookup('service:project');
    project.apply({ type: 'setMidiMapping', mapping: MAPPING });
    const id = await project.duplicateProject(project.currentId);
    await settled();
    const copy = await project.storage.readProject(id!);
    assert.deepEqual(copy?.doc.midiMappings, [MAPPING]);
  });

  test('taking and recalling a snapshot leaves the mappings alone', async function (assert) {
    const project = this.owner.lookup('service:project');
    const snapshots = this.owner.lookup('service:snapshots');
    const audio = this.owner.lookup('service:audio');
    await audio.boot();
    await audio.runner!.samplesReady();
    project.apply({ type: 'setMidiMapping', mapping: MAPPING });
    const id = snapshots.take();
    const taken = project.doc.snapshots.find((snap) => snap.id === id)!;
    assert.false(
      JSON.stringify(taken).includes('midi'),
      'the snapshot holds no mapping',
    );
    project.apply({
      type: 'setMidiMapping',
      mapping: {
        target: 'transport:stop',
        source: { kind: 'cc', number: 9, channel: 1 },
      },
    });
    project.apply({ type: 'setBpm', bpm: 99 });
    const mappings = project.doc.midiMappings;
    snapshots.recall(id, 'now');
    await settled();
    assert.strictEqual(
      project.doc.midiMappings,
      mappings,
      'a recall changes no mapping',
    );
    assert.strictEqual(project.doc.midiMappings.length, 2);
  });
});
