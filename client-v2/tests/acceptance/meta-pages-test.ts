import { module, test } from 'qunit';
import {
  click,
  currentURL,
  find,
  findAll,
  settled,
  visit,
} from '@ember/test-helpers';
import { setupApplicationTest } from 'client-v2/tests/helpers';
import { accessibilityProblems } from 'client-v2/tests/helpers/a11y';
import { ABOUT_TEXT, REPO_ISSUES_URL } from 'client-v2/utils/about-text';
import { TUTORIAL_TEXT } from 'client-v2/utils/tutorial-text';
import { META_TEXT } from 'client-v2/help/meta-text';

/** The words of the page as a person reads them (the page's own `main`). */
function pageText(): string {
  return find('[data-test-meta]')?.textContent ?? '';
}

module('Acceptance | About and Tutorial', function (hooks) {
  setupApplicationTest(hooks);

  test('/about renders by itself: no app, no audio engine, no project loaded', async function (assert) {
    await visit('/about');
    assert.strictEqual(currentURL(), '/about');
    assert.dom('[data-test-meta]').exists();
    assert.dom('[data-test-meta-title]').hasText(ABOUT_TEXT.title);
    assert.strictEqual(document.title, `${ABOUT_TEXT.title} | Euclip`);
    assert.dom('[data-test-app-shell]').doesNotExist('the app is not drawn');
    const audio = this.owner.lookup('service:audio');
    assert.false(audio.ready, 'the audio engine has not started');
    assert.dom('main').exists({ count: 1 });
    assert.dom('h1').exists({ count: 1 });
    for (const section of ABOUT_TEXT.sections) {
      assert
        .dom(`[data-test-about-section="${section.id}"] h2`)
        .hasText(section.heading);
    }
  });

  test('/tutorial renders its steps, each with a heading and, where there is one, its script', async function (assert) {
    await visit('/tutorial');
    assert.strictEqual(currentURL(), '/tutorial');
    assert.dom('[data-test-meta-title]').hasText(TUTORIAL_TEXT.title);
    assert.strictEqual(document.title, `${TUTORIAL_TEXT.title} | Euclip`);
    assert.dom('[data-test-app-shell]').doesNotExist();
    assert
      .dom('[data-test-tutorial-step]')
      .exists({ count: TUTORIAL_TEXT.steps.length });
    assert.true(TUTORIAL_TEXT.steps.length >= 6, 'six or more steps');
    assert.true(TUTORIAL_TEXT.steps.length <= 8, 'eight or fewer');
    for (const step of TUTORIAL_TEXT.steps) {
      if (!step.example) continue;
      assert
        .dom(`[data-test-tutorial-step="${step.id}"] pre`)
        .hasText(step.example.code);
    }
    assert.dom('[data-test-tutorial-next]').exists();
  });

  test('the way back, and the links between the pages', async function (assert) {
    await visit('/about');
    await click('[data-test-meta-tutorial]');
    assert.strictEqual(currentURL(), '/tutorial');
    assert.dom('[data-test-meta-tutorial]').hasAria('current', 'page');
    assert.dom('[data-test-meta-about]').doesNotHaveAttribute('aria-current');
    await click('[data-test-meta-about]');
    assert.strictEqual(currentURL(), '/about');

    await click('[data-test-meta-back]');
    assert.strictEqual(currentURL(), '/');
    assert.dom('[data-test-meta]').doesNotExist();
    assert.dom('[data-test-app-shell]').hasAttribute('data-ready', 'true');
    assert.dom('[data-test-track]').exists({ count: 4 });
  });

  test('the Help menu links to both pages, in a new tab', async function (assert) {
    await visit('/');
    this.owner.lookup('service:view').phone = false;
    await click('[data-test-project-menu-button]');
    await click('[data-test-help]');
    for (const [name, text, route] of [
      ['about', META_TEXT.aboutItem, 'about'],
      ['tutorial', META_TEXT.tutorialItem, 'tutorial'],
    ] as const) {
      const link = find(`[data-test-help-${name}]`) as HTMLAnchorElement;
      assert.dom(link).hasText(`${text} ${META_TEXT.newTab}`);
      assert.strictEqual(link.getAttribute('target'), '_blank', name);
      assert.true(link.rel.includes('noopener'), `${name} is noopener`);
      assert.strictEqual(
        this.owner.lookup('service:router').urlFor(route),
        `/${route}`,
      );
    }
    // (the new tab is the browser's: here the page is reached by its address)
    await click('[data-test-help-about]');
    assert.dom('[data-test-project-panel]').doesNotExist('the menu closes');
  });

  test('the accessibility check is clean on both pages', async function (assert) {
    for (const url of ['/about', '/tutorial']) {
      await visit(url);
      assert.deepEqual(accessibilityProblems(), [], url);
      assert.dom('nav[aria-label]').exists({ count: 1 });
      assert.dom('main').exists({ count: 1 });
      for (const pre of document.querySelectorAll('pre')) {
        assert.true(
          pre.hasAttribute('aria-label'),
          'a scrolling example is named',
        );
      }
    }
  });

  test('neither page has an email address or an @ in it', async function (assert) {
    for (const url of ['/about', '/tutorial']) {
      await visit(url);
      const text = pageText();
      assert.false(text.includes('@'), `${url}: no @`);
      assert.false(/mailto:/i.test(find('[data-test-meta]')?.innerHTML ?? ''));
      for (const a of document.querySelectorAll('[data-test-meta] a[href]')) {
        const href = a.getAttribute('href') ?? '';
        assert.false(/^mailto:/i.test(href), href);
        assert.false(href.includes('@'), href);
      }
    }
  });

  test('every outside link goes to the repositories named, and says it opens a new tab', async function (assert) {
    await visit('/about');
    const hrefs = [
      ...document.querySelectorAll<HTMLAnchorElement>(
        '[data-test-meta] a[target="_blank"]',
      ),
    ].map((a) => a.href);
    assert.true(hrefs.includes('https://github.com/jamesstaub/cracked-up'));
    assert.true(hrefs.includes(REPO_ISSUES_URL));
    for (const a of document.querySelectorAll(
      '[data-test-meta] a[target="_blank"]',
    )) {
      assert.true(a.getAttribute('rel')?.includes('noopener'));
      assert.true(a.textContent?.includes(META_TEXT.newTab));
    }
  });
  test('both pages fit 320px wide with no sideways page scroll, in type of 16px and a short line', async function (assert) {
    for (const url of ['/about', '/tutorial']) {
      await visit(url);
      const page = find('[data-test-meta]') as HTMLElement;
      page.style.inlineSize = '320px';
      page.style.maxInlineSize = '320px';
      await settled();
      assert.true(
        page.scrollWidth <= page.clientWidth,
        `${url}: no sideways scroll (${page.scrollWidth} <= ${page.clientWidth})`,
      );
      const limit = page.getBoundingClientRect().right;
      for (const el of findAll('[data-test-meta] h1, h2, p, li, figure')) {
        assert.true(el.getBoundingClientRect().right <= limit + 0.5, url);
      }
      const paragraph = find('.meta__article p') as HTMLElement;
      assert.true(parseFloat(getComputedStyle(paragraph).fontSize) >= 16);
      page.style.cssText = '';
      await settled();
      // (the measure on a wide screen: a line is about 40rem, not the width of the window)
      const wide = (
        find('.meta__article') as HTMLElement
      ).getBoundingClientRect().width;
      assert.true(wide <= 640 + 1, `${url}: a line is at most 40rem (${wide})`);
    }
  });
});
