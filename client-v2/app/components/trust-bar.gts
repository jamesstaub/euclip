import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { modifier } from 'ember-modifier';
import { PROJECT_SCOPE } from 'client-v2/project/schema';
import { TRUST_TEXT } from 'client-v2/project/trust-text';
import type ProjectService from 'client-v2/services/project';
import type ViewService from 'client-v2/services/view';

export interface TrustBarSignature {
  Element: HTMLElement;
}

/**
 * The bar under the project bar while the open project has not been trusted (it came from a file; see
 * ProjectService.trust): what that means, in plain words, and the two things to do. Trusting is one
 * deliberate press with the explanation beside it, no second prompt. Looking first shows the project's
 * script in the footer, read only.
 *
 * It is a labelled group, found by name; it is announced once, when an import puts focus on it (see
 * ProjectMenu), not as a live region.
 */
export default class TrustBar extends Component<TrustBarSignature> {
  @service declare project: ProjectService;
  @service declare view: ViewService;

  text = TRUST_TEXT;

  /** What the import left out of this project's file, while that is the project that is open. */
  get leftOut(): string {
    return this.project.importedId === this.project.currentId
      ? this.project.importNotes.join(' ')
      : '';
  }

  /**
   * Announces the bar once, right after an import: focus moves to it, and a screen reader reads its name and
   * its words. (It is not done for a project that is simply open again, nor while the menu is showing the
   * import's notes.)
   */
  announce = modifier((element: HTMLElement) => {
    if (this.project.announceTrustFor !== this.project.currentId) return;
    this.project.announceTrustFor = undefined;
    element.focus({ preventScroll: true });
  });

  trust = (): void => {
    void this.project.trust();
  };

  read = (): void => {
    this.view.selectTrack(PROJECT_SCOPE);
    this.view.showInScript(PROJECT_SCOPE, 1);
  };

  <template>
    <section
      class="trust-bar"
      aria-labelledby="trust-bar-title"
      aria-describedby="trust-bar-body"
      tabindex="-1"
      data-test-trust-bar
      ...attributes
      {{this.announce}}
    >
      <div class="trust-bar__text">
        <h2
          class="trust-bar__title"
          id="trust-bar-title"
        >{{this.text.title}}</h2>
        <p class="trust-bar__body" id="trust-bar-body">{{this.text.body}}</p>
        {{#if this.leftOut}}
          <p
            class="trust-bar__notes"
            data-test-trust-notes
          >{{this.text.leftOut}}
            {{this.leftOut}}</p>
        {{/if}}
      </div>
      <div class="trust-bar__actions">
        <button
          type="button"
          class="btn btn--solid"
          data-test-trust
          {{on "click" this.trust}}
        >{{this.text.trust}}</button>
        <button
          type="button"
          class="btn btn--quiet"
          data-test-trust-read
          {{on "click" this.read}}
        >{{this.text.read}}</button>
      </div>
    </section>
  </template>
}
