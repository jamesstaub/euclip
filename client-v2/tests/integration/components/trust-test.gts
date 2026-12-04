import { module, test } from 'qunit';
import { click, find, render, settled, waitUntil } from '@ember/test-helpers';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import { MemoryFiles, MemoryStorage } from 'client-v2/project/storage';
import { accessibilityProblems } from 'client-v2/tests/helpers/a11y';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import { TRUST_TEXT } from 'client-v2/project/trust-text';
import { PROJECT_SCOPE } from 'client-v2/project/schema';
import {
  forgedFile,
  hostileDoc,
  watchSentinels,
  type Sentinels,
} from 'client-v2/tests/helpers/trust';

const PLAY = '[data-test-transport-play]';
const BAR = '[data-test-trust-bar]';

module('Integration | Trust: a project from a file', function (hooks) {
  setupRenderingTest(hooks);

  let seen: Sentinels;
  let storage: MemoryStorage;

  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    seen = watchSentinels();
    storage = new MemoryStorage();
    const project = this.owner.lookup('service:project');
    project.storage = storage;
    project.files = new MemoryFiles();
    this.owner.lookup('service:view').phone = false;
  });
  hooks.afterEach(() => {
    seen.restore();
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
  });

  const loaded = async (owner: {
    lookup: (name: 'service:audio') => { soundsPending: number };
  }): Promise<void> => {
    await waitUntil(() => owner.lookup('service:audio').soundsPending === 0);
    await settled();
  };

  /** A browser that has an untrusted project from a file saved as the one that was open (a reload finds it). */
  function stored(trusted: boolean): void {
    storage.records.set('p-stranger', {
      id: 'p-stranger',
      name: 'Stranger',
      createdAt: 1,
      updatedAt: 1,
      doc: hostileDoc(),
      trusted,
    });
    storage.open = 'p-stranger';
  }

  test('a reload finds the untrusted project: nothing runs, at open, on Play, the space bar, a snapshot, undo, redo, export, duplicate; then Trust runs it', async function (assert) {
    stored(false);
    const project = this.owner.lookup('service:project');
    const audio = this.owner.lookup('service:audio');
    const snapshots = this.owner.lookup('service:snapshots');
    await render(<template><AppShell /></template>);
    await loaded(this.owner);

    // open
    assert.false(project.trusted);
    assert.true(audio.ready, 'the app is up');
    assert.true(seen.untouched(), 'opened: no script ran');
    assert.dom(BAR).exists();
    assert.dom(BAR).hasAttribute('aria-labelledby');
    assert.dom('[data-test-trust]').hasText(TRUST_TEXT.trust);
    assert.dom('[data-test-trust-read]').hasText(TRUST_TEXT.read);
    assert.strictEqual(audio.allControls('t-kick').length, 0, 'no controls');

    // Play: disabled, with its reason, and it does not start
    assert.dom(PLAY).hasAttribute('aria-disabled', 'true');
    assert.dom(PLAY).hasAttribute('aria-label', TRUST_TEXT.playLabel);
    assert.dom('[data-test-transport-record]').isDisabled();
    await click(PLAY);
    assert.false(audio.playing, 'Play does not start it');
    find('[data-test-app-shell]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true }),
    );
    await settled();
    assert.false(audio.playing, 'nor the space bar');
    audio.play();
    audio.playNow();
    assert.false(audio.playing, 'nor the service');
    assert.notStrictEqual(audio.engine!.transport.state, 'started');

    // the empty states stand where the script's controls would be
    assert.dom('[data-test-pane-empty]').includesText('has not run');

    // the script can be read, not changed
    await click('[data-test-trust-read]');

    assert.dom('[data-test-footer-script]').exists();
    assert.dom('[data-test-code-editor]').exists();
    const text = project.doc.script;
    project.apply({ type: 'setScript', scope: PROJECT_SCOPE, script: 'x' });
    await settled();
    assert.strictEqual(project.doc.script, text, 'an edit is refused');

    // snapshot recall, undo, redo
    snapshots.recall('snap_1', 'now');
    await settled();
    project.apply({ type: 'setBpm', bpm: 91 });
    await settled();
    project.undo();
    await settled();
    project.redo();
    await settled();
    assert.strictEqual(project.doc.bpm, 91);
    assert.true(seen.untouched(), 'snapshot recall, undo and redo');

    // export and duplicate
    const file = await project.exportFile();
    assert.true(file.byteLength > 0);
    const copy = await project.duplicateProject(project.currentId);
    assert.false(
      (await storage.readProject(copy!))?.trusted,
      'a copy is untrusted',
    );
    await project.openProject(copy!);
    await settled();
    assert.false(project.trusted);
    assert.true(seen.untouched(), 'export, duplicate, opening the copy');
    await project.openProject('p-stranger');
    await settled();

    // Trust: one press, and it runs
    await click('[data-test-trust]');

    assert.true(project.trusted);
    assert.dom(BAR).doesNotExist('the bar is gone');
    assert.true((seen.pwned() ?? 0) > 0, 'the scripts ran');
    assert.true(seen.fetched() > 0);
    assert.strictEqual(seen.stored(), '1');
    assert.true(audio.allControls('t-kick').length > 0, 'and have controls');
    assert.true((await storage.readProject('p-stranger'))?.trusted, 'kept');
    assert.dom(PLAY).doesNotHaveAttribute('aria-disabled');
    await loaded(this.owner);
    await click(PLAY);
    assert.true(audio.playing, 'and it plays');
    await click('[data-test-transport-stop]');
  });

  test('a reload finds a trusted project: its scripts run at once, and there is no bar', async function (assert) {
    stored(true);
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    await loaded(this.owner);
    assert.true((seen.pwned() ?? 0) > 0);
    assert.dom(BAR).doesNotExist();
    assert.true(audio.allControls('t-kick').length > 0);
  });

  test('an imported file opens untrusted in the running app, and one that left something out says so in the bar', async function (assert) {
    const project = this.owner.lookup('service:project');
    const audio = this.owner.lookup('service:audio');
    await render(<template><AppShell /></template>);
    await loaded(this.owner);
    assert.dom(BAR).doesNotExist('the project made here');
    assert.true(project.trusted);
    assert.true(audio.allControls('t-kick').length > 0, 'its scripts ran');

    await project.importFile(forgedFile(hostileDoc()));
    await settled();
    assert.false(project.trusted, 'whatever the file said');
    assert.true(seen.untouched(), 'the stranger’s scripts did not run');
    assert.dom(BAR).exists();
    assert.strictEqual(
      audio.allControls('t-kick').length,
      0,
      'nothing of the project that was open is left on screen or in the engine',
    );
    assert.strictEqual(
      document.activeElement,
      find(BAR),
      'the bar is announced once: focus is on it, its name and words are read',
    );
    assert.dom(BAR).hasAttribute('aria-describedby');
    assert.deepEqual(accessibilityProblems(), [], 'no structural problems');

    (document.activeElement as HTMLElement).blur();
    const withBadSound = hostileDoc();
    withBadSound.samples = {
      ...withBadSound.samples,
      evil: { url: 'https://evil.example/x.wav' },
    };
    await project.importFile(forgedFile(withBadSound));
    await settled();
    assert.dom('[data-test-trust-notes]').includesText('"evil"');
    assert.notStrictEqual(
      document.activeElement,
      find(BAR),
      'with notes the menu is the one that speaks',
    );
  });
});
