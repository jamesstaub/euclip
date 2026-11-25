import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import Icon, { type IconName } from 'client-v2/components/icon';
import SongBox from 'client-v2/components/song-box';
import type ArrangementService from 'client-v2/services/arrangement';
import type ViewService from 'client-v2/services/view';

type StageView = ViewService['rowsView'];

/** The stage's three views, each with its word and its icon (the song's is the song toggle's). */
const VIEWS: readonly {
  view: StageView;
  label: string;
  icon: IconName;
  test: string;
  /** the chain's artwork is a wide band in a square box: it is drawn larger to read at the others' size */
  wide?: boolean;
}[] = [
  { view: 'steps', label: 'Sequence', icon: 'squares', test: 'sequence' },
  { view: 'chain', label: 'Signal', icon: 'chain', test: 'signal', wide: true },
  { view: 'song', label: 'Song', icon: 'playSong', test: 'song' },
];

/** Words of the tabs that are not their labels. */
export const STAGE_STRINGS = { songModeOn: ', song mode on' } as const;

/** The id of the stage (the track list or the song view), which the tabs control. */
export const STAGE_ID = 'stage';

export interface StageTabsSignature {
  Element: HTMLDivElement;
}

/**
 * Tabs at the top of the stage: what it shows. Sequence is every track row's steps, Signal every row's
 * signal chain, Song the song view in place of the rows. One choice for the whole stage; nothing to undo.
 * Tabs in the ARIA sense: one tab stop, the arrow keys (and Home / End) move between them and choose. The
 * bar also holds the song box at its right end (components/song-box.gts), outside the tab list.
 */
export default class StageTabs extends Component<StageTabsSignature> {
  @service declare view: ViewService;
  @service declare arrangement: ArrangementService;

  views = VIEWS;

  isChosen = (view: StageView): boolean => this.view.rowsView === view;

  /** The Song tab carries a beacon whenever song mode is on (in every view); its name says so. */
  beaconOn = (view: StageView): boolean =>
    view === 'song' && this.arrangement.wantsSong();

  nameOf = (entry: { view: StageView; label: string }): string | undefined =>
    this.beaconOn(entry.view)
      ? `${entry.label}${STAGE_STRINGS.songModeOn}`
      : undefined;

  isSongTab = (view: StageView): boolean => view === 'song';

  choose = (view: StageView): void => this.view.setRowsView(view);

  onKey = (event: KeyboardEvent): void => {
    const at = VIEWS.findIndex((entry) => entry.view === this.view.rowsView);
    const step: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      Home: 0,
      End: VIEWS.length - 1,
    };
    const to = step[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = VIEWS[(to + VIEWS.length) % VIEWS.length]!;
    this.view.setRowsView(next.view);
    const tabs = (
      event.currentTarget as HTMLElement
    ).querySelectorAll<HTMLElement>('[role="tab"]');
    tabs[VIEWS.indexOf(next)]?.focus();
  };

  <template>
    {{! (a tab's icon is a span with aria-hidden: there is nothing semantic inside the tab) }}
    {{! template-lint-disable no-invalid-interactive require-presentational-children }}
    <div class="stage-tabs" ...attributes>
      <div
        class="stage-tabs__list"
        role="tablist"
        aria-label="What the stage shows"
        data-test-rows-view
        {{on "keydown" this.onKey}}
      >
        {{#each this.views as |entry|}}
          <button
            type="button"
            class="stage-tab"
            role="tab"
            aria-selected={{if (this.isChosen entry.view) "true" "false"}}
            aria-controls={{STAGE_ID}}
            aria-label={{this.nameOf entry}}
            tabindex={{if (this.isChosen entry.view) "0" "-1"}}
            data-test-rows-view-option={{entry.test}}
            {{on "click" (fn this.choose entry.view)}}
          >
            <Icon
              @name={{entry.icon}}
              class={{if entry.wide "stage-tab__icon--wide"}}
            />
            <span>{{entry.label}}</span>
            {{#if (this.isSongTab entry.view)}}
              {{! always there (hidden when song mode is off), so the tab never changes width }}
              <span
                class="stage-tab__beacon"
                aria-hidden="true"
                data-on={{if (this.beaconOn entry.view) "true" "false"}}
                data-test-song-beacon
              ></span>
            {{/if}}
          </button>
        {{/each}}
      </div>
      {{! the song box: the mode toggle, where the song is, the snapshot buttons }}
      <SongBox class="stage-tabs__song" />
    </div>
  </template>
}
