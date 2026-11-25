import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import { modifier } from 'ember-modifier';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import SnapshotPicture from 'client-v2/components/snapshot-picture';
import { SNAPSHOT_STRINGS as S } from 'client-v2/components/snapshots-strings';
import dragSource from 'client-v2/modifiers/drag-source';
import { PROJECT_SCOPE, type Snapshot } from 'client-v2/project/schema';
import { snapshotLetter } from 'client-v2/project/snapshot-picture';
import type ArrangementService from 'client-v2/services/arrangement';
import { snapshotTarget } from 'client-v2/midi/mapping';
import type MidiMapService from 'client-v2/services/midi-map';
import type ProjectService from 'client-v2/services/project';
import type SnapshotsService from 'client-v2/services/snapshots';
import type SongDragService from 'client-v2/services/song-drag';

/** The name field, shown in place of the card's name while it is renamed: selected, so typing replaces. */
const focusSelect = modifier<{ Element: HTMLInputElement }>((input) => {
  input.focus();
  input.select();
});

export interface SnapshotCardSignature {
  Element: HTMLLIElement;
  Args: { snapshot: Snapshot };
}

/**
 * One snapshot of the Song view's grid: its letter (a track's snapshot: the track's number) large, a
 * picture of what it holds, its name and its state. Pressing it recalls it; dragging it (a project
 * snapshot) onto the song's timeline puts it in the song. Below: Add to song (project
 * snapshots), Update (only while it is the current one and has changed; its place is kept), and a menu.
 * The card is the same size whatever it shows.
 */
export default class SnapshotCard extends Component<SnapshotCardSignature> {
  @service declare project: ProjectService;
  @service declare snapshots: SnapshotsService;
  @service declare arrangement: ArrangementService;
  @service('song-drag') declare songDrag: SongDragService;
  @service('midi-map') declare midiMap: MidiMapService;

  @tracked menuOpen = false;
  @tracked renaming = false;
  /** the deletion waits for an answer (sections stand on the snapshot) */
  @tracked confirming = false;

  S = S;

  get snapshot(): Snapshot {
    return this.args.snapshot;
  }

  get isProject(): boolean {
    return this.snapshot.scope === PROJECT_SCOPE;
  }

  /** the track's place in the list, from 1; 0 when the track is gone */
  get trackOrder(): number {
    return (
      this.project.tracks.findIndex((t) => t.id === this.snapshot.scope) + 1
    );
  }

  get letter(): string {
    if (this.isProject) return snapshotLetter(this.snapshot.id);
    return this.trackOrder > 0
      ? S.letterOfTrack(this.trackOrder)
      : S.letterOfGone;
  }

  get what(): string {
    if (this.isProject) return S.whatProject(this.letter);
    return this.trackOrder > 0 ? S.whatTrack(this.trackOrder) : S.whatGone;
  }

  get state() {
    return this.snapshots.stateOf(this.snapshot.id);
  }

  get mark(): string {
    switch (this.state) {
      case 'armed':
        return S.markArmed;
      case 'changed':
        return S.markChanged;
      case 'current':
        return S.markCurrent;
      default:
        return '';
    }
  }

  get label(): string {
    const state = this.state;
    return S.cardLabel(
      this.what,
      this.snapshot.name,
      state === 'armed'
        ? S.stateArmed
        : state === 'changed'
          ? S.stateChanged
          : state === 'current'
            ? S.stateCurrent
            : null,
    );
  }

  get isCurrent(): boolean {
    return this.state === 'current' || this.state === 'changed';
  }

  get canUpdate(): boolean {
    return this.state === 'changed';
  }

  press = (): void => this.snapshots.press(this.snapshot.id);

  update = (): void => this.snapshots.update(this.snapshot.id);

  /** A section for this snapshot after the selected one (at the end when none is), selected: the way that needs no dragging. */
  addToSong = (): void => {
    this.arrangement.add(this.snapshot.id);
  };

  /** What dragging this card carries to the timeline; nothing for a track's snapshot (only the project's go in the song). */
  get dragWhat() {
    return this.isProject
      ? {
          source: { kind: 'snapshot' as const, snapshotId: this.snapshot.id },
          letter: this.letter,
          name: this.snapshot.name,
        }
      : null;
  }

  startRename = (): void => {
    this.renaming = true;
  };

  setMenuOpen = (open: boolean): void => {
    this.menuOpen = open;
  };

  get items(): MenuItem[] {
    return [
      {
        label: S.rename,
        id: 'rename',
        onSelect: this.startRename,
      },
      {
        label: S.menuUpdate,
        id: 'update',
        onSelect: this.update,
      },
      {
        label: S.remove,
        id: 'delete',
        separated: true,
        onSelect: this.askDelete,
      },
      ...this.midiMap.menuItems(this.midiTarget),
    ];
  }

  get midiTarget(): string {
    return snapshotTarget(this.snapshot.id);
  }

  /** Deleting asks first, in the card, when sections stand on the snapshot; otherwise it is one undo step away. */
  askDelete = (): void => {
    if (this.snapshots.sectionsUsing(this.snapshot.id) > 0) {
      this.confirming = true;
    } else {
      this.snapshots.remove(this.snapshot.id);
    }
  };

  get usedText(): string {
    return S.deleteUsed(this.snapshots.sectionsUsing(this.snapshot.id));
  }

  get askLabel(): string {
    return S.deleteAsk(
      this.snapshot.name,
      this.snapshots.sectionsUsing(this.snapshot.id),
    );
  }

  confirmDelete = (): void => {
    this.confirming = false;
    this.snapshots.remove(this.snapshot.id);
  };

  keep = (): void => {
    this.confirming = false;
  };

  onConfirmKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.confirming = false;
    }
  };

  commitRename = (event: Event): void => {
    if (!this.renaming) return;
    this.renaming = false;
    this.snapshots.rename(
      this.snapshot.id,
      (event.target as HTMLInputElement).value,
    );
  };

  onRenameKey = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commitRename(event);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      this.renaming = false;
    }
  };

  <template>
    <li
      class="card"
      data-state={{this.state}}
      data-scope={{if this.isProject "project" "track"}}
      data-midi-learning={{if (this.midiMap.isLearning this.midiTarget) "true"}}
      data-midi-target={{this.midiTarget}}
      data-test-snapshot={{this.snapshot.id}}
      ...attributes
    >
      <button
        type="button"
        class="card__press"
        aria-label={{this.label}}
        aria-current={{if this.isCurrent "true"}}
        data-test-snapshot-pad
        {{dragSource this.songDrag this.dragWhat}}
        {{on "click" this.press}}
      >
        <span
          class="card__letter"
          data-test-snapshot-letter
        >{{this.letter}}</span>
        <span class="card__mark" data-test-snapshot-mark>{{this.mark}}</span>
        <SnapshotPicture @snapshot={{this.snapshot}} class="card__picture" />
        <span
          class="card__name"
          data-test-snapshot-name
        >{{this.snapshot.name}}</span>
      </button>
      {{#if this.renaming}}
        <input
          class="card__rename"
          type="text"
          aria-label={{S.renameField}}
          value={{this.snapshot.name}}
          data-test-snapshot-rename
          {{focusSelect}}
          {{on "keydown" this.onRenameKey}}
          {{on "blur" this.commitRename}}
        />
      {{/if}}
      <div class="card__actions">
        {{#if this.isProject}}
          <button
            type="button"
            class="btn btn--s card__add"
            aria-label={{S.addToSongLabel this.snapshot.name}}
            data-test-snapshot-add
            {{on "click" this.addToSong}}
          >{{S.addToSong}}</button>
        {{/if}}
        <span class="card__update-slot">
          {{#if this.canUpdate}}
            <button
              type="button"
              class="btn btn--s card__update"
              aria-label={{S.updateLabel this.snapshot.name}}
              data-test-snapshot-update
              {{on "click" this.update}}
            >{{S.update}}</button>
          {{/if}}
        </span>
        <PopupMenu
          class="card__menu"
          @label={{S.menuFor this.snapshot.name}}
          @items={{this.items}}
          @open={{this.menuOpen}}
          @onOpenChange={{this.setMenuOpen}}
          @up={{true}}
        />
      </div>
      {{#if this.confirming}}
        {{! the question is asked in the card itself: no window, nothing moves }}
        {{! template-lint-disable no-invalid-interactive }}
        <div
          class="card__confirm"
          role="group"
          aria-label={{this.askLabel}}
          data-test-snapshot-confirm
          {{on "keydown" this.onConfirmKey}}
        >
          <span class="card__confirm-text">{{this.usedText}}</span>
          <button
            type="button"
            class="btn btn--s"
            data-test-snapshot-confirm-yes
            {{on "click" this.confirmDelete}}
          >{{S.deleteConfirm}}</button>
          <button
            type="button"
            class="btn btn--s"
            data-test-snapshot-confirm-no
            {{on "click" this.keep}}
          >{{S.deleteCancel}}</button>
        </div>
      {{/if}}
    </li>
  </template>
}
