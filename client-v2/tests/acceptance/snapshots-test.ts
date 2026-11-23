import { module, test } from 'qunit';
import {
  click,
  fillIn,
  find,
  settled,
  triggerEvent,
  triggerKeyEvent,
  visit,
} from '@ember/test-helpers';
import { setupApplicationTest } from 'client-v2/tests/helpers';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import { controlKey } from 'client-v2/project/schema';

const DRAWER = '[data-test-snapshots]';
const CUTOFF = controlKey('#filter', 'frequency');

function size(selector: string): { width: number; height: number } {
  const box = find(selector)!.getBoundingClientRect();
  return { width: box.width, height: box.height };
}

module('Acceptance | snapshots drawer', function (hooks) {
  setupApplicationTest(hooks);

  test('the button opens the drawer, says so, and is remembered', async function (assert) {
    await visit('/');
    assert.dom('[data-test-snapshots-toggle]').hasAria('expanded', 'false');
    assert.dom(DRAWER).doesNotExist();
    await click('[data-test-snapshots-toggle]');
    assert.dom('[data-test-snapshots-toggle]').hasAria('expanded', 'true');
    assert.dom(DRAWER).exists();
    const stored = JSON.parse(
      window.localStorage.getItem(VIEW_STORAGE_KEY) ?? '{}',
    ) as { snapshotsOpen?: boolean };
    assert.true(stored.snapshotsOpen);
    await click('[data-test-snapshots-toggle]');
    assert.dom(DRAWER).doesNotExist();
  });

  test('the drawer is the same height with 0, 1 and 30 snapshots, and moves the rows by that much', async function (assert) {
    await visit('/');
    const snapshots = this.owner.lookup('service:snapshots');
    const rows = () =>
      find('[data-test-track-list]')!.getBoundingClientRect().top;
    const closed = rows();
    await click('[data-test-snapshots-toggle]');
    const none = size(DRAWER);
    const pads = size('.snapshots__pads');
    const opened = rows();
    assert.true(opened > closed, 'the rows are lower by the drawer');
    assert.strictEqual(
      Math.round(opened - closed),
      Math.round(none.height),
      'by exactly its height',
    );

    snapshots.take();
    await settled();
    assert.deepEqual(size(DRAWER), none, 'with one');
    assert.deepEqual(size('.snapshots__pads'), pads);
    assert.strictEqual(rows(), opened);

    for (let i = 0; i < 29; i++) snapshots.take();
    await settled();
    assert.dom('[data-test-snapshot-pad]').exists({ count: 30 });
    assert.deepEqual(size(DRAWER), none, 'with thirty');
    assert.deepEqual(size('.snapshots__pads'), pads);
    assert.strictEqual(rows(), opened, 'the track list has not moved');
    const scroller = find('.snapshots__pads')!;
    assert.true(
      scroller.scrollWidth > scroller.clientWidth,
      'they scroll sideways',
    );
    const pad = size('[data-test-snapshot-pad]');
    const last = find(
      '[data-test-snapshot="snap_30"] [data-test-snapshot-pad]',
    )!;
    assert.strictEqual(
      last.getBoundingClientRect().width,
      pad.width,
      'pads keep their width',
    );
    assert.dom('[data-test-arrangement-room]').exists();
  });

  test('on the phone it is one compact row, the same height with 0 and 30 snapshots', async function (assert) {
    await visit('/');
    const view = this.owner.lookup('service:view');
    const snapshots = this.owner.lookup('service:snapshots');
    view.phone = true;
    await settled();
    await click('[data-test-snapshots-toggle]');
    const none = size(DRAWER);
    for (let i = 0; i < 30; i++) snapshots.take();
    await settled();
    assert.deepEqual(size(DRAWER), none);
    const probe = document.createElement('div');
    probe.style.blockSize = 'var(--target-min)';
    find(DRAWER)!.append(probe);
    const target = probe.getBoundingClientRect().height;
    probe.remove();
    assert.strictEqual(
      size('[data-test-snapshot-pad]').height,
      target,
      'a pad is --target-min tall',
    );
    assert.true(none.height < 64, 'a single compact row');
  });

  test('a pad recalls; the mark says current, then changed; the pad’s menu renames and deletes', async function (assert) {
    await visit('/');
    const project = this.owner.lookup('service:project');
    await click('[data-test-snapshots-toggle]');
    await click('[data-test-snapshot-save]');
    const pad = '[data-test-snapshot="snap_1"]';
    assert.dom(`${pad} [data-test-snapshot-mark]`).hasText('Now');
    assert.dom('[data-test-snapshot-update]').isDisabled();

    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 400,
    });
    await settled();
    assert.dom(`${pad} [data-test-snapshot-mark]`).hasText('Changed');
    assert.dom('[data-test-snapshot-update]').isNotDisabled();
    const mark = size(`${pad} [data-test-snapshot-mark]`);
    await click(`${pad} [data-test-snapshot-pad]`);

    assert.dom(`${pad} [data-test-snapshot-mark]`).hasText('Now');
    assert.deepEqual(
      size(`${pad} [data-test-snapshot-mark]`),
      mark,
      'the mark is a fixed box',
    );
    assert.notStrictEqual(
      project.tracks[0]!.values.controls[CUTOFF]?.value,
      400,
    );

    await click(`${pad} [data-test-menu-button]`);
    await click('[data-test-menu-item="Rename"]');
    await fillIn(`${pad} [data-test-snapshot-rename]`, 'Verse');
    await triggerKeyEvent(
      `${pad} [data-test-snapshot-rename]`,
      'keydown',
      'Enter',
    );
    assert.strictEqual(project.doc.snapshots[0]?.name, 'Verse');
    assert.dom(`${pad} .snapshots__name`).hasText('Verse');

    await click(`${pad} [data-test-menu-button]`);
    await click('[data-test-menu-item="Delete"]');
    assert.dom('[data-test-snapshot-pad]').doesNotExist();
    project.undo();
    await settled();
    assert.dom('[data-test-snapshot-pad]').exists({ count: 1 });
  });

  test('the track row menu saves a track snapshot', async function (assert) {
    await visit('/');
    const project = this.owner.lookup('service:project');
    await click('[data-test-track="2"] [data-test-menu-button]');
    await click('[data-test-menu-item="Save track snapshot"]');
    assert.strictEqual(project.doc.snapshots[0]?.scope, 't-snare');
  });

  test('digits recall pad N, except where text is typed', async function (assert) {
    await visit('/');
    const project = this.owner.lookup('service:project');
    const snapshots = this.owner.lookup('service:snapshots');
    snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 400,
    });
    snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 900,
    });
    await triggerKeyEvent(document.body, 'keydown', '2');

    assert.strictEqual(project.tracks[0]!.values.controls[CUTOFF]?.value, 400);
    assert.strictEqual(snapshots.currentId, 'snap_2');

    const input = document.createElement('input');
    document.body.append(input);
    await triggerEvent(input, 'keydown', { key: '1', bubbles: true });

    input.remove();
    assert.strictEqual(
      snapshots.currentId,
      'snap_2',
      'not while typing in a field',
    );
  });
});
