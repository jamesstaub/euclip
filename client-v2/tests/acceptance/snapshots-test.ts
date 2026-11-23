import { module, test } from 'qunit';
import type Owner from '@ember/owner';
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
    assert.dom('[data-test-arrangement]').exists();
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

module('Acceptance | arrangement in the drawer', function (hooks) {
  setupApplicationTest(hooks);

  async function open(owner: Owner) {
    await visit('/');
    await click('[data-test-snapshots-toggle]');
    return {
      snapshots: owner.lookup('service:snapshots'),
      arrangement: owner.lookup('service:arrangement'),
      project: owner.lookup('service:project'),
    };
  }

  test('with no snapshots only a disabled + shows; the row is there all the same', async function (assert) {
    await open(this.owner);
    assert.dom('[data-test-arrangement]').exists();
    assert.dom('[data-test-section-add]').isDisabled();
    assert.dom('[data-test-play-mode]').doesNotExist();
    assert.dom('[data-test-arrangement-repeat]').doesNotExist();
    assert.dom('[data-test-section]').doesNotExist();
  });

  test('the drawer is exactly as tall with 0 and with 40 sections, and the row is a fixed height', async function (assert) {
    const { snapshots, arrangement } = await open(this.owner);
    const none = size(DRAWER);
    const row = size('[data-test-arrangement]');
    snapshots.take();
    await settled();
    assert.deepEqual(size(DRAWER), none, 'with a snapshot, no sections');
    for (let i = 0; i < 40; i++) arrangement.add();
    await settled();
    assert.dom('[data-test-section]').exists({ count: 40 });
    assert.deepEqual(size(DRAWER), none, 'with forty sections');
    assert.strictEqual(
      size('[data-test-arrangement]').height,
      row.height,
      'the row keeps its height',
    );
    const list = find('.arrangement__sections')!;
    assert.true(list.scrollWidth > list.clientWidth, 'they scroll sideways');
  });

  test('a section is as wide as its bars, no narrower than one that can be pressed, and the bars are typed', async function (assert) {
    const { snapshots, arrangement, project } = await open(this.owner);
    snapshots.take();
    await settled();
    await click('[data-test-section-add]');
    const id = arrangement.sections[0]!.id;
    const block = `[data-test-section="${id}"]`;
    const four = size(block).width;
    assert.dom(`${block} [data-test-number-entry]`).hasText('4 bars');
    await click(`${block} [data-test-number-entry]`);
    await fillIn('[data-test-number-input]', '8');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Enter');
    assert.strictEqual(arrangement.sections[0]!.bars, 8);
    assert.true(size(block).width > four, 'wider for more bars');
    await click(`${block} [data-test-number-entry]`);
    await fillIn('[data-test-number-input]', '65');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Enter');
    assert.strictEqual(arrangement.sections[0]!.bars, 8, '65 is refused');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Escape');
    await click(`${block} [data-test-number-entry]`);
    await fillIn('[data-test-number-input]', '1');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Enter');
    const target = 32;
    assert.true(
      size(`${block} [data-test-section-pick]`).width >= target,
      'one bar can still be pressed',
    );
    assert.strictEqual(project.doc.arrangement.mode, 'loop');
  });

  test('Loop and Song, Repeat, and the section menu: snapshot, move, duplicate, remove', async function (assert) {
    const { snapshots, arrangement, project } = await open(this.owner);
    snapshots.take();
    snapshots.take();
    await settled();
    assert.dom('[data-test-play-mode="loop"]').hasAria('pressed', 'true');
    await click('[data-test-play-mode="song"]');
    assert.dom('[data-test-play-mode="song"]').hasAria('pressed', 'true');
    assert.strictEqual(project.doc.arrangement.mode, 'song');
    assert.dom('[data-test-arrangement-repeat]').hasAria('pressed', 'true');
    await click('[data-test-arrangement-repeat]');
    assert.false(project.doc.arrangement.loop);

    await click('[data-test-section-add]');
    await click('[data-test-section-add]');
    const [first, second] = arrangement.sections.map((s) => s.id) as [
      string,
      string,
    ];
    const menu = (id: string) => `[data-test-section="${id}"] .popup-menu`;
    await click(`${menu(first)} [data-test-menu-button]`);
    await click('[data-test-menu-item="Snapshot 2"]');
    assert.strictEqual(arrangement.sections[0]!.snapshotId, 'snap_2');
    await click(`${menu(first)} [data-test-menu-button]`);
    assert.dom('[data-test-menu-item="Move left"]').hasAria('disabled', 'true');
    await click('[data-test-menu-item="Move right"]');
    assert.deepEqual(
      arrangement.sections.map((s) => s.id),
      [second, first],
    );
    await click(`${menu(first)} [data-test-menu-button]`);
    await click('[data-test-menu-item="Duplicate"]');
    assert.strictEqual(arrangement.sections.length, 3);
    await click(`${menu(first)} [data-test-menu-button]`);
    await click('[data-test-menu-item="Remove"]');
    assert.strictEqual(arrangement.sections.length, 2);

    await click(`[data-test-section="${second}"] [data-test-section-pick]`);
    assert.strictEqual(arrangement.selectedId, second);
    assert
      .dom(`[data-test-section="${second}"] [data-test-section-pick]`)
      .hasAria('pressed', 'true');
  });

  test('the playing section is marked, with a playhead that moves by transform alone', async function (assert) {
    const { snapshots, arrangement } = await open(this.owner);
    snapshots.take();
    await settled();
    await click('[data-test-section-add]');
    await click('[data-test-play-mode="song"]');
    const audio = this.owner.lookup('service:audio');
    await audio.boot();
    await settled();
    const id = arrangement.sections[0]!.id;
    assert.dom('[data-test-playhead]').doesNotExist();
    audio.play();
    await settled();
    assert
      .dom(`[data-test-section="${id}"] [data-test-section-pick]`)
      .hasAttribute('aria-current', 'true');
    assert.dom('[data-test-playhead]').exists({ count: 1 });
    const style = getComputedStyle(find('[data-test-playhead]')!);
    assert.strictEqual(style.animationName, 'arrangement-playhead');
    assert.strictEqual(style.animationTimingFunction, 'linear');
    assert.dom('[data-test-arrangement-bar]').hasText('1/4');
    audio.stop();
    await settled();
    assert.dom('[data-test-playhead]').doesNotExist();
    assert.dom('[data-test-arrangement-bar]').hasText('');
  });

  test('deleting a snapshot that sections use asks in the pad first; Delete takes the sections too, in one undo step', async function (assert) {
    const { snapshots, arrangement, project } = await open(this.owner);
    snapshots.take();
    snapshots.take();
    await settled();
    await click('[data-test-section-add]');
    await click('[data-test-section-add]');
    assert.strictEqual(arrangement.sections.length, 2);
    const pad = '[data-test-snapshot="snap_2"]';

    await click(`${pad} [data-test-menu-button]`);
    await click('[data-test-menu-item="Delete"]');
    assert.dom(`${pad} [data-test-snapshot-confirm]`).exists();
    assert.dom('[data-test-snapshot-confirm]').hasText(/Removes 2 sections/);
    assert.strictEqual(project.doc.snapshots.length, 2, 'nothing yet');
    await click('[data-test-snapshot-confirm-no]');
    assert.dom('[data-test-snapshot-confirm]').doesNotExist();
    assert.strictEqual(project.doc.snapshots.length, 2, 'kept');

    await click(`${pad} [data-test-menu-button]`);
    await click('[data-test-menu-item="Delete"]');
    await click('[data-test-snapshot-confirm-yes]');
    assert.strictEqual(project.doc.snapshots.length, 1);
    assert.strictEqual(arrangement.sections.length, 0, 'the sections went too');
    project.undo();
    assert.strictEqual(project.doc.snapshots.length, 2);
    assert.strictEqual(arrangement.sections.length, 2, 'both back in one step');

    // one no section uses is deleted with no question
    snapshots.take();
    await settled();
    await click('[data-test-snapshot="snap_3"] [data-test-menu-button]');
    await click('[data-test-menu-item="Delete"]');
    assert.dom('[data-test-snapshot-confirm]').doesNotExist();
    assert.strictEqual(project.doc.snapshots.length, 2);
  });

  test('on the phone one compact row is flipped between the pads and the arrangement', async function (assert) {
    const { snapshots } = await open(this.owner);
    const view = this.owner.lookup('service:view');
    snapshots.take();
    view.phone = true;
    await settled();
    const compact = size(DRAWER);
    assert.dom('[data-test-snapshot-pad]').isVisible();
    assert.dom('[data-test-arrangement]').isNotVisible();
    await click('[data-test-drawer-view-option="arrangement"]');
    assert.dom('[data-test-snapshot-pad]').isNotVisible();
    assert.dom('[data-test-arrangement]').isVisible();
    assert.deepEqual(size(DRAWER), compact, 'the same height');
    await click('[data-test-section-add]');
    assert.deepEqual(size(DRAWER), compact);
    // with no snapshots the switch is still there to go back
    await click('[data-test-drawer-view-option="snapshots"]');
    assert.dom('[data-test-snapshot-pad]').isVisible();
  });
});
