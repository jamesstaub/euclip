import { module, test } from 'qunit';
import type Owner from '@ember/owner';
import {
  click,
  fillIn,
  find,
  findAll,
  settled,
  triggerEvent,
  triggerKeyEvent,
  visit,
} from '@ember/test-helpers';
import { setupApplicationTest } from 'client-v2/tests/helpers';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import { controlKey, stepGridKey } from 'client-v2/project/schema';

const SONG = '[data-test-song]';
const CUTOFF = controlKey('#filter', 'frequency');

function size(selector: string): { width: number; height: number } {
  const box = find(selector)!.getBoundingClientRect();
  return { width: box.width, height: box.height };
}

async function open(owner: Owner) {
  await visit('/');
  await click('[data-test-rows-view-option="song"]');
  return {
    snapshots: owner.lookup('service:snapshots'),
    arrangement: owner.lookup('service:arrangement'),
    project: owner.lookup('service:project'),
    view: owner.lookup('service:view'),
    audio: owner.lookup('service:audio'),
  };
}

module('Acceptance | Song view', function (hooks) {
  setupApplicationTest(hooks);

  test('Sequence, Signal and Song are one set of tabs; Song replaces the rows, and is not remembered', async function (assert) {
    await visit('/');
    assert
      .dom('[data-test-rows-view-option]')
      .exists({ count: 3 }, 'three tabs');
    assert
      .dom('[data-test-rows-view-option="sequence"]')
      .hasAria('selected', 'true');
    assert.dom(SONG).doesNotExist();
    assert.dom('[data-test-track-list]').exists();
    assert.dom('[data-test-snapshots-toggle]').doesNotExist('no drawer button');

    await click('[data-test-rows-view-option="song"]');
    assert
      .dom('[data-test-rows-view-option="song"]')
      .hasAria('selected', 'true');
    assert
      .dom('[data-test-rows-view-option="sequence"]')
      .hasAria('selected', 'false');
    assert.dom(SONG).exists();
    assert.dom('[data-test-track-list]').doesNotExist('in place of the rows');
    const stored = JSON.parse(
      window.localStorage.getItem(VIEW_STORAGE_KEY) ?? '{}',
    ) as { rowsView?: string };
    assert.strictEqual(stored.rowsView, undefined, 'not remembered');

    await click('[data-test-rows-view-option="signal"]');
    assert.dom(SONG).doesNotExist();
    assert.dom('[data-test-track-list]').exists();
  });

  test('on the phone the track rail is not drawn in the Song view', async function (assert) {
    const { view } = await open(this.owner);
    view.phone = true;
    await settled();
    assert.dom('[data-test-track-rail]').doesNotExist();
    assert.dom(SONG).isVisible();
    await click('[data-test-rows-view-option="sequence"]');
    assert.dom('[data-test-track-rail]').exists();
  });

  test('empty: only the New snapshot card, a dashed empty timeline, and a disabled Song option', async function (assert) {
    await open(this.owner);
    assert.dom('[data-test-snapshot-save]').hasText('New snapshot');
    assert.dom('[data-test-snapshot]').doesNotExist();
    assert.dom('.song__empty').exists();
    assert.dom('[data-test-section]').doesNotExist();
    assert.dom('[data-test-play-song]').isDisabled();
    assert.dom('[data-test-arrangement-repeat]').isDisabled();
    assert.dom('[data-test-section-tools]').exists();
    assert.dom('[data-test-track-snapshot-cards]').doesNotExist();
  });

  test('New snapshot saves the present state; the card recalls it; the mark says Now, then Changed', async function (assert) {
    const { project } = await open(this.owner);
    await click('[data-test-snapshot-save]');
    const card = '[data-test-snapshot="snap_1"]';
    assert.dom(`${card} [data-test-snapshot-letter]`).hasText('A');
    assert.dom(`${card} [data-test-snapshot-name]`).hasText('Snapshot 1');
    assert.dom(`${card} [data-test-snapshot-mark]`).hasText('Now');
    assert.dom('[data-test-snapshot-update]').doesNotExist();

    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 400,
    });
    await settled();
    assert.dom(`${card} [data-test-snapshot-mark]`).hasText('Changed');
    assert.dom(`${card} [data-test-snapshot-update]`).hasText('Update');
    const mark = size(`${card} [data-test-snapshot-mark]`);
    const before = size(card);
    await click(`${card} [data-test-snapshot-pad]`);
    assert.dom(`${card} [data-test-snapshot-mark]`).hasText('Now');
    assert.deepEqual(size(`${card} [data-test-snapshot-mark]`), mark);
    assert.deepEqual(size(card), before, 'the card keeps its size');
    assert.notStrictEqual(
      project.tracks[0]!.values.controls[CUTOFF]?.value,
      400,
      'recalled',
    );
  });

  test('Update appears on the current card only while changed, in a place kept for it, and saves the present values', async function (assert) {
    const { project, snapshots } = await open(this.owner);
    await click('[data-test-snapshot-save]');
    const card = '[data-test-snapshot="snap_1"]';
    const slot = `${card} .card__update-slot`;
    const empty = size(slot);
    const add = find(
      `${card} [data-test-snapshot-add]`,
    )!.getBoundingClientRect();
    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 400,
    });
    await settled();
    assert.deepEqual(size(slot), empty, 'the slot does not change');
    assert.deepEqual(
      find(`${card} [data-test-snapshot-add]`)!.getBoundingClientRect(),
      add,
      'nothing beside it moves',
    );
    await click(`${card} [data-test-snapshot-update]`);
    assert.dom(`${card} [data-test-snapshot-mark]`).hasText('Now');
    assert.dom(`${card} [data-test-snapshot-update]`).doesNotExist();
    assert.strictEqual(
      snapshots.all[0]!.values['t-kick']?.controls?.[CUTOFF],
      400,
    );
  });

  test('while playing a press is armed for the next bar (the card says so) and pressed again it is cancelled', async function (assert) {
    const { snapshots, audio } = await open(this.owner);
    await click('[data-test-snapshot-save]');
    await audio.boot();
    await settled();
    audio.play();
    await settled();
    const card = '[data-test-snapshot="snap_1"]';
    await click(`${card} [data-test-snapshot-pad]`);
    assert.strictEqual(snapshots.armedId, 'snap_1');
    assert.dom(card).hasAttribute('data-state', 'armed');
    assert.dom(`${card} [data-test-snapshot-mark]`).hasText('Next bar');
    await click(`${card} [data-test-snapshot-pad]`);
    assert.strictEqual(snapshots.armedId, null, 'cancelled');
    assert
      .dom(`${card} [data-test-snapshot-mark]`)
      .doesNotIncludeText('Next bar');
    audio.stop();
    await settled();
  });

  test('the card’s menu renames in place; letters do not change when one is renamed or another is deleted', async function (assert) {
    const { project, snapshots } = await open(this.owner);
    snapshots.take();
    snapshots.take();
    snapshots.take();
    await settled();
    const letter = (id: string) =>
      find(
        `[data-test-snapshot="${id}"] [data-test-snapshot-letter]`,
      )?.textContent?.trim();
    assert.deepEqual(
      [letter('snap_1'), letter('snap_2'), letter('snap_3')],
      ['A', 'B', 'C'],
    );

    const card = '[data-test-snapshot="snap_2"]';
    await click(`${card} [data-test-menu-button]`);
    await click('[data-test-menu-item="Rename"]');
    await fillIn(`${card} [data-test-snapshot-rename]`, 'Verse');
    await triggerKeyEvent(
      `${card} [data-test-snapshot-rename]`,
      'keydown',
      'Enter',
    );
    assert.strictEqual(project.doc.snapshots[1]?.name, 'Verse');
    assert.dom(`${card} [data-test-snapshot-name]`).hasText('Verse');
    assert.strictEqual(letter('snap_2'), 'B', 'still B after the rename');

    await click('[data-test-snapshot="snap_1"] [data-test-menu-button]');
    await click('[data-test-menu-item="Delete"]');
    assert.dom('[data-test-snapshot="snap_1"]').doesNotExist();
    assert.strictEqual(letter('snap_2'), 'B', 'still B after A is deleted');
    assert.strictEqual(letter('snap_3'), 'C', 'and C stays C');
    project.undo();
    await settled();
    assert.dom('[data-test-snapshot]').exists({ count: 3 });
  });

  test('the card’s menu updates the snapshot', async function (assert) {
    const { project, snapshots } = await open(this.owner);
    snapshots.take();
    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 400,
    });
    await settled();
    const card = '[data-test-snapshot="snap_1"]';
    await click(`${card} [data-test-menu-button]`);
    await click('[data-test-menu-item="Update"]');
    assert.strictEqual(
      snapshots.all[0]!.values['t-kick']?.controls?.[CUTOFF],
      400,
    );
  });

  test('each card has a picture: one row of 16 cells per track', async function (assert) {
    const { project, snapshots } = await open(this.owner);
    snapshots.take();
    await settled();
    const card = '[data-test-snapshot="snap_1"]';
    assert
      .dom(`${card} .picture__row`)
      .exists({ count: project.tracks.length });
    assert.dom(`${card} .picture__row:first-child .picture__cell`).exists({
      count: 16,
    });
    assert.dom(`${card} [data-cell="on"]`).exists('lit where the steps are on');
  });

  test('a card is the same size with and without a long name, and the grid wraps', async function (assert) {
    const { snapshots } = await open(this.owner);
    for (let i = 0; i < 9; i++) snapshots.take();
    snapshots.rename(
      'snap_2',
      'A name that is very much longer than a card is wide',
    );
    await settled();
    assert.deepEqual(
      size('[data-test-snapshot="snap_2"]'),
      size('[data-test-snapshot="snap_1"]'),
    );
    const rounded = (selector: string) => {
      const { width, height } = size(selector);
      return { width: Math.round(width), height: Math.round(height) };
    };
    assert.deepEqual(
      rounded('.card--new'),
      rounded('[data-test-snapshot="snap_1"]'),
      'New snapshot is card-sized',
    );
    const tops = new Set(
      findAll('[data-test-snapshot]').map(
        (el) => el.getBoundingClientRect().top,
      ),
    );
    assert.true(tops.size > 1, 'more than one row: it wraps');
  });

  test('the track row menu saves a track snapshot; its card carries the track’s number, under Tracks, with no Add to song', async function (assert) {
    await visit('/');
    const project = this.owner.lookup('service:project');
    await click('[data-test-track="2"] [data-test-menu-button]');
    await click('[data-test-menu-item="Save track snapshot"]');
    assert.strictEqual(project.doc.snapshots[0]?.scope, 't-snare');
    await click('[data-test-rows-view-option="song"]');
    assert.dom('[data-test-track-snapshot-cards] [data-test-snapshot]').exists({
      count: 1,
    });
    const card = '[data-test-track-snapshot-cards] [data-test-snapshot]';
    assert.dom(`${card} [data-test-snapshot-letter]`).hasText('2');
    assert.dom(`${card} [data-test-snapshot-add]`).doesNotExist();
    assert
      .dom('[data-test-snapshot-cards] [data-test-snapshot]')
      .doesNotExist();
    const headings = findAll('.song__heading').map((el) =>
      el.textContent?.trim(),
    );
    assert.true(headings.includes('Tracks'));
  });

  test('digits recall snapshot N in every view, except where text is typed', async function (assert) {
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

    await click('[data-test-rows-view-option="song"]');
    await triggerKeyEvent(document.body, 'keydown', '1');
    assert.strictEqual(snapshots.currentId, 'snap_1', 'in the Song view too');

    const input = document.createElement('input');
    document.body.append(input);
    await triggerEvent(input, 'keydown', { key: '2', bubbles: true });
    input.remove();
    assert.strictEqual(snapshots.currentId, 'snap_1', 'not while typing');
  });
});

module('Acceptance | Song view: the song', function (hooks) {
  setupApplicationTest(hooks);

  test('Add to song appends a section for that card, selected; the block shows its letter and its bars', async function (assert) {
    const { snapshots, arrangement } = await open(this.owner);
    snapshots.take();
    snapshots.take();
    await settled();
    await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
    await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
    await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
    assert.deepEqual(
      arrangement.sections.map((s) => s.snapshotId),
      ['snap_2', 'snap_1', 'snap_2'],
    );
    assert.deepEqual(
      findAll('[data-test-section-letter]').map((el) => el.textContent?.trim()),
      ['B', 'A', 'B'],
      'a song reads by its letters',
    );
    assert.dom('[data-test-section-bars]').hasText('4 bars');
    assert.strictEqual(arrangement.selectedId, arrangement.sections[2]!.id);
    assert.dom('[data-test-play-song]').isNotDisabled();
  });

  test('the ruler numbers the bar each section starts at, and a block is as wide as its bars', async function (assert) {
    const { snapshots, arrangement } = await open(this.owner);
    snapshots.take();
    await settled();
    for (let i = 0; i < 3; i++) {
      await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
    }
    const [a, b, c] = arrangement.sections.map((s) => s.id) as [
      string,
      string,
      string,
    ];
    arrangement.setBars(a, 1);
    arrangement.setBars(b, 8);
    arrangement.setBars(c, 4);
    await settled();
    const li = (id: string) => `[data-test-section="${id}"]`;
    assert.deepEqual(
      [a, b, c].map((id) =>
        find(`${li(id)} .section__start`)?.textContent?.trim(),
      ),
      ['1', '2', '10'],
    );
    const w = (id: string) => size(li(id)).width;
    assert.strictEqual(w(b) / w(c), 2, 'twice the bars, twice the width');
    assert.strictEqual(w(c) / w(a), 4, 'four times one bar');
    const probe = document.createElement('div');
    probe.style.inlineSize = 'var(--target-min)';
    find(SONG)!.append(probe);
    const target = probe.getBoundingClientRect().width;
    probe.remove();
    assert.true(
      size(`${li(a)} [data-test-section-pick]`).width >= target,
      'one bar can be pressed',
    );
  });

  test('the timeline scrolls sideways with many sections', async function (assert) {
    const { snapshots, arrangement } = await open(this.owner);
    snapshots.take();
    await settled();
    for (let i = 0; i < 40; i++) arrangement.add();
    await settled();
    assert.dom('[data-test-section]').exists({ count: 40 });
    const scroller = find('[data-test-timeline]')!;
    assert.true(scroller.scrollWidth > scroller.clientWidth);
  });

  test('the tools strip is always there at one height, and empty until a block is selected', async function (assert) {
    const { snapshots, arrangement } = await open(this.owner);
    const strip = '[data-test-section-tools]';
    const none = size(strip);
    const page = size('.song__snapshots').height;
    assert.dom(`${strip} button`).doesNotExist('empty with nothing');
    snapshots.take();
    await settled();
    assert.deepEqual(size(strip), none, 'with a snapshot');
    await click('[data-test-snapshot-add]');
    assert.dom(`${strip} button`).exists('tools for the selected block');
    assert.deepEqual(size(strip), none, 'with a block selected');
    assert.strictEqual(
      size('.song__snapshots').height,
      page,
      'nothing below moves',
    );
    arrangement.remove(arrangement.selectedId!);
    await settled();
    assert.dom(`${strip} button`).doesNotExist();
    assert.deepEqual(size(strip), none, 'and after it is removed');
  });

  test('bars: − and +, typed, and dragged by the edge', async function (assert) {
    const { snapshots, arrangement, project } = await open(this.owner);
    snapshots.take();
    await settled();
    await click('[data-test-snapshot-add]');
    const id = arrangement.sections[0]!.id;
    const block = `[data-test-section="${id}"]`;
    const tools = '[data-test-section-tools]';
    const four = size(block).width;

    await click('[data-test-bars-more]');
    assert.strictEqual(arrangement.sections[0]!.bars, 5);
    assert.true(size(block).width > four);
    await click('[data-test-bars-fewer]');
    assert.strictEqual(arrangement.sections[0]!.bars, 4);

    assert.dom(`${tools} [data-test-number-entry]`).hasText('4 bars');
    await click(`${tools} [data-test-number-entry]`);
    await fillIn('[data-test-number-input]', '8');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Enter');
    assert.strictEqual(arrangement.sections[0]!.bars, 8);
    await click(`${tools} [data-test-number-entry]`);
    await fillIn('[data-test-number-input]', '65');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Enter');
    assert.strictEqual(arrangement.sections[0]!.bars, 8, '65 is refused');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Escape');
    await click(`${tools} [data-test-number-entry]`);
    await fillIn('[data-test-number-input]', '1');
    await triggerKeyEvent('[data-test-number-input]', 'keydown', 'Enter');
    assert.dom('[data-test-bars-fewer]').isDisabled('not below 1');
    assert.strictEqual(project.doc.arrangement.mode, 'loop');

    // the edge: one bar's width of travel per bar, one step to undo
    const barPx = size(block).width;
    const edge = find('[data-test-section-edge]')!;
    await triggerEvent(edge, 'pointerdown', {
      clientX: 100,
      pointerId: 1,
      bubbles: true,
    });
    await triggerEvent(edge, 'pointermove', {
      clientX: 100 + barPx * 3,
      pointerId: 1,
      bubbles: true,
    });
    assert.strictEqual(arrangement.sections[0]!.bars, 4, 'three bars longer');
    await triggerEvent(edge, 'pointermove', {
      clientX: 100 + barPx * 5,
      pointerId: 1,
      bubbles: true,
    });
    await triggerEvent(edge, 'pointerup', { pointerId: 1, bubbles: true });
    assert.strictEqual(arrangement.sections[0]!.bars, 6);
    project.undo();
    assert.strictEqual(
      arrangement.sections[0]!.bars,
      1,
      'the drag is one step',
    );
  });

  test('a section follows its snapshot; move left and right, duplicate and remove', async function (assert) {
    const { snapshots, arrangement } = await open(this.owner);
    snapshots.take();
    snapshots.take();
    await settled();
    await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
    await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
    const [first, second] = arrangement.sections.map((s) => s.id) as [
      string,
      string,
    ];
    await click(`[data-test-section="${first}"] [data-test-section-pick]`);
    const tools = '[data-test-section-tools]';
    assert
      .dom('[data-test-section-left]')
      .isDisabled('the first cannot go left');

    assert
      .dom(SONG)
      .doesNotIncludeText(
        'Plays',
        'no Plays menu: the block shows its snapshot',
      );
    assert.dom(`${tools} .popup-menu__button`).doesNotExist();
    arrangement.setSnapshot(first, 'snap_2');
    await settled();
    assert
      .dom(`[data-test-section="${first}"] [data-test-section-letter]`)
      .hasText('B', 'the block follows at once');
    assert
      .dom(`[data-test-section="${first}"] [data-test-section-pick]`)
      .hasAttribute('aria-label', /^Section B,/);

    await click('[data-test-section-right]');
    assert.deepEqual(
      arrangement.sections.map((s) => s.id),
      [second, first],
    );
    assert.dom('[data-test-section-right]').isDisabled('now the last');
    await click('[data-test-section-left]');
    assert.deepEqual(
      arrangement.sections.map((s) => s.id),
      [first, second],
    );

    await click('[data-test-section-duplicate]');
    assert.strictEqual(arrangement.sections.length, 3);
    assert.strictEqual(arrangement.sections[1]!.snapshotId, 'snap_2');
    await click('[data-test-section-remove]');
    assert.strictEqual(arrangement.sections.length, 2);
    assert
      .dom(`${tools} button`)
      .doesNotExist('nothing selected after a remove');
  });

  test('select a block, then Play starts the song there', async function (assert) {
    const { snapshots, arrangement, audio } = await open(this.owner);
    snapshots.take();
    snapshots.take();
    await settled();
    await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
    await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
    const [, second] = arrangement.sections.map((s) => s.id) as [
      string,
      string,
    ];
    await click('[data-test-play-song]');
    await click(`[data-test-section="${second}"] [data-test-section-pick]`);
    assert
      .dom(`[data-test-section="${second}"] [data-test-section-pick]`)
      .hasAria('pressed', 'true');
    await audio.boot();
    await settled();
    audio.play();
    await settled();
    assert.strictEqual(
      arrangement.position?.id,
      second,
      'starts at the selected block',
    );
    audio.stop();
    await settled();
  });

  test('the song toggle says what Play does (pressed: the song); Repeat is a toggle', async function (assert) {
    const { snapshots, project } = await open(this.owner);
    snapshots.take();
    await settled();
    await click('[data-test-snapshot-add]');
    assert.dom('[data-test-play-song]').hasAria('pressed', 'false');
    await click('[data-test-play-song]');
    assert.dom('[data-test-play-song]').hasAria('pressed', 'true');
    assert.strictEqual(project.doc.arrangement.mode, 'song');
    await click('[data-test-play-song]');
    assert.strictEqual(project.doc.arrangement.mode, 'loop');
    assert.dom('[data-test-arrangement-repeat]').hasAria('pressed', 'true');
    await click('[data-test-arrangement-repeat]');
    assert.false(project.doc.arrangement.loop);
    assert.dom('[data-test-arrangement-repeat]').hasAria('pressed', 'false');
  });

  test('the playing block is marked and a playhead moves across it by transform alone', async function (assert) {
    const { snapshots, arrangement, audio } = await open(this.owner);
    snapshots.take();
    await settled();
    await click('[data-test-snapshot-add]');
    await click('[data-test-play-song]');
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
    audio.stop();
    await settled();
    assert.dom('[data-test-playhead]').doesNotExist();
  });

  test('deleting a snapshot that blocks use asks in the card first; Delete takes the blocks too, in one undo step', async function (assert) {
    const { snapshots, arrangement, project } = await open(this.owner);
    snapshots.take();
    snapshots.take();
    await settled();
    await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
    await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
    assert.strictEqual(arrangement.sections.length, 2);
    const card = '[data-test-snapshot="snap_2"]';
    const before = size(card);

    await click(`${card} [data-test-menu-button]`);
    await click('[data-test-menu-item="Delete"]');
    assert.dom(`${card} [data-test-snapshot-confirm]`).exists();
    assert.dom('[data-test-snapshot-confirm]').hasText(/Removes 2 sections/);
    assert.deepEqual(size(card), before, 'asked in the card: nothing resizes');
    assert.strictEqual(project.doc.snapshots.length, 2, 'nothing yet');
    await click('[data-test-snapshot-confirm-no]');
    assert.dom('[data-test-snapshot-confirm]').doesNotExist();
    assert.strictEqual(project.doc.snapshots.length, 2, 'kept');

    await click(`${card} [data-test-menu-button]`);
    await click('[data-test-menu-item="Delete"]');
    await click('[data-test-snapshot-confirm-yes]');
    assert.strictEqual(project.doc.snapshots.length, 1);
    assert.strictEqual(arrangement.sections.length, 0, 'the blocks went too');
    project.undo();
    assert.strictEqual(project.doc.snapshots.length, 2);
    assert.strictEqual(arrangement.sections.length, 2, 'both back in one step');

    // one no block uses is deleted with no question
    snapshots.take();
    await settled();
    await click('[data-test-snapshot="snap_3"] [data-test-menu-button]');
    await click('[data-test-menu-item="Delete"]');
    assert.dom('[data-test-snapshot-confirm]').doesNotExist();
    assert.strictEqual(project.doc.snapshots.length, 2);
  });

  test('Quantise is in the settings menu, top right: Bar or Off', async function (assert) {
    const { view } = await open(this.owner);
    assert.strictEqual(view.snapQuantise, 'bar');
    await click('.song__settings [data-test-menu-button]');
    assert.dom('[data-test-menu-item="Bar"]').hasAria('checked', 'true');
    await click('[data-test-menu-item="Off"]');
    assert.strictEqual(view.snapQuantise, 'off');
    await click('.song__settings [data-test-menu-button]');
    assert.dom('[data-test-menu-item="Off"]').hasAria('checked', 'true');
  });

  test('no bare "+" anywhere in the view: every creating action carries a word', async function (assert) {
    const { snapshots } = await open(this.owner);
    snapshots.take();
    snapshots.take('t-snare');
    await settled();
    await click('[data-test-snapshot-add]');
    const bare = findAll(`${SONG} *`).filter(
      (el) => el.children.length === 0 && el.textContent?.trim() === '+',
    );
    assert.strictEqual(bare.length, 0, 'no element whose text is just +');
    for (const button of findAll(`${SONG} button`)) {
      assert.true(
        (button.getAttribute('aria-label') ?? button.textContent ?? '').trim()
          .length > 1,
        `a button has a name: ${button.outerHTML.slice(0, 60)}`,
      );
    }
  });

  test('the view fits 320px wide with no sideways page scroll, with snapshots, sections and tools', async function (assert) {
    const { snapshots, arrangement, view } = await open(this.owner);
    view.phone = true;
    await settled();
    for (let i = 0; i < 4; i++) snapshots.take();
    snapshots.take('t-snare');
    await settled();
    for (let i = 0; i < 12; i++) arrangement.add();
    await settled();
    const song = find(SONG)!;
    const shell = find('[data-test-app-shell]') as HTMLElement;
    const saved = shell.style.cssText;
    shell.style.inlineSize = '320px';
    shell.style.maxInlineSize = '320px';
    await settled();
    assert.true(
      song.scrollWidth <= song.clientWidth,
      `no sideways scroll (${song.scrollWidth} <= ${song.clientWidth})`,
    );
    const limit = song.getBoundingClientRect().right;
    for (const el of findAll(
      `${SONG} .card, ${SONG} .song__song, ${SONG} .song__tools`,
    )) {
      assert.true(
        el.getBoundingClientRect().right <= limit + 0.5,
        'inside the view',
      );
    }
    shell.style.cssText = saved;
  });
});

const WHERE = '[data-test-song-where]';
const MODE = '[data-test-transport] [data-test-play-switch]';

module(
  'Acceptance | Song: the transport’s switch and readout',
  function (hooks) {
    setupApplicationTest(hooks);

    test('one song toggle is in the stage tabs’ bar in every view (not in the transport), with no word on it, and none in the Song view', async function (assert) {
      await visit('/');
      assert.dom('[data-test-play-song]').exists({ count: 1 });
      assert
        .dom('.stage-tabs [data-test-play-song]')
        .exists('in the tabs’ bar');
      assert
        .dom('.stage-tabs .stage-tabs__song')
        .exists('at the right end, beside the tab list, not inside it');
      assert.dom('[data-test-rows-view] [data-test-play-song]').doesNotExist();
      assert
        .dom('[data-test-transport] [data-test-play-song]')
        .doesNotExist('not in the transport');
      assert
        .dom('[data-test-transport] [data-test-transport-song-box]')
        .doesNotExist();
      assert
        .dom('[data-test-transport] [data-test-transport-snapshot-new]')
        .doesNotExist();
      assert.dom('[data-test-play-song]').hasText('', 'no visible word');
      assert.dom('[data-test-play-mode]').doesNotExist('no second button');
      assert.dom(MODE).doesNotExist('no Loop | Song switch');
      await click('[data-test-rows-view-option="song"]');
      assert.dom('[data-test-play-song]').exists({ count: 1 }, 'still there');
      assert.dom(`${SONG} [data-test-play-song]`).doesNotExist();
      await click('[data-test-rows-view-option="signal"]');
      assert.dom('[data-test-play-song]').exists();
    });

    test('the readout: in song mode only (the start section stopped, the section and bar while it plays); the box is one width in every state', async function (assert) {
      const { snapshots, arrangement, audio } = await open(this.owner);
      snapshots.take();
      snapshots.take();
      await settled();
      await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
      await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
      const second = arrangement.sections[1]!;
      await click('[data-test-rows-view-option="sequence"]'); // (the song does not need its view)
      const BOX = '[data-test-transport-song-box]';
      const width = () => size(BOX).width;
      const loopWidth = width();
      assert
        .dom(WHERE)
        .doesNotExist('snapshot mode: a stepper, not the readout');
      await click('[data-test-play-song]');
      assert.strictEqual(width(), loopWidth, 'song mode: the same width');
      assert
        .dom(WHERE)
        .hasText('A', 'Song, stopped: where Play starts (the first)');
      arrangement.pick(second.id);
      await settled();
      assert.dom(WHERE).hasText('B', 'the block clicked');
      await audio.boot();
      await settled();
      audio.play();
      await settled();
      assert.dom(WHERE).hasText('B 1/4', 'playing: section and bar');
      assert.strictEqual(width(), loopWidth, 'the same width');
      assert.strictEqual(
        arrangement.position?.id,
        second.id,
        'the song plays with the Sequence view open',
      );
      await click('[data-test-play-song]');
      assert.dom(WHERE).doesNotExist('back to snapshot mode');
      assert.strictEqual(arrangement.position, null);
      assert.true(audio.playing, 'the pattern plays on');
      assert.strictEqual(width(), loopWidth);
      await click('[data-test-play-song]');
      audio.stop();
      await settled();
      assert.dom(WHERE).hasText('B');
    });

    test('the mode toggle is dimmed and inert until the song has a section (it shows snapshot mode then), and says so in its name', async function (assert) {
      const { snapshots } = await open(this.owner);
      assert.dom('[data-test-play-song]').isDisabled();
      assert
        .dom('[data-test-play-song]')
        .hasAttribute('aria-label', /add a section/);
      assert.dom('[data-test-play-song]').hasAria('pressed', 'false');
      assert.dom('[data-test-play-song]').hasStyle({ opacity: '0.4' });
      const off = find('[data-test-play-song]')!.innerHTML;
      snapshots.take();
      await settled();
      await click('[data-test-snapshot-add]');
      assert.dom('[data-test-play-song]').isNotDisabled();
      assert
        .dom('[data-test-play-song]')
        .hasAttribute('aria-label', /^Snapshot mode/);
      assert.strictEqual(
        find('[data-test-play-song]')!.innerHTML,
        off,
        'the same icon',
      );
      await click('[data-test-play-song]');
      assert
        .dom('[data-test-play-song]')
        .hasAttribute('aria-label', /^Song mode/);
      assert.strictEqual(
        find('[data-test-play-song]')!.innerHTML,
        off,
        'one icon in both states: only the fill changes',
      );
    });

    test('Repeat is a toggle that looks pressed: filled when on, outline when off', async function (assert) {
      const { snapshots } = await open(this.owner);
      snapshots.take();
      await settled();
      await click('[data-test-snapshot-add]');
      const repeat = '[data-test-arrangement-repeat]';
      const fill = () => getComputedStyle(find(repeat)!).backgroundColor;
      assert.dom(repeat).hasAria('pressed', 'true');
      const on = fill();
      await click(repeat);
      assert.dom(repeat).hasAria('pressed', 'false');
      assert.notStrictEqual(fill(), on, 'the fill tells');
      assert
        .dom(repeat)
        .hasAttribute(
          'aria-label',
          /go back to the first section after the last/,
        );
    });
  },
);

module('Acceptance | Song plays through the real UI', function (hooks) {
  setupApplicationTest(hooks);

  test('two sections made with the buttons: Play in Song mode walks A then B, with nothing but the app listening', async function (assert) {
    const audio = this.owner.lookup('service:audio');
    const project = this.owner.lookup('service:project');
    const arrangement = this.owner.lookup('service:arrangement');
    // (no boundaryHook is set: that is how the app runs, and what the first fix missed)
    assert.strictEqual(arrangement.boundaryHook, null);
    await visit('/');
    await audio.boot();
    await audio.runner!.samplesReady();
    await settled();
    project.apply({ type: 'setBpm', bpm: 480 }); // a bar is half a second
    const steps = stepGridKey('steps');
    const stored = () =>
      JSON.stringify(
        project.tracks.find((t) => t.id === 't-kick')?.values.controls[steps]
          ?.value,
      );
    const heard: string[] = [];
    const seq = audio
      .engine!.scope('t-kick')
      .scope('script')
      .transport.get('steps')!;
    audio.engine!.transport.on('step', (event) => {
      if (event.sequence === seq && event.index === 0) {
        heard.push(JSON.stringify([...event.steps]));
      }
    });

    // snapshot A as it is, one step changed through the grid, snapshot B
    await click('[data-test-rows-view-option="song"]');
    await click('[data-test-snapshot-save]');
    await click('[data-test-rows-view-option="sequence"]');
    await click('[data-test-step-grid="steps"] [data-test-step="1"]');
    await click('[data-test-rows-view-option="song"]');
    await click('[data-test-snapshot-save]');
    await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
    await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
    const [one, two] = arrangement.sections;
    assert.deepEqual(
      [one!.snapshotId, two!.snapshotId],
      ['snap_1', 'snap_2'],
      'a section for each card',
    );
    const [a, b] = project.doc.snapshots.map((snap) =>
      JSON.stringify(snap.values['t-kick']?.patterns?.[steps]),
    );
    assert.notStrictEqual(a, b, 'the two snapshots differ in the pattern');
    project.apply({ type: 'setSectionBars', id: one!.id, bars: 2 });
    project.apply({ type: 'setSectionBars', id: two!.id, bars: 2 });
    project.apply({ type: 'setArrangementLoop', loop: false });
    await click('[data-test-play-song]');
    await click(`[data-test-section="${one!.id}"] [data-test-section-pick]`);

    await click('[data-test-transport-play]');
    assert.strictEqual(stored(), a, 'A is in at the start');
    assert.dom('[data-test-song-where]').hasText('A 1/2');
    assert
      .dom('[data-test-song-where-label]')
      .hasText(
        /^Playing section A, bar 1 of 2/,
        'a screen reader can read where it is',
      );
    assert.strictEqual(
      document
        .querySelector('[data-test-song-where], [data-test-song-where-label]')!
        .closest('[aria-live], [role="status"], [role="alert"]'),
      null,
      'the position is not a live region: it changes every bar',
    );
    await audio.engine!.render();
    await settled();
    assert.deepEqual(
      heard
        .slice(0, 4)
        .map((steps) => (steps === a ? 'A' : steps === b ? 'B' : '?')),
      ['A', 'A', 'B', 'B'],
      'what the sequence read, bar by bar',
    );
    assert.strictEqual(arrangement.position?.index, 1, 'the song moved on');
    assert.dom('[data-test-song-where]').hasText('B 2/2');
    assert.strictEqual(stored(), b, 'B is in');
    await click('[data-test-transport-stop]');
  });
});

const CARD = (id: string) => `[data-test-snapshot="${id}"]`;
const PAD = (id: string) => `${CARD(id)} [data-test-snapshot-pad]`;
const TIMELINE = '[data-test-timeline]';

function centre(selector: string | Element): { x: number; y: number } {
  const element = typeof selector === 'string' ? find(selector)! : selector;
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** A pointer: down on an element, move and up anywhere in the document, as a mouse or a finger. */
function pointer(type: 'mouse' | 'touch') {
  const init = (x: number, y: number) => ({
    button: 0,
    isPrimary: true,
    pointerId: 7,
    pointerType: type,
    clientX: x,
    clientY: y,
    bubbles: true,
    cancelable: true,
  });
  return {
    down: (el: string | Element, at = centre(el)) =>
      triggerEvent(el, 'pointerdown', init(at.x, at.y)),
    move: (x: number, y: number) =>
      triggerEvent(document, 'pointermove', init(x, y)),
    up: (x = 0, y = 0) => triggerEvent(document, 'pointerup', init(x, y)),
    cancel: () => triggerEvent(document, 'pointercancel', init(0, 0)),
  };
}

/** A box's place and size within the timeline: what a drag must not change (the view itself may scroll). */
function within(selector: string): string {
  const line = find(TIMELINE)!.getBoundingClientRect();
  const box = find(selector)!.getBoundingClientRect();
  return JSON.stringify([
    box.left - line.left,
    box.top - line.top,
    box.width,
    box.height,
  ]);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

module(
  'Acceptance | Song: dragging snapshots onto the timeline',
  function (hooks) {
    setupApplicationTest(hooks);

    /** Snapshots A, B and C, and the song A, B. */
    async function songAB(owner: Owner) {
      const t = await open(owner);
      t.snapshots.take();
      t.snapshots.take();
      t.snapshots.take();
      await settled();
      await click(`${CARD('snap_1')} [data-test-snapshot-add]`);
      await click(`${CARD('snap_2')} [data-test-snapshot-add]`);
      const ids = () => t.arrangement.sections.map((s) => s.snapshotId);
      return { ...t, ids };
    }

    /** The point on the timeline at a section's fraction across (0 left edge, 1 right edge). */
    function across(id: string, fraction: number): { x: number; y: number } {
      const box = find(`[data-test-section="${id}"]`)!.getBoundingClientRect();
      const line = find(TIMELINE)!.getBoundingClientRect();
      return {
        x: box.left + box.width * fraction,
        y: line.top + line.height / 2,
      };
    }

    test('a card dropped between two sections puts a new section there, selected; the marker and ghost are overlays; one undo step', async function (assert) {
      const { arrangement, project, snapshots, ids } = await songAB(this.owner);
      snapshots.recall('snap_1', 'now');
      const [first, second] = arrangement.sections as readonly {
        id: string;
      }[] as [{ id: string }, { id: string }, ...{ id: string }[]];
      const place = (id: string) => within(`[data-test-section="${id}"]`);
      const before = [first.id, second.id].map(place);
      const size = (selector: string) => {
        const box = find(selector)!.getBoundingClientRect();
        return [box.width, box.height];
      };
      const timeline = size(TIMELINE);
      const mouse = pointer('mouse');
      await mouse.down(PAD('snap_3'));
      const from = centre(PAD('snap_3'));
      await mouse.move(from.x + 20, from.y + 20);
      assert.dom('[data-test-drag-ghost]').exists().hasText('C Snapshot 3');
      assert
        .dom('[data-test-drop-marker]')
        .doesNotExist('not over the timeline');
      const at = across(second.id, 0.1);
      await mouse.move(at.x, at.y);
      assert.dom('[data-test-drop-marker]').exists('the insertion marker');
      assert.strictEqual(
        find('[data-test-drop-marker]')!.getAttribute('style'),
        '--at: 4',
        'after the first four bars',
      );
      assert.dom(TIMELINE).hasAttribute('data-dragging', 'true');
      assert.deepEqual(
        [first.id, second.id].map(place),
        before,
        'the sections have not moved',
      );
      assert.deepEqual(size(TIMELINE), timeline, 'nor has the timeline');
      await mouse.up(at.x, at.y);
      assert.deepEqual(ids(), ['snap_1', 'snap_3', 'snap_2']);
      assert.strictEqual(arrangement.selectedId, arrangement.sections[1]!.id);
      assert.dom('[data-test-drag-ghost]').doesNotExist();
      assert.dom('[data-test-drop-marker]').doesNotExist();
      assert.strictEqual(
        snapshots.currentId,
        'snap_1',
        'a drag does not recall',
      );
      project.undo();
      assert.deepEqual(ids(), ['snap_1', 'snap_2'], 'one undo step');
    });

    test('a card dropped on a section replaces its snapshot (the target is outlined); at the end of the timeline it is appended', async function (assert) {
      const { arrangement, project, ids } = await songAB(this.owner);
      const [first, second] = arrangement.sections as readonly {
        id: string;
      }[] as [{ id: string }, { id: string }, ...{ id: string }[]];
      const mouse = pointer('mouse');
      await mouse.down(PAD('snap_3'));
      const from = centre(PAD('snap_3'));
      await mouse.move(from.x + 20, from.y);
      const on = across(first.id, 0.5);
      await mouse.move(on.x, on.y);
      assert
        .dom(`[data-test-section="${first.id}"]`)
        .hasAttribute('data-drop', 'replace');
      assert
        .dom('[data-test-drop-marker]')
        .doesNotExist('no marker: it replaces');
      await mouse.up(on.x, on.y);
      assert.deepEqual(ids(), ['snap_3', 'snap_2']);
      assert.strictEqual(
        arrangement.sections[0]!.id,
        first.id,
        'the same section',
      );
      project.undo();
      assert.deepEqual(ids(), ['snap_1', 'snap_2'], 'one undo step');

      await mouse.down(PAD('snap_3'));
      await mouse.move(from.x + 20, from.y);
      const line = find(TIMELINE)!.getBoundingClientRect();
      const last = find(
        `[data-test-section="${second.id}"]`,
      )!.getBoundingClientRect();
      const end = {
        x: Math.min(last.right + 20, line.right - 2),
        y: line.top + 20,
      };
      await mouse.move(end.x, end.y);
      assert.dom('[data-test-drop-marker]').exists();
      await mouse.up(end.x, end.y);
      assert.deepEqual(ids(), ['snap_1', 'snap_2', 'snap_3'], 'at the end');
    });

    test('on the empty timeline a drop makes the first section', async function (assert) {
      const { snapshots, arrangement } = await open(this.owner);
      snapshots.take();
      await settled();
      const mouse = pointer('mouse');
      await mouse.down(PAD('snap_1'));
      const from = centre(PAD('snap_1'));
      await mouse.move(from.x + 20, from.y);
      const empty = centre('.song__empty');
      await mouse.move(empty.x, empty.y);
      assert.dom('[data-test-drop-marker]').exists();
      assert.dom('.song__empty').hasAttribute('data-drop', 'ready');
      await mouse.up(empty.x, empty.y);
      assert.strictEqual(arrangement.sections.length, 1);
      assert.strictEqual(arrangement.sections[0]!.snapshotId, 'snap_1');
      assert.strictEqual(arrangement.sections[0]!.bars, 4, 'the default bars');
    });

    test('a drop outside the timeline does nothing; Escape and a cancelled pointer give the drag up', async function (assert) {
      const { arrangement, ids } = await songAB(this.owner);
      const mouse = pointer('mouse');
      const from = centre(PAD('snap_3'));
      await mouse.down(PAD('snap_3'));
      await mouse.move(from.x + 20, from.y);
      await mouse.up(from.x + 20, from.y);
      assert.deepEqual(ids(), ['snap_1', 'snap_2'], 'dropped on the cards');

      const on = across(arrangement.sections[0]!.id, 0.5);
      await mouse.down(PAD('snap_3'));
      await mouse.move(from.x + 20, from.y);
      await mouse.move(on.x, on.y);
      assert.dom('[data-test-drag-ghost]').exists();
      await triggerEvent(document, 'keydown', { key: 'Escape', bubbles: true });
      assert.dom('[data-test-drag-ghost]').doesNotExist('Escape');
      await mouse.up(on.x, on.y);
      assert.deepEqual(ids(), ['snap_1', 'snap_2'], 'nothing dropped');

      await mouse.down(PAD('snap_3'));
      await mouse.move(from.x + 20, from.y);
      await mouse.move(on.x, on.y);
      await mouse.cancel();
      assert.dom('[data-test-drag-ghost]').doesNotExist('pointercancel');
      assert.deepEqual(ids(), ['snap_1', 'snap_2']);
    });

    test('a mouse press that hardly moves is still a click: it recalls the snapshot', async function (assert) {
      const { snapshots } = await songAB(this.owner);
      const mouse = pointer('mouse');
      const from = centre(PAD('snap_3'));
      await mouse.down(PAD('snap_3'));
      await mouse.move(from.x + 2, from.y + 1);
      assert.dom('[data-test-drag-ghost]').doesNotExist('under the slop');
      await mouse.up(from.x + 2, from.y + 1);
      await click(PAD('snap_3'));
      assert.strictEqual(snapshots.currentId, 'snap_3');
    });

    test('a drag that was made does not also recall (its click is swallowed)', async function (assert) {
      const { snapshots, arrangement } = await songAB(this.owner);
      snapshots.recall('snap_1', 'now');
      await settled();
      const mouse = pointer('mouse');
      const from = centre(PAD('snap_3'));
      const on = across(arrangement.sections[0]!.id, 0.5);
      await mouse.down(PAD('snap_3'));
      await mouse.move(from.x + 20, from.y);
      await mouse.move(on.x, on.y);
      await mouse.up(on.x, on.y);
      await triggerEvent(PAD('snap_3'), 'click', { bubbles: true });
      assert.strictEqual(
        snapshots.currentId,
        'snap_1',
        'the click after a drag is ignored',
      );
    });

    test('touch: a long press starts the drag; moving first is a scroll and starts none', async function (assert) {
      const { arrangement, ids } = await songAB(this.owner);
      const touch = pointer('touch');
      const from = centre(PAD('snap_3'));
      await touch.down(PAD('snap_3'));
      await touch.move(from.x + 30, from.y);
      await wait(450);
      assert
        .dom('[data-test-drag-ghost]')
        .doesNotExist('it moved first: a scroll');
      await touch.cancel();

      await touch.down(PAD('snap_3'));
      assert.dom('[data-test-drag-ghost]').doesNotExist('not at once');
      await wait(450);
      assert.dom('[data-test-drag-ghost]').exists('after the long press');
      const on = across(arrangement.sections[1]!.id, 0.9);
      await touch.move(on.x, on.y);
      await touch.up(on.x, on.y);
      assert.deepEqual(
        ids(),
        ['snap_1', 'snap_2', 'snap_3'],
        'dropped after the last',
      );
    });

    test('a track’s snapshot cannot be dragged into the song', async function (assert) {
      const { snapshots } = await open(this.owner);
      snapshots.take();
      const trackSnapshot = snapshots.take('t-kick');
      await settled();
      const mouse = pointer('mouse');
      const from = centre(PAD(trackSnapshot));
      await mouse.down(PAD(trackSnapshot));
      await mouse.move(from.x + 30, from.y);
      assert.dom('[data-test-drag-ghost]').doesNotExist();
      await mouse.up(from.x + 30, from.y);
    });

    test('a section block dragged to a new place moves it, selected, in one undo step', async function (assert) {
      const { arrangement, project, ids } = await songAB(this.owner);
      await click(`${CARD('snap_3')} [data-test-snapshot-add]`);
      assert.deepEqual(ids(), ['snap_1', 'snap_2', 'snap_3']);
      const [first, , third] = arrangement.sections as readonly {
        id: string;
      }[] as [{ id: string }, { id: string }, ...{ id: string }[]];
      const mouse = pointer('mouse');
      const block = `[data-test-section="${first.id}"] [data-test-section-pick]`;
      const from = centre(block);
      await mouse.down(block);
      await mouse.move(from.x + 20, from.y);
      assert.dom('[data-test-drag-ghost]').hasText('A Snapshot 1');
      assert
        .dom(`[data-test-section="${first.id}"]`)
        .hasAttribute('data-moving', 'true');
      const at = across(third!.id, 0.9);
      await mouse.move(at.x, at.y);
      assert.dom('[data-test-drop-marker]').exists();
      assert
        .dom('[data-drop="replace"]')
        .doesNotExist('a section does not replace another');
      await mouse.up(at.x, at.y);
      assert.deepEqual(ids(), ['snap_2', 'snap_3', 'snap_1']);
      assert.strictEqual(arrangement.selectedId, first.id);
      project.undo();
      assert.deepEqual(ids(), ['snap_1', 'snap_2', 'snap_3']);
    });

    test('Add to song puts that card’s snapshot after the selected section, or at the end', async function (assert) {
      const { arrangement, ids } = await songAB(this.owner);
      await click(
        `[data-test-section="${arrangement.sections[0]!.id}"] [data-test-section-pick]`,
      );
      await click(`${CARD('snap_3')} [data-test-snapshot-add]`);
      assert.deepEqual(
        ids(),
        ['snap_1', 'snap_3', 'snap_2'],
        'after the selected one',
      );
      assert.strictEqual(arrangement.selectedId, arrangement.sections[1]!.id);
      await click(`${CARD('snap_1')} [data-test-snapshot-add]`);
      assert.deepEqual(ids(), ['snap_1', 'snap_3', 'snap_1', 'snap_2']);
    });
  },
);

module(
  'Acceptance | Song: a section is an instance of its snapshot',
  function (hooks) {
    setupApplicationTest(hooks);

    test('each block shows its snapshot’s letter, name and picture, and its bars; the name is cut in a fixed box', async function (assert) {
      const { snapshots, arrangement, project } = await open(this.owner);
      snapshots.take();
      snapshots.take();
      await settled();
      await click(`${CARD('snap_1')} [data-test-snapshot-add]`);
      await click(`${CARD('snap_2')} [data-test-snapshot-add]`);
      const [first, second] = arrangement.sections as readonly {
        id: string;
      }[] as [{ id: string }, { id: string }, ...{ id: string }[]];
      const block = (id: string) => `[data-test-section="${id}"]`;
      assert.dom(`${block(first.id)} [data-test-section-letter]`).hasText('A');
      assert
        .dom(`${block(first.id)} [data-test-section-name]`)
        .hasText('Snapshot 1');
      assert
        .dom(`${block(first.id)} [data-test-picture]`)
        .exists('the card’s picture');
      assert
        .dom(`${block(first.id)} [data-test-section-bars]`)
        .hasText('4 bars');
      assert
        .dom(`${block(second.id)} [data-test-section-name]`)
        .hasText('Snapshot 2');
      assert.dom(SONG).doesNotIncludeText('Plays');

      const width = find(block(first.id))!.getBoundingClientRect().width;
      const height = find(
        `${block(first.id)} [data-test-section-pick]`,
      )!.getBoundingClientRect().height;
      snapshots.rename(
        'snap_1',
        'A name far too long to fit inside one block of the timeline',
      );
      await settled();
      const name = find(`${block(first.id)} [data-test-section-name]`)!;
      assert.strictEqual(getComputedStyle(name).textOverflow, 'ellipsis');
      assert.true(name.scrollWidth > name.clientWidth, 'cut off');
      assert.strictEqual(
        find(block(first.id))!.getBoundingClientRect().width,
        width,
        'same width',
      );
      assert.strictEqual(
        find(
          `${block(first.id)} [data-test-section-pick]`,
        )!.getBoundingClientRect().height,
        height,
        'same height',
      );

      project.apply({
        type: 'addSection',
        section: { id: 'sec_gone', snapshotId: 'snap_gone', bars: 2 },
      });
      await settled();
      assert
        .dom(`${block('sec_gone')} [data-test-section-letter]`)
        .hasText('–');
      assert.dom(`${block('sec_gone')} [data-test-picture]`).doesNotExist();
    });
  },
);

const SECTION = (id: string) =>
  `[data-test-section="${id}"] [data-test-section-pick]`;
const TOGGLE = '[data-test-play-song]';

/**
 * Two snapshots (A, B, which differ in one step) and a section of two bars for each, Song on, at 480 bpm (a
 * bar is half a second). Nothing sets `arrangement.boundaryHook`: the app does not.
 *
 * The end of a song is `audio.stopAt(time)`, which waits on the real clock for the audio time to come. These
 * tests run on an OfflineAudioContext, whose clock does not move until `engine.render()` has run every bar
 * line at once, so that wait is real milliseconds of the machine against audio seconds that never pass: a
 * slow render let the timer stop the song (and clear the position) before the test read it. Here `stopAt`
 * only notes the time, as the unit tests of the arrangement do, and the song's end stays where it was asked for.
 */
async function songOfTwo(owner: Owner) {
  const services = await open(owner);
  const { arrangement, project, audio } = services;
  await audio.boot();
  await audio.runner!.samplesReady();
  await settled();
  project.apply({ type: 'setBpm', bpm: 480 });
  await click('[data-test-snapshot-save]');
  await click('[data-test-rows-view-option="sequence"]');
  await click('[data-test-step-grid="steps"] [data-test-step="1"]');
  await click('[data-test-rows-view-option="song"]');
  await click('[data-test-snapshot-save]');
  await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
  await click('[data-test-snapshot="snap_2"] [data-test-snapshot-add]');
  const [one, two] = arrangement.sections;
  project.apply({ type: 'setSectionBars', id: one!.id, bars: 2 });
  project.apply({ type: 'setSectionBars', id: two!.id, bars: 2 });
  project.apply({ type: 'setArrangementLoop', loop: false });
  const stops: number[] = [];
  audio.stopAt = (time) => {
    stops.push(time);
    return () => undefined;
  };
  await click(TOGGLE);
  return { ...services, one: one!.id, two: two!.id, stops };
}

module(
  'Acceptance | Song: cards play a snapshot, blocks play the song',
  function (hooks) {
    setupApplicationTest(hooks);

    test('a card click, stopped, leaves song mode at once', async function (assert) {
      const { arrangement } = await songOfTwo(this.owner);
      assert.dom(TOGGLE).hasAria('pressed', 'true');
      await click(PAD('snap_1'));
      assert.dom(TOGGLE).hasAria('pressed', 'false');
      assert.strictEqual(arrangement.arrangement.mode, 'loop');
    });

    test('while the song plays a card click leaves it only when the recall lands: armed, the song goes on; at the bar line the playhead and readout leave', async function (assert) {
      const { arrangement, audio, snapshots } = await songOfTwo(this.owner);
      await click(SECTION(arrangement.sections[0]!.id));
      await click('[data-test-transport-play]');
      assert.dom('[data-test-song-where]').hasText('A 1/2');
      await click(PAD('snap_2'));
      assert.strictEqual(snapshots.armedId, 'snap_2');
      assert.dom(TOGGLE).hasAria('pressed', 'true', 'armed: still song mode');
      assert.dom('[data-test-playhead]').exists();
      assert.dom('[data-test-song-where]').hasText('A 1/2');
      assert.dom(CARD('snap_2')).hasAttribute('data-state', 'armed');
      await audio.engine!.render();
      await settled();
      assert.strictEqual(snapshots.currentId, 'snap_2');
      assert.dom(TOGGLE).hasAria('pressed', 'false', 'landed: snapshot mode');
      assert.dom('[data-test-playhead]').doesNotExist();
      assert.dom('[data-test-song-where]').doesNotExist('the readout is gone');
      assert.dom('[data-test-snapshot-stepper]').exists('the stepper is there');
      assert.dom('[data-test-snapshot-current-letter]').hasText('B');
      assert.strictEqual(arrangement.position, null);
      assert.true(audio.playing, 'the snapshot loops on');
      await click('[data-test-transport-stop]');
    });

    test('cancelling the armed card before the bar leaves the song running', async function (assert) {
      const { arrangement, audio, snapshots } = await songOfTwo(this.owner);
      await click('[data-test-transport-play]');
      await click(PAD('snap_2'));
      await click(PAD('snap_2'));
      assert.strictEqual(snapshots.armedId, null);
      await audio.engine!.render();
      await settled();
      assert.dom(TOGGLE).hasAria('pressed', 'true');
      assert.strictEqual(arrangement.arrangement.mode, 'song');
      await click('[data-test-transport-stop]');
    });

    test('a digit key leaves song mode, and so does a card for a snapshot the song does not use', async function (assert) {
      const { arrangement, snapshots } = await songOfTwo(this.owner);
      await triggerKeyEvent(document.body, 'keydown', '2');
      assert.strictEqual(snapshots.currentId, 'snap_2');
      assert.dom(TOGGLE).hasAria('pressed', 'false');
      await click(TOGGLE);
      assert.strictEqual(arrangement.arrangement.mode, 'song');
      await click('[data-test-snapshot-save]'); // snap_3: in no section
      assert.strictEqual(arrangement.arrangement.mode, 'song');
      await click(PAD('snap_3'));
      assert.dom(TOGGLE).hasAria('pressed', 'false');
    });

    test('a track snapshot recalled from its card leaves song mode too', async function (assert) {
      const { snapshots } = await songOfTwo(this.owner);
      const id = snapshots.take('t-kick');
      await settled();
      assert.dom(TOGGLE).hasAria('pressed', 'true');
      await click(PAD(id));
      assert.dom(TOGGLE).hasAria('pressed', 'false');
    });

    test('a block click, stopped, is where Play starts; a section added afterwards is not', async function (assert) {
      const { arrangement, audio } = await songOfTwo(this.owner);
      await click(SECTION(arrangement.sections[1]!.id));
      assert.dom('[data-test-song-where]').hasText('B');
      await click('[data-test-snapshot="snap_1"] [data-test-snapshot-add]');
      assert
        .dom('[data-test-song-where]')
        .hasText('B', 'adding does not move it');
      await click('[data-test-transport-play]');
      assert.strictEqual(arrangement.position?.id, arrangement.sections[1]!.id);
      audio.stop();
      await settled();
    });

    test('with no block clicked, Play starts at the first section even after sections were added', async function (assert) {
      const { arrangement, audio } = await songOfTwo(this.owner);
      assert.strictEqual(
        arrangement.selectedId,
        arrangement.sections[1]!.id,
        'the last added is what the tools act on',
      );
      assert.dom('[data-test-song-where]').hasText('A');
      await click('[data-test-transport-play]');
      assert.strictEqual(arrangement.position?.id, arrangement.sections[0]!.id);
      audio.stop();
      await settled();
    });

    test('a block click while the song plays jumps there at the next bar line', async function (assert) {
      const { arrangement, audio, two } = await songOfTwo(this.owner);
      await click('[data-test-transport-play]');
      assert.dom('[data-test-song-where]').hasText('A 1/2');
      await click(SECTION(two));
      assert.dom('[data-test-song-where]').hasText('A 1/2', 'not yet');
      await audio.engine!.render();
      await settled();
      assert.strictEqual(arrangement.position?.id, two);
      assert.dom(TOGGLE).hasAria('pressed', 'true');
      await click('[data-test-transport-stop]');
    });

    test('a block click while the present state loops turns song mode on and joins there at the next bar line', async function (assert) {
      const { arrangement, audio, two } = await songOfTwo(this.owner);
      await click(TOGGLE);
      await click('[data-test-transport-play]');
      assert.dom(TOGGLE).hasAria('pressed', 'false');
      await click(SECTION(two));
      assert.dom(TOGGLE).hasAria('pressed', 'true');
      assert.strictEqual(
        arrangement.position,
        null,
        'it joins at the bar line',
      );
      await audio.engine!.render();
      await settled();
      assert.strictEqual(arrangement.position?.id, two);
      await click('[data-test-transport-stop]');
    });

    test('turning a control while the song plays leaves song mode alone', async function (assert) {
      const { project, audio } = await songOfTwo(this.owner);
      await click('[data-test-transport-play]');
      await click('[data-test-rows-view-option="sequence"]');
      await click('[data-test-step-grid="steps"] [data-test-step="3"]');
      project.apply({
        type: 'setControlValue',
        scope: 't-kick',
        key: CUTOFF,
        value: 400,
      });
      await settled();
      assert.dom(TOGGLE).hasAria('pressed', 'true');
      audio.stop();
      await settled();
    });

    test('the play mode is no undo step: Undo undoes the edit before it, and the mode stays', async function (assert) {
      const { project, arrangement } = await songOfTwo(this.owner);
      await click(TOGGLE); // loop
      await click('[data-test-rows-view-option="sequence"]');
      await click('[data-test-step-grid="steps"] [data-test-step="5"]');
      await click(TOGGLE); // song
      const depth = () =>
        (project as unknown as { past: unknown[] }).past.length;
      const before = depth();
      await click(TOGGLE);
      await click(TOGGLE);
      assert.strictEqual(depth(), before, 'no steps');
      await click('[data-test-undo-button]'); // the step
      assert.strictEqual(arrangement.arrangement.mode, 'song');
      await click('[data-test-redo-button]');
      assert.strictEqual(arrangement.arrangement.mode, 'song');
    });
  },
);

const STEPPER = '[data-test-snapshot-stepper]';
const LETTER = '[data-test-snapshot-current-letter]';
const PREV = '[data-test-snapshot-prev]';
const NEXT = '[data-test-snapshot-next]';
const NEW = '[data-test-transport-snapshot-new]';
const UPDATE = '[data-test-transport-snapshot-update]';
const BEACON = '[data-test-song-beacon]';
const SONG_TAB = '[data-test-rows-view-option="song"]';
const shown = (selector: string) =>
  getComputedStyle(find(selector)!).visibility === 'visible';
const VIOLET = 'rgb(181, 148, 255)';

module('Acceptance | Song: the transport’s snapshot mode', function (hooks) {
  setupApplicationTest(hooks);

  test('the stepper starts empty: – and both arrows disabled; with snapshots but none current, Next is the first', async function (assert) {
    const { snapshots, project } = await open(this.owner);
    assert.dom(LETTER).hasText('–');
    assert.dom(PREV).isDisabled();
    assert.dom(NEXT).isDisabled('no snapshots');
    snapshots.take();
    snapshots.take();
    snapshots.take('t-kick'); // (a track's snapshot is not a step)
    await settled();
    assert.dom(LETTER).hasText('–', 'the current one is a track’s');
    assert.dom(PREV).isDisabled();
    assert.dom(NEXT).isNotDisabled();
    await click(NEXT);
    assert.dom(LETTER).hasText('A');
    assert.strictEqual(project.doc.snapshots.length, 3);
  });

  test('stepping goes through the project snapshots, a card’s recall each time; the ends are disabled', async function (assert) {
    const { snapshots, view } = await open(this.owner);
    for (let i = 0; i < 3; i++) await click('[data-test-snapshot-save]');
    view.phone = false;
    assert.dom(LETTER).hasText('C', 'the last saved is current');
    assert.dom(NEXT).isDisabled('the end: no wrap');
    assert.dom(PREV).isNotDisabled();
    await click(PREV);
    assert.dom(LETTER).hasText('B');
    assert.strictEqual(snapshots.currentId, 'snap_2');
    await click(PREV);
    assert.dom(LETTER).hasText('A');
    assert.dom(PREV).isDisabled('the start: no wrap');
    await click(NEXT);
    assert.dom(LETTER).hasText('B');
    assert
      .dom('[data-test-snapshot-current]')
      .hasAttribute('aria-label', 'Snapshot B, Snapshot 2');
  });

  test('stepping while it plays arms the recall for the bar, as a card does, and steps on from the armed one', async function (assert) {
    const { snapshots, audio } = await open(this.owner);
    for (let i = 0; i < 3; i++) await click('[data-test-snapshot-save]');
    await click(PAD('snap_1'));
    await audio.boot();
    await settled();
    audio.play();
    await settled();
    await click(NEXT);
    assert.strictEqual(snapshots.armedId, 'snap_2');
    assert.strictEqual(snapshots.currentId, 'snap_1', 'not yet');
    await click(NEXT);
    assert.strictEqual(snapshots.armedId, 'snap_3', 'on from the armed one');
    await audio.engine!.render();
    await settled();
    assert.dom(LETTER).hasText('C');
    audio.stop();
    await settled();
  });

  test('stepping, in song mode on, leaves it (a hand recall): the stepper is only there in snapshot mode', async function (assert) {
    await songOfTwo(this.owner);
    assert.dom(STEPPER).doesNotExist();
    await click(TOGGLE);
    assert.dom(STEPPER).exists();
    await click(PREV);
    assert.dom(TOGGLE).hasAria('pressed', 'false');
  });

  test('a mark says changed since, in a place kept for it; the letter does not move', async function (assert) {
    const { project } = await open(this.owner);
    await click('[data-test-snapshot-save]');
    const mark = '[data-test-snapshot-changed]';
    const at = () => find(LETTER)!.getBoundingClientRect().left;
    const before = at();
    assert.false(shown(mark), 'hidden, but there');
    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 400,
    });
    await settled();
    assert.true(shown(mark));
    assert.strictEqual(at(), before);
    assert
      .dom('[data-test-snapshot-current]')
      .hasAttribute('aria-label', /changed since/);
  });

  test('the camera buttons: New snapshot is the Song view’s; Update overwrites the current one, once enabled, as one undo step', async function (assert) {
    const { project, snapshots } = await open(this.owner);
    assert.dom(NEW).isNotDisabled();
    assert.dom(UPDATE).isDisabled('no current snapshot');
    assert.dom(NEW).hasText('', 'icons only');
    await click(NEW);
    assert.strictEqual(project.doc.snapshots.length, 1);
    assert.strictEqual(snapshots.currentId, 'snap_1');
    assert.strictEqual(project.doc.snapshots[0]!.name, 'Snapshot 1');
    assert.dom(UPDATE).isDisabled('nothing has changed');
    project.apply({
      type: 'setControlValue',
      scope: 't-kick',
      key: CUTOFF,
      value: 400,
    });
    await settled();
    assert.dom(UPDATE).isNotDisabled();
    assert.dom(UPDATE).hasAttribute('aria-label', /Update snapshot A/);
    const before = (project as unknown as { past: unknown[] }).past.length;
    await click(UPDATE);
    assert.strictEqual(
      (project as unknown as { past: unknown[] }).past.length,
      before + 1,
      'one step',
    );
    assert.dom(UPDATE).isDisabled('saved: nothing has changed');
    assert.strictEqual(
      project.doc.snapshots[0]!.values['t-kick']?.controls?.[CUTOFF],
      400,
    );
    await click('[data-test-undo-button]');
    assert.notStrictEqual(
      project.doc.snapshots[0]!.values['t-kick']?.controls?.[CUTOFF],
      400,
      'undone',
    );
  });

  test('in song mode both camera buttons are disabled in their places, and the toggle is violet; snapshot mode is not', async function (assert) {
    await songOfTwo(this.owner);
    assert.dom(NEW).isDisabled();
    assert.dom(UPDATE).isDisabled();
    assert.strictEqual(getComputedStyle(find(TOGGLE)!).backgroundColor, VIOLET);
    const spot = size('.song-box__spot');
    const newAt = find(NEW)!.getBoundingClientRect().left;
    await click(TOGGLE);
    assert.dom(NEW).isNotDisabled();
    assert.notStrictEqual(
      getComputedStyle(find(TOGGLE)!).backgroundColor,
      VIOLET,
    );
    assert.deepEqual(size('.song-box__spot'), spot);
    assert.strictEqual(find(NEW)!.getBoundingClientRect().left, newAt);
  });

  test('the Song tab carries a violet beacon whenever song mode is on, in every view; the tab does not change width; its name says so', async function (assert) {
    await songOfTwo(this.owner);
    assert.dom(BEACON).hasAttribute('aria-hidden', 'true');
    const width = size(SONG_TAB).width;
    for (const view of ['sequence', 'signal', 'song']) {
      await click(`[data-test-rows-view-option="${view}"]`);
      assert.true(shown(BEACON), `on in ${view}`);
      assert.strictEqual(
        getComputedStyle(find(BEACON)!).backgroundColor,
        VIOLET,
      );
      assert.strictEqual(size(SONG_TAB).width, width, 'same width');
      assert.dom(SONG_TAB).hasAttribute('aria-label', 'Song, song mode on');
    }
    await click(TOGGLE);
    for (const view of ['sequence', 'signal', 'song']) {
      await click(`[data-test-rows-view-option="${view}"]`);
      assert.false(shown(BEACON), `off in ${view}`);
      assert.strictEqual(size(SONG_TAB).width, width, 'same width');
      assert.dom(SONG_TAB).doesNotHaveAttribute('aria-label');
    }
  });

  test('on the phone the beacon is there and the tab does not change width', async function (assert) {
    const { view } = await songOfTwo(this.owner);
    view.phone = true;
    await settled();
    const shell = find('[data-test-app-shell]') as HTMLElement;
    shell.style.inlineSize = '320px';
    shell.style.maxInlineSize = '320px';
    await settled();
    const on = size(SONG_TAB).width;
    assert.true(shown(BEACON));
    const box = find(BEACON)!.getBoundingClientRect();
    const tab = find(SONG_TAB)!.getBoundingClientRect();
    assert.deepEqual(
      [box.right <= tab.right, box.left >= tab.left],
      [true, true],
      'inside the tab',
    );
    await click(TOGGLE);
    assert.strictEqual(size(SONG_TAB).width, on);
    shell.style.cssText = '';
  });

  test('the playhead and the playing section are violet', async function (assert) {
    const { audio, arrangement } = await songOfTwo(this.owner);
    await click('[data-test-transport-play]');
    const id = arrangement.sections[0]!.id;
    assert.strictEqual(
      getComputedStyle(find(SECTION(id))!).borderColor,
      VIOLET,
    );
    assert.strictEqual(
      getComputedStyle(find('[data-test-section] .section__line')!)
        .borderInlineEndColor,
      VIOLET,
    );
    audio.stop();
    await settled();
  });
});
