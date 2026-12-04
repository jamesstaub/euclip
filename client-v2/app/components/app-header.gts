import { NEW_RECORDING_LABEL } from 'client-v2/audio/recording/strings';
import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { get } from '@ember/helper';
import { service } from '@ember/service';
import onOutside from 'client-v2/modifiers/on-outside';
import Icon from 'client-v2/components/icon';
import ProjectMenu from 'client-v2/components/project-menu';
import Transport from 'client-v2/components/transport';
import TrustBar from 'client-v2/components/trust-bar';
import { PRESET_GROUP_TITLES, PRESETS_TEXT } from 'client-v2/help/presets-text';
import { presetGroups } from 'client-v2/project/presets';
import type ProjectService from 'client-v2/services/project';
import type ViewService from 'client-v2/services/view';

export interface AppHeaderSignature {
  Element: HTMLElement;
  Args: {
    projectName: string;
    sidebarOpen: boolean;
    /** the id of the sidebar element, for aria-controls */
    sidebarId: string;
    onToggleSidebar: () => void;
    onNewTrack: () => void;
    /** a preset chosen in the New menu */
    onNewPreset?: (id: string) => void;
    onUndo: () => void;
    onRedo: () => void;
  };
}

/**
 * Header region: the app bar (logo and the project menu) over the project bar. The project bar holds the
 * transport, as in v1. (What the stage shows is chosen by the tabs at its top: see stage-tabs.) New Track adds a sampler track; the arrow beside it offers the other kinds.
 */
export default class AppHeader extends Component<AppHeaderSignature> {
  @service declare view: ViewService;
  @service declare project: ProjectService;

  @tracked kindsOpen = false;

  toggleKinds = (): void => {
    this.kindsOpen = !this.kindsOpen;
  };

  closeKinds = (): void => {
    this.kindsOpen = false;
  };

  groups = presetGroups();
  titles = PRESET_GROUP_TITLES;
  text = PRESETS_TEXT;

  addPreset = (event: Event): void => {
    const id = (event.currentTarget as HTMLElement).dataset['preset'];
    this.kindsOpen = false;
    if (id) this.args.onNewPreset?.(id);
  };

  /** Esc closes the menu and returns to its button; the arrows go between the items. */
  onKindsKey = (event: KeyboardEvent): void => {
    if (!this.kindsOpen) return;
    const root = event.currentTarget as HTMLElement;
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.kindsOpen = false;
      root.querySelector<HTMLElement>('[data-test-new-track-kinds]')?.focus();
      return;
    }
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const items = [
      ...root.querySelectorAll<HTMLElement>(
        '.project-bar__kinds [role="menuitem"]',
      ),
    ];
    if (items.length === 0) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next = 0;
    if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown')
      next = at < 0 ? 0 : (at + 1) % items.length;
    else if (event.key === 'ArrowUp')
      next = at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length;
    items[next]!.focus();
  };

  <template>
    <header class="app-header" data-test-app-header ...attributes>
      <nav class="app-nav" aria-label="Site">
        <span class="app-nav__logo">
          <img src="/icons/logo.svg" alt="Euclip" width="180" height="37" />
        </span>
        <ProjectMenu @onUndo={{@onUndo}} @onRedo={{@onRedo}} />
      </nav>

      <div class="project-bar">
        <div class="project-bar__left">
          <button
            type="button"
            class="btn project-bar__toggle"
            aria-label="Sounds"
            aria-expanded={{if @sidebarOpen "true" "false"}}
            aria-controls={{@sidebarId}}
            aria-pressed={{if @sidebarOpen "true" "false"}}
            data-test-sidebar-toggle
            {{on "click" @onToggleSidebar}}
          >
            <Icon @name="sound" />
            <span class="project-bar__toggle-label">Sounds</span>
            {{! a take was saved while this was closed: a quiet mark, the same size on or off }}
            <span
              class="project-bar__mark"
              data-on={{if this.view.newRecording "true" "false"}}
              data-test-new-recording
            >{{#if this.view.newRecording}}<span
                  class="sr-only"
                >{{NEW_RECORDING_LABEL}}</span>{{/if}}</span>
          </button>
        </div>

        {{! the project's name is not drawn in the bar; it stays the page's heading for assistive tech }}
        <h1 class="sr-only" data-test-project-title>{{@projectName}}</h1>

        <Transport class="project-bar__transport" />

        <div class="project-bar__actions">
          {{! on the phone these two are the first items of the project menu: the bar has no room }}
          <button
            type="button"
            class="btn btn--s project-bar__history"
            aria-label="Undo"
            disabled={{if this.project.canUndo false true}}
            data-test-undo-button
            {{on "click" @onUndo}}
          >
            <Icon @name="undo" />
          </button>
          <button
            type="button"
            class="btn btn--s project-bar__history"
            aria-label="Redo"
            disabled={{if this.project.canRedo false true}}
            data-test-redo-button
            {{on "click" @onRedo}}
          >
            <Icon @name="redo" />
          </button>
          {{! template-lint-disable no-invalid-interactive }}
          <div
            class="project-bar__new"
            {{onOutside this.closeKinds}}
            {{on "keydown" this.onKindsKey}}
          >
            <button
              type="button"
              class="btn project-bar__new-default"
              data-test-new-track
              {{on "click" @onNewTrack}}
            >New Track</button>
            <button
              type="button"
              class="btn"
              aria-label={{this.text.openLabel}}
              aria-haspopup="menu"
              aria-expanded={{if this.kindsOpen "true" "false"}}
              data-test-new-track-kinds
              {{on "click" this.toggleKinds}}
            >
              <span class="project-bar__kinds-label">New</span>
              <Icon @name="play" class="icon--s icon--down" />
            </button>
            {{#if this.kindsOpen}}
              <div
                class="menu project-bar__kinds"
                role="menu"
                aria-label={{this.text.menuLabel}}
                data-test-new-menu
              >
                {{#each this.groups as |entry|}}
                  <div
                    role="group"
                    aria-labelledby="new-group-{{entry.group}}"
                    data-test-new-group={{entry.group}}
                  >
                    <div
                      class="menu__heading"
                      id="new-group-{{entry.group}}"
                      role="presentation"
                    >{{get this.titles entry.group}}</div>
                    {{#each entry.presets as |preset|}}
                      <button
                        type="button"
                        class="menu__item preset-item"
                        role="menuitem"
                        data-preset={{preset.id}}
                        data-test-new-preset={{preset.id}}
                        {{on "click" this.addPreset}}
                      >
                        <span class="preset-item__name">{{preset.name}}</span>
                        <span
                          class="menu__hint preset-item__description"
                        >{{preset.description}}</span>
                      </button>
                    {{/each}}
                  </div>
                {{/each}}
              </div>
            {{/if}}
          </div>
        </div>
      </div>

      {{#unless this.project.trusted}}
        <TrustBar />
      {{/unless}}
    </header>
  </template>
}
