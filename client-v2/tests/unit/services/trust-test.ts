import { module, test } from 'qunit';
import { setupTest } from 'client-v2/tests/helpers';
import { defaultProject } from 'client-v2/project/default-project';
import {
  IndexedDbStorage,
  MemoryFiles,
  MemoryStorage,
} from 'client-v2/project/storage';
import {
  forgedFile,
  hostileDoc,
  jsonFile,
} from 'client-v2/tests/helpers/trust';
import { buildExport } from 'client-v2/project/file';
import type ProjectService from 'client-v2/services/project';
import type Owner from '@ember/owner';

module('Unit | Service | trust', function (hooks) {
  setupTest(hooks);

  function setup(owner: Owner): ProjectService {
    const project = owner.lookup('service:project');
    project.storage = new MemoryStorage();
    project.files = new MemoryFiles();
    return project;
  }

  const stored = async (project: ProjectService, id: string) =>
    (await project.storage.readProject(id))?.trusted;

  test('projects made here are trusted: new, a starter, a copy of a trusted one', async function (assert) {
    const project = setup(this.owner);
    await project.load();
    assert.true(project.trusted, 'the first project');
    const made = await project.newProject();
    assert.true(project.trusted);
    assert.true(await stored(project, made));
    const copy = await project.duplicateProject(made);
    assert.true(await stored(project, copy!), 'a copy of a trusted project');
  });

  test('an import is stored untrusted, whatever the file claims; a v1 JSON file too', async function (assert) {
    const project = setup(this.owner);
    await project.load();
    const forged = await project.importFile(forgedFile(hostileDoc()));
    assert.false(project.trusted, 'the open project');
    assert.false(await stored(project, forged), 'the stored record');
    const json = await project.importFile(jsonFile(hostileDoc()));
    assert.false(project.trusted);
    assert.false(await stored(project, json), 'version 1');
  });

  test('an exported project, imported again, is untrusted, though it came from here', async function (assert) {
    const project = setup(this.owner);
    await project.load();
    const file = await buildExport(defaultProject(), project.files);
    await project.importFile(file);
    assert.false(project.trusted);
  });

  test('trust and distrust survive a reload, and saving never changes them', async function (assert) {
    const project = setup(this.owner);
    await project.load();
    const id = await project.importFile(forgedFile(hostileDoc()));
    project.apply({ type: 'setBpm', bpm: 99 });
    await project.flush();
    assert.false(
      await stored(project, id),
      'an edit and a save: still untrusted',
    );

    // a reload: a new service over the same storage
    const reloaded = this.owner.factoryFor('service:project').create();
    reloaded.storage = project.storage;
    reloaded.files = project.files;
    await reloaded.load();
    assert.strictEqual(reloaded.currentId, id);
    assert.false(reloaded.trusted, 'untrusted, after a reload');
    assert.strictEqual(reloaded.doc.bpm, 99);

    await reloaded.trust();
    assert.true(reloaded.trusted);
    assert.true(await stored(project, id), 'trusted in the record');
    const again = this.owner.factoryFor('service:project').create();
    again.storage = project.storage;
    again.files = project.files;
    await again.load();
    assert.true(again.trusted, 'trusted, after a reload');
    again.apply({ type: 'setBpm', bpm: 100 });
    await again.flush();
    assert.true(await stored(project, id), 'and saving keeps it');
  });

  test('a copy of an untrusted project is untrusted; opening and switching keep each its own', async function (assert) {
    const project = setup(this.owner);
    await project.load();
    const own = project.currentId;
    const foreign = await project.importFile(forgedFile(hostileDoc()));
    const copy = await project.duplicateProject(foreign);
    assert.false(await stored(project, copy!), 'the copy');
    await project.openProject(copy!);
    assert.false(project.trusted, 'opened');
    await project.openProject(own);
    assert.true(project.trusted, 'back to the one made here');
    await project.openProject(foreign);
    assert.false(project.trusted);
  });

  test('while untrusted a script cannot be changed; everything else can; Trust is no step to undo', async function (assert) {
    const project = setup(this.owner);
    await project.load();
    await project.importFile(forgedFile(hostileDoc()));
    const script = project.doc.script;
    project.apply({ type: 'setScript', scope: 't-kick', script: 'x' });
    project.apply({ type: 'setScript', scope: '__project__', script: 'x' });
    assert.strictEqual(project.doc.script, script);
    assert.notStrictEqual(project.doc.tracks[0]!.script, 'x');
    project.apply({ type: 'setBpm', bpm: 91 });
    assert.true(project.canUndo);
    const changes: string[] = [];
    project.subscribe((change) => changes.push(change.kind));
    await project.trust();
    assert.deepEqual(changes, ['replace']);
    assert.true(project.canUndo, 'the edit is still a step');
    project.undo();
    assert.notStrictEqual(
      project.doc.bpm,
      91,
      'undo undid the edit, not the trust',
    );
    assert.true(project.trusted);
    project.apply({ type: 'setScript', scope: 't-kick', script: 'x' });
    assert.strictEqual(
      project.doc.tracks[0]!.script,
      'x',
      'a trusted project is edited as ever',
    );
  });

  test('IndexedDB keeps the flag with the record, an old record is trusted, a save does not change it', async function (assert) {
    const storage = new IndexedDbStorage(`euclip-test-trust-${Date.now()}`);
    try {
      const doc = defaultProject();
      await storage.writeProject('p-a', doc, undefined, false);
      await storage.writeProject('p-b', doc);
      assert.false(
        (await storage.readProject('p-a'))?.trusted,
        'written untrusted',
      );
      assert.true(
        (await storage.readProject('p-b'))?.trusted,
        'a new one is trusted',
      );
      await storage.writeProject('p-a', { ...doc, bpm: 77 });
      assert.false(
        (await storage.readProject('p-a'))?.trusted,
        'a plain save keeps it',
      );
      await storage.writeProject('p-a', doc, undefined, true);
      assert.true(
        (await storage.readProject('p-a'))?.trusted,
        'trusted when told',
      );
    } finally {
      await storage.clear();
    }
  });
});
