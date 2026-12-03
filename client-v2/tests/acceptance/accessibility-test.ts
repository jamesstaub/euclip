import { module, test } from 'qunit';
import { click, find, settled, visit } from '@ember/test-helpers';
import { setupApplicationTest } from 'client-v2/tests/helpers';
import { accessibilityProblems } from 'client-v2/tests/helpers/a11y';
import type ViewService from 'client-v2/services/view';
import type { FooterPane } from 'client-v2/services/view';

/** The page as a screen reader would meet it: a problem here is named, so the failure says where to look. */
function assertClean(assert: Assert, where: string): void {
  assert.deepEqual(accessibilityProblems(), [], where);
}

module('Acceptance | Accessibility', function (hooks) {
  setupApplicationTest(hooks);

  async function open(owner: { lookup: (name: 'service:view') => unknown }) {
    await visit('/');
    const view = owner.lookup('service:view') as ViewService;
    view.phone = false;
    return view;
  }

  async function openFooter(view: ViewService, pane: FooterPane) {
    await click('[data-test-track="2"] [data-test-track-select]');
    if (!find('[data-test-footer-body]'))
      await click('[data-test-footer-toggle]');
    view.footerPane = pane;
    await settled();
  }

  test('the default project, on the Sound tab', async function (assert) {
    const view = await open(this.owner);
    await openFooter(view, 'sound');
    assertClean(assert, 'sound');
  });

  test('the Steps tab', async function (assert) {
    const view = await open(this.owner);
    await openFooter(view, 'sequence');
    assertClean(assert, 'steps');
  });

  test('the Signal view', async function (assert) {
    const view = await open(this.owner);
    await click('[data-test-rows-view-option="signal"]');
    assertClean(assert, 'signal');
    await click('[data-test-rows-view-option="sequence"]');
    await openFooter(view, 'sound');
    assertClean(assert, 'sound again');
  });

  test('the Song tab', async function (assert) {
    await open(this.owner);
    await click('[data-test-rows-view-option="song"]');
    assertClean(assert, 'song, no sections');
    await click('[data-test-snapshot-save]');
    await click('[data-test-snapshot-add]');
    assert.dom('[data-test-section]').exists();
    assertClean(assert, 'song, a snapshot and a section');
    await click('[data-test-snapshot-pad]');
    await click('[data-test-section-pick]');
    assertClean(assert, 'song, a section chosen');
  });

  test('the project menu, and the screens inside it', async function (assert) {
    await open(this.owner);
    await click('[data-test-project-menu-button]');
    assertClean(assert, 'project menu');
    await click('[data-test-help]');
    assertClean(assert, 'help menu');
    await click('[data-test-help-back]');
    await click('[data-test-new-project]');
    assertClean(assert, 'new project menu');
  });

  test('help: the tour, the welcome and the script reference', async function (assert) {
    await open(this.owner);
    await click('[data-test-project-menu-button]');
    await click('[data-test-help]');
    await click('[data-test-help-reference]');
    assertClean(assert, 'script reference');
    await click('[data-test-reference-close]');
    await click('[data-test-project-menu-button]');
    await click('[data-test-help]');
    await click('[data-test-help-welcome]');
    assertClean(assert, 'welcome');
    await click('[data-test-dialog-close]');
    await click('[data-test-project-menu-button]');
    await click('[data-test-help]');
    await click('[data-test-help-tour]');
    assertClean(assert, 'tour');
  });

  test('MIDI map mode', async function (assert) {
    const view = await open(this.owner);
    await openFooter(view, 'sound');
    const midi = this.owner.lookup('service:midi') as {
      requestAccess: () => Promise<unknown>;
    };
    midi.requestAccess = () => new Promise(() => {});
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');
    assert.dom('[data-test-midi-map-bar]').exists();
    assertClean(assert, 'map mode, menu open');
    await click('[data-test-midi-map-done]');
    assertClean(assert, 'map mode left');
  });

  test('the phone layout', async function (assert) {
    const view = await open(this.owner);
    view.phone = true;
    await settled();
    assertClean(assert, 'phone, rail');
    await openFooter(view, 'sound');
    assertClean(assert, 'phone, sound sheet');
    view.footerPane = 'sequence';
    await settled();
    assertClean(assert, 'phone, steps sheet');
  });
});
