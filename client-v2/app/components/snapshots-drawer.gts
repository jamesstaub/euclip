import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { modifier } from 'ember-modifier';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import { SNAPSHOT_STRINGS as S } from 'client-v2/components/snapshots-strings';
import { PROJECT_SCOPE, type Snapshot } from 'client-v2/project/schema';
import type ProjectService from 'client-v2/services/project';
import type SnapshotsService from 'client-v2/services/snapshots';
import type { PadState } from 'client-v2/services/snapshots';
import type ViewService from 'client-v2/services/view';

/** The name field, shown in place of the pad's name while it is renamed: selected, so typing replaces. */
const focusSelect = modifier<{ Element: HTMLInputElement }>((input) => {
  input.focus();
  input.select();
});

function is(a: string, b: string): boolean {
  return a === b;
}

export interface SnapshotsDrawerSignature {
  Element: HTMLElement;
}

/**
 * The snapshots drawer: under the project bar, over the track rows, opened by the bar's Snapshots
 * button. A fixed height whatever it holds (see styles/snapshots.css): one row of pads that scrolls
 * sideways, then + / Update / Quantise, which stay put. The part to the right of the grid area named
 * `arrangement` is room for the arrangement, which has nothing to show yet.
 */
export default class SnapshotsDrawer extends Component<SnapshotsDrawerSignature> {
  @service declare project: ProjectService;
  @service declare snapshots: SnapshotsService;
  @service declare view: ViewService;

  @tracked menuFor: string | null = null;
  @tracked renaming: string | null = null;

  S = S;

  get pads(): readonly Snapshot[] {
    return this.project.doc.snapshots;
  }

  scopeOf = (snapshot: Snapshot): string => {
    if (snapshot.scope === PROJECT_SCOPE) return S.scopeProject;
    const order = this.project.tracks.findIndex((t) => t.id === snapshot.scope);
    return order < 0 ? S.scopeGone : S.scopeTrack(order + 1);
  };

  stateOf = (snapshot: Snapshot): PadState =>
    this.snapshots.stateOf(snapshot.id);

  markOf = (snapshot: Snapshot): string => {
    switch (this.stateOf(snapshot)) {
      case 'armed':
        return S.markArmed;
      case 'changed':
        return S.markChanged;
      case 'current':
        return S.markCurrent;
      default:
        return '';
    }
  };

  labelOf = (snapshot: Snapshot): string => {
    const state = this.stateOf(snapshot);
    return S.padLabel(
      snapshot.name,
      this.scopeOf(snapshot),
      state === 'armed'
        ? S.stateArmed
        : state === 'changed'
          ? S.stateChanged
          : state === 'current'
            ? S.stateCurrent
            : null,
    );
  };

  /** Update has something to say when the current snapshot has been changed since. */
  get canUpdate(): boolean {
    const id = this.snapshots.currentId;
    return id !== null && this.snapshots.stateOf(id) === 'changed';
  }

  press = (snapshot: Snapshot): void => this.snapshots.press(snapshot.id);

  save = (): void => {
    this.snapshots.take(PROJECT_SCOPE);
  };

  updateCurrent = (): void => {
    const id = this.snapshots.currentId;
    if (id !== null) this.snapshots.update(id);
  };

  setQuantise = (mode: 'bar' | 'off'): void => this.view.setSnapQuantise(mode);

  isRenaming = (id: string): boolean => this.renaming === id;

  isCurrent = (snapshot: Snapshot): boolean => {
    const state = this.stateOf(snapshot);
    return state === 'current' || state === 'changed';
  };

  isMenuOpen = (id: string): boolean => this.menuFor === id;

  setMenuOpen = (id: string, open: boolean): void => {
    this.menuFor = open ? id : this.menuFor === id ? null : this.menuFor;
  };

  itemsFor = (snapshot: Snapshot): MenuItem[] => [
    {
      label: S.rename,
      id: 'rename',
      onSelect: () => (this.renaming = snapshot.id),
    },
    {
      label: S.menuUpdate,
      id: 'update',
      onSelect: () => this.snapshots.update(snapshot.id),
    },
    {
      label: S.remove,
      id: 'delete',
      separated: true,
      onSelect: () => this.snapshots.remove(snapshot.id),
    },
  ];

  commitRename = (snapshot: Snapshot, event: Event): void => {
    if (this.renaming !== snapshot.id) return;
    this.renaming = null;
    this.snapshots.rename(
      snapshot.id,
      (event.target as HTMLInputElement).value,
    );
  };

  onRenameKey = (snapshot: Snapshot, event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commitRename(snapshot, event);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      this.renaming = null;
    }
  };

  <template>
    <section
      class="snapshots"
      aria-label={{S.drawer}}
      data-test-snapshots
      ...attributes
    >
      <div class="snapshots__row">
        <ul
          class="snapshots__pads scroll-x scroll--on-dark scroll--always"
          aria-label={{S.pads}}
        >
          {{#each this.pads key="id" as |snapshot|}}
            <li class="snapshots__slot" data-test-snapshot={{snapshot.id}}>
              {{#if (this.isRenaming snapshot.id)}}
                <input
                  class="snapshots__rename"
                  type="text"
                  aria-label={{S.renameField}}
                  value={{snapshot.name}}
                  data-test-snapshot-rename
                  {{focusSelect}}
                  {{on "keydown" (fn this.onRenameKey snapshot)}}
                  {{on "blur" (fn this.commitRename snapshot)}}
                />
              {{/if}}
              <button
                type="button"
                class="snapshots__pad"
                data-state={{this.stateOf snapshot}}
                aria-label={{this.labelOf snapshot}}
                aria-current={{if (this.isCurrent snapshot) "true"}}
                data-test-snapshot-pad
                {{on "click" (fn this.press snapshot)}}
              >
                <span class="snapshots__name">{{snapshot.name}}</span>
                <span class="snapshots__scope">{{this.scopeOf snapshot}}</span>
                <span
                  class="snapshots__mark"
                  data-test-snapshot-mark
                >{{this.markOf snapshot}}</span>
              </button>
              <PopupMenu
                class="snapshots__menu"
                @label={{S.menuFor snapshot.name}}
                @items={{this.itemsFor snapshot}}
                @open={{this.isMenuOpen snapshot.id}}
                @onOpenChange={{fn this.setMenuOpen snapshot.id}}
                @up={{true}}
              />
            </li>
          {{/each}}
        </ul>

        <div class="snapshots__tools">
          <button
            type="button"
            class="btn"
            aria-label={{S.save}}
            data-test-snapshot-save
            {{on "click" this.save}}
          >{{S.saveShort}}</button>
          <button
            type="button"
            class="btn"
            aria-label={{S.updateLabel}}
            disabled={{if this.canUpdate false true}}
            data-test-snapshot-update
            {{on "click" this.updateCurrent}}
          >{{S.update}}</button>
          <div
            class="snapshots__quantise"
            role="group"
            aria-label={{S.quantiseGroup}}
          >
            <span class="snapshots__quantise-label">{{S.quantise}}</span>
            <button
              type="button"
              class="btn btn--s"
              aria-pressed={{if
                (is this.view.snapQuantise "bar")
                "true"
                "false"
              }}
              data-test-snapshot-quantise="bar"
              {{on "click" (fn this.setQuantise "bar")}}
            >{{S.quantiseBar}}</button>
            <button
              type="button"
              class="btn btn--s"
              aria-pressed={{if
                (is this.view.snapQuantise "off")
                "true"
                "false"
              }}
              data-test-snapshot-quantise="off"
              {{on "click" (fn this.setQuantise "off")}}
            >{{S.quantiseOff}}</button>
          </div>
        </div>
      </div>
      {{! room for the arrangement (sections as blocks, a playhead, Loop / Song): nothing is drawn here yet }}
      <div class="snapshots__arrangement" data-test-arrangement-room></div>
    </section>
  </template>
}
