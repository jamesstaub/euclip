import { NEW_RECORDING_LABEL } from 'client-v2/audio/recording/strings';
import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import onOutside from 'client-v2/modifiers/on-outside';
import Icon from 'client-v2/components/icon';
import ProjectMenu from 'client-v2/components/project-menu';
import Transport from 'client-v2/components/transport';
import type ProjectService from 'client-v2/services/project';
import type ViewService from 'client-v2/services/view';

function is(a: string, b: string): boolean {
  return a === b;
}

export interface AppHeaderSignature {
  Element: HTMLElement;
  Args: {
    projectName: string;
    sidebarOpen: boolean;
    /** the id of the sidebar element, for aria-controls */
    sidebarId: string;
    onToggleSidebar: () => void;
    onNewTrack: () => void;
    /** the other kind of track in the New Track menu: a loop played slice by slice */
    onNewSlicedLoop?: () => void;
    onNewSynth?: () => void;
    onUndo: () => void;
    onRedo: () => void;
  };
}

/**
 * Header region: the app bar (logo and the project menu) over the project bar. The project bar holds the
 * transport, as in v1. Seq / Signal / Song chooses what the stage shows. New Track adds a sampler track; the arrow beside it offers the other kinds.
 */
export default class AppHeader extends Component<AppHeaderSignature> {
  @service declare view: ViewService;
  @service declare project: ProjectService;

  @tracked kindsOpen = false;

  showSteps = (): void => this.view.setRowsView('steps');
  showChains = (): void => this.view.setRowsView('chain');
  showSong = (): void => this.view.setRowsView('song');

  toggleKinds = (): void => {
    this.kindsOpen = !this.kindsOpen;
  };

  closeKinds = (): void => {
    this.kindsOpen = false;
  };

  addSampler = (): void => {
    this.kindsOpen = false;
    this.args.onNewTrack();
  };

  addSlicedLoop = (): void => {
    this.kindsOpen = false;
    this.args.onNewSlicedLoop?.();
  };

  addSynth = (): void => {
    this.kindsOpen = false;
    this.args.onNewSynth?.();
  };

  onKindsKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.kindsOpen) {
      event.stopPropagation();
      this.kindsOpen = false;
    }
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

          {{! one choice for the whole stage: every track row's steps, every row's signal chain, or the song }}
          <div
            class="project-bar__view"
            role="group"
            aria-label="What the stage shows"
            data-test-rows-view
          >
            <button
              type="button"
              class="project-bar__view-option"
              aria-label="Show steps"
              aria-pressed={{if (is this.view.rowsView "steps") "true" "false"}}
              data-test-rows-view-option="seq"
              {{on "click" this.showSteps}}
            >Seq</button>
            <button
              type="button"
              class="project-bar__view-option"
              aria-label="Show signal chains"
              aria-pressed={{if (is this.view.rowsView "chain") "true" "false"}}
              data-test-rows-view-option="signal"
              {{on "click" this.showChains}}
            >Signal</button>
            <button
              type="button"
              class="project-bar__view-option"
              aria-label="Show the song"
              aria-pressed={{if (is this.view.rowsView "song") "true" "false"}}
              data-test-rows-view-option="song"
              {{on "click" this.showSong}}
            >Song</button>
          </div>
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
              aria-label="Choose a kind of track"
              aria-haspopup="menu"
              aria-expanded={{if this.kindsOpen "true" "false"}}
              data-test-new-track-kinds
              {{on "click" this.toggleKinds}}
            >
              <span class="project-bar__kinds-label">New</span>
              <Icon @name="play" class="icon--s icon--down" />
            </button>
            {{#if this.kindsOpen}}
              <ul
                class="menu project-bar__kinds"
                role="menu"
                aria-label="Kinds of track"
              >
                <li role="none">
                  <button
                    type="button"
                    class="menu__item"
                    role="menuitem"
                    data-test-new-sampler
                    {{on "click" this.addSampler}}
                  >Sampler</button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    class="menu__item"
                    role="menuitem"
                    data-test-new-sliced-loop
                    {{on "click" this.addSlicedLoop}}
                  >Sliced loop</button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    class="menu__item"
                    role="menuitem"
                    data-test-new-synth
                    {{on "click" this.addSynth}}
                  >Synth</button>
                </li>
              </ul>
            {{/if}}
          </div>
        </div>
      </div>
    </header>
  </template>
}
