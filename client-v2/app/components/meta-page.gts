import Component from '@glimmer/component';
import { LinkTo } from '@ember/routing';
import { service } from '@ember/service';
import { pageTitle } from 'ember-page-title';
import { META_TEXT } from 'client-v2/help/meta-text';
import type RouterService from '@ember/routing/router-service';

export interface MetaPageSignature {
  Element: HTMLDivElement;
  Args: {
    /** the page's name, for the title of the browser tab */
    title: string;
  };
  Blocks: { default: [] };
}

/**
 * The frame of the pages around the app (About, Tutorial): a bar with the way back to the app and the
 * other pages, and a main region holding one article. It scrolls by itself (the app's body does not).
 */
export default class MetaPage extends Component<MetaPageSignature> {
  @service declare router: RouterService;

  text = META_TEXT;

  /** `aria-current="page"` on the link of the page that is open */
  current = (route: string): 'page' | undefined =>
    this.router.currentRouteName === route ? 'page' : undefined;

  <template>
    {{pageTitle @title}}
    <div class="meta" data-test-meta ...attributes>
      <header class="meta__bar">
        <nav class="meta__nav" aria-label={{this.text.navLabel}}>
          <LinkTo @route="index" class="meta__link" data-test-meta-back>
            <span aria-hidden="true">←</span>
            {{this.text.backToApp}}
          </LinkTo>
          <ul class="meta__pages" aria-label={{this.text.pagesLabel}}>
            <li>
              <LinkTo
                @route="about"
                class="meta__link"
                aria-current={{this.current "about"}}
                data-test-meta-about
              >{{this.text.about}}</LinkTo>
            </li>
            <li>
              <LinkTo
                @route="tutorial"
                class="meta__link"
                aria-current={{this.current "tutorial"}}
                data-test-meta-tutorial
              >{{this.text.tutorial}}</LinkTo>
            </li>
          </ul>
        </nav>
      </header>
      <main class="meta__main" id="meta-main">
        <article class="meta__article">
          {{yield}}
        </article>
      </main>
    </div>
  </template>
}
