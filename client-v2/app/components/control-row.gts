import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import NumberEntry from 'client-v2/components/ui/number-entry';
import PopupMenu, { type MenuItem } from 'client-v2/components/ui/popup-menu';
import type { ControlView, StepGridView } from 'client-v2/audio/runner';
import { formatWithUnit, GLIDE_MAPPING } from 'client-v2/controls/modes';
import LaneButton from 'client-v2/components/lane-button';
import {
  controlWidget,
  stepGridWidget,
  type ControlEntry,
} from 'client-v2/controls/registry';
import { glideBlockedItems, unitMenuItems } from 'client-v2/controls/unit-menu';
import { domainOf, mappingOf, storedOf } from 'client-v2/controls/view';
import intoView from 'client-v2/modifiers/into-view';
import onEscape from 'client-v2/modifiers/on-escape';
import onOutside from 'client-v2/modifiers/on-outside';
import { controlTarget } from 'client-v2/midi/mapping';
import type AudioService from 'client-v2/services/audio';
import type MidiMapService from 'client-v2/services/midi-map';
import type ViewService from 'client-v2/services/view';

const Grid = stepGridWidget().component;

/** Why a synced control says it is held: the note length is more than the parameter can hold at this tempo. */
const CLAMPED_TITLE =
  'This note length is outside what the parameter can hold at this tempo: it is held at the end of its range';

export interface ControlRowSignature {
  Element: HTMLLIElement;
  Args: {
    scopeId: string;
    control: ControlView;
    /**
     * It is one of the source's controls: it has no lane button; its lane is shown over the source's
     * editor, one at a time (`ViewService.sourceLane`), by the editor's lane switch, and touching the row
     * makes its lane the one shown there.
     */
    sourceLane?: boolean;
    /**
     * Drawn as a dial cell (label over a knob, its number under it) in a grid of them, as the synth editor
     * lays out its controls: a slider is drawn as a knob there. Other kinds stay rows across the grid.
     */
    dial?: boolean;
  };
}

/**
 * One declared control in the controls pane: its label, the widget its kind names (from the registry),
 * a readout that can be typed into, and its menu (slider mode, glide, reset, MIDI learn). The menu
 * opens from its own button, and from a long press or a right click on the widget.
 *
 * A slider, knob or toggle on a parameter has a lane: its lane button (the multislider) opens it under
 * the row, in its sequence's step columns, and says how many steps hold a value of their own. The
 * control keeps working: it is the value of every step that holds none.
 */
export default class ControlRow extends Component<ControlRowSignature> {
  @service declare audio: AudioService;
  @service declare view: ViewService;
  @service('midi-map') declare midiMap: MidiMapService;

  @tracked menuOpen = false;
  /** the box that sets the control's glide is showing (opened from the menu) */
  @tracked glideOpen = false;

  glideMapping = GLIDE_MAPPING;

  get glideText(): string {
    return GLIDE_MAPPING.format(this.args.control.glide?.seconds ?? 0);
  }

  openGlide = (): void => {
    this.glideOpen = true;
  };

  closeGlide = (): void => {
    this.glideOpen = false;
  };

  /** A glide dragged or stepped in its box (a whole drag is one step to undo), or typed. */
  setGlide = (seconds: number, gesture?: string): void => {
    this.audio.setControlGlide(
      this.args.scopeId,
      this.args.control.key,
      seconds,
      gesture,
    );
  };

  commitGlide = (typed: string): boolean => {
    const seconds = GLIDE_MAPPING.parse(typed);
    if (seconds === null) return false;
    this.setGlide(seconds);
    return true;
  };

  /** The script was just closed with the cursor on this control's declaration. */
  get linked(): boolean {
    const linked = this.view.linked;
    return (
      linked !== null &&
      linked.scopeId === this.args.scopeId &&
      linked.line === this.args.control.line
    );
  }

  showInScript = (): void => {
    const line = this.args.control.line;
    if (line !== undefined) this.view.showInScript(this.args.scopeId, line);
  };

  /** It is a dial cell: a number control (a slider or a knob) in a grid of dials. */
  get isDial(): boolean {
    return (
      this.args.dial === true &&
      controlWidget(this.args.control.kind)?.number === true
    );
  }

  get entry(): ControlEntry | undefined {
    return controlWidget(this.isDial ? 'knob' : this.args.control.kind);
  }

  get text(): string {
    return (
      mappingOf(this.args.control)?.format(domainOf(this.args.control)) ?? ''
    );
  }

  /** Where the parameter is, when code has moved it away from the control. */
  get effectiveText(): string | undefined {
    const effective = this.args.control.effective;
    if (effective === null) return undefined;
    return typeof effective === 'number'
      ? (mappingOf(this.args.control)?.format(effective) ?? String(effective))
      : effective === true
        ? 'on'
        : effective === false
          ? 'off'
          : effective;
  }

  /** A synced control at the end of its parameter's range: where it is held, as the control's own unit says it. */
  get clampedText(): string | undefined {
    const { clamped, meta } = this.args.control;
    if (!clamped) return undefined;
    return `held at ${formatWithUnit(clamped.value, meta.kind === 'number' ? meta.unit : undefined)}`;
  }

  clampedTitle = CLAMPED_TITLE;

  get menuItems(): MenuItem[] {
    const { control, scopeId } = this.args;
    // the units this kind of parameter can be shown in (a parameter with only one has nothing to choose)
    const modes = unitMenuItems(control, (choice) =>
      this.audio.chooseControlMode(scopeId, control.key, choice),
    );
    // Glide: how long the parameter takes to get to where the control is put. Only where it can.
    const glide = control.glide;
    const glides: MenuItem[] = !glide
      ? glideBlockedItems(control, modes.length > 0)
      : glide.follows !== undefined
        ? [
            {
              id: 'glide',
              label: `Glide: follows ${glide.follows} (${this.glideText})`,
              separated: modes.length > 0,
              disabled: true,
            },
          ]
        : [
            {
              id: 'glide',
              label: `Glide: ${this.glideText}…`,
              separated: modes.length > 0,
              onSelect: this.openGlide,
            },
            {
              id: 'reset-glide',
              label: 'Reset glide',
              disabled: !glide.stored,
              onSelect: () =>
                this.audio.setControlGlide(scopeId, control.key, undefined),
            },
          ];
    return [
      ...modes,
      ...glides,
      {
        label: 'Reset',
        hint: 'script’s value',
        separated: modes.length > 0 || glides.length > 0,
        disabled: !control.stored,
        onSelect: () => this.audio.resetControl(scopeId, control.key),
      },
      ...this.stepItems,
      {
        label: 'Show in script',
        disabled: control.line === undefined,
        onSelect: this.showInScript,
      },
      ...this.midiMap.menuItems(this.midiTarget),
    ];
  }

  /**
   * Its steps, in its menu: show (or hide) its lane, and clear every step that holds a value of its own,
   * so that every step follows the control again. Not Reset: that is the control's own value, against the
   * script's; this is the steps, against the control.
   */
  get stepItems(): MenuItem[] {
    const lane = this.lane;
    if (!lane || !this.laneGrid) return [];
    const { scopeId, control } = this.args;
    return [
      {
        id: 'show-steps',
        label: this.laneShown ? 'Hide steps' : 'Show steps',
        separated: true,
        onSelect: this.toggleSteps,
      },
      {
        id: 'clear-steps',
        label: 'Clear steps',
        hint: lane.locked > 0 ? `${lane.locked} of ${lane.steps}` : 'none set',
        disabled: lane.locked === 0,
        onSelect: () => this.audio.resetLane(scopeId, control.key),
      },
    ];
  }

  /** Steps hold values of their own: on them the control is not what plays. */
  get stepsSet(): number {
    return this.lane?.locked ?? 0;
  }

  get stepsText(): string {
    const lane = this.lane;
    return lane ? `${lane.locked}/${lane.steps} steps` : '';
  }

  get stepsLabel(): string {
    const lane = this.lane;
    return lane
      ? `${this.args.control.label}: ${lane.locked} of ${lane.steps} steps hold values of their own. Show them`
      : '';
  }

  /** Its lane, open or closed: over the source's editor for a source's control, else under the row. */
  toggleSteps = (): void => {
    const { scopeId, control } = this.args;
    if (this.args.sourceLane) {
      this.view.setSourceLane(scopeId, this.laneShown ? null : control.key);
    } else {
      this.toggleLane();
    }
  };

  /** The badge: its lane, shown (it does not close it). */
  showSteps = (): void => {
    if (!this.laneShown) this.toggleSteps();
  };

  /** The key its MIDI mapping is kept under (midi/mapping.ts). */
  get midiTarget(): string {
    return controlTarget(this.args.scopeId, this.args.control.key);
  }

  /** Its lane, where it has one and the sequence it follows is in the script. */
  get lane(): ControlView['lane'] {
    const lane = this.args.control.lane;
    return lane && !lane.missing ? lane : undefined;
  }

  /** The sequence its lane follows is not in the script now: it is at its single value meanwhile, and says so. */
  get laneMissing(): string | undefined {
    const lane = this.args.control.lane;
    return lane?.missing && lane.locked > 0 ? lane.sequence : undefined;
  }

  /** The lane is open: over the source's editor (a source's control), or under the row and in the sequence pane. */
  get laneShown(): boolean {
    const lane = this.lane;
    if (lane === undefined) return false;
    return this.args.sourceLane
      ? this.view.sourceLane(this.args.scopeId) === this.args.control.key
      : this.view.isLaneShown(
          this.args.scopeId,
          this.args.control.key,
          lane.locked > 0,
        );
  }

  /** It has a lane button: a lane to show, under the row (a source's control has the editor's switch). */
  get laneButton(): boolean {
    return !this.args.sourceLane && this.laneGrid !== undefined;
  }

  /** It is drawn under the row (a source's control has its lane over the editor instead). */
  get laneInline(): boolean {
    return !this.args.sourceLane && this.laneShown;
  }

  /** The grid of the sequence the lane follows: the lane is drawn in its step columns. */
  get laneGrid(): StepGridView | undefined {
    const lane = this.lane;
    return lane
      ? this.audio
          .stepGrids(this.args.scopeId)
          .find((grid) => grid.name === lane.sequence)
      : undefined;
  }

  get laneKeys(): string[] {
    return [this.args.control.key];
  }

  /** A source's control was touched: its lane is the one the editor's lane switch shows. */
  aim = (): void => {
    if (this.args.sourceLane && this.laneGrid) {
      this.view.aimSourceLane(this.args.scopeId, this.args.control.key);
    }
  };

  toggleLane = (): void => {
    this.view.setLane(
      this.args.scopeId,
      this.args.control.key,
      !this.laneShown,
    );
  };

  openMenu = (): void => {
    this.menuOpen = true;
  };

  setMenuOpen = (open: boolean): void => {
    this.menuOpen = open;
  };

  /** A typed value, read the way the control's mode reads it. False if it could not be. */
  commit = (typed: string): boolean => {
    const value = mappingOf(this.args.control)?.parse(typed);
    if (value === null || value === undefined) return false;
    this.audio.setControl(
      this.args.scopeId,
      this.args.control.key,
      storedOf(this.args.control, value),
    );
    return true;
  };

  <template>
    <li
      class="control-row control-row--{{@control.kind}}
        {{if this.isDial 'control-row--dial'}}"
      data-stored={{if @control.stored "true"}}
      data-moved={{if this.effectiveText "true"}}
      data-linked={{if this.linked "true"}}
      data-waiting={{if @control.waiting "true"}}
      data-midi-learning={{if (this.midiMap.isLearning this.midiTarget) "true"}}
      data-midi-target={{this.midiTarget}}
      data-mode={{@control.mode}}
      data-steps={{if this.stepsSet "true"}}
      title={{@control.waiting}}
      data-test-control={{@control.key}}
      ...attributes
      {{! template-lint-disable no-pointer-down-event-binding }}
      {{on "pointerdown" this.aim}}
      {{on "focusin" this.aim}}
      {{intoView this.linked}}
    >
      {{#if this.laneButton}}
        <LaneButton
          @control={{@control}}
          @pressed={{this.laneShown}}
          @onToggle={{this.toggleLane}}
        />
      {{/if}}
      <span
        class="control-row__label truncate"
        title={{@control.label}}
      >{{@control.label}}</span>

      {{#if this.entry}}
        <this.entry.component
          class="control-row__widget"
          @scopeId={{@scopeId}}
          @control={{@control}}
          @onMenu={{this.openMenu}}
        />
        {{#if this.entry.number}}
          <NumberEntry
            class="control-row__value"
            @text={{this.text}}
            @label={{@control.label}}
            @onCommit={{this.commit}}
          />
        {{/if}}
      {{else}}
        <span class="control-row__unknown">No widget called “{{@control.kind}}”.</span>
      {{/if}}

      {{#if this.stepsSet}}
        {{#if @sourceLane}}
          {{! steps hold values of their own: on them, this is not what plays (its lane is over the source's editor) }}
          <button
            type="button"
            class="control-row__steps-badge"
            aria-label={{this.stepsLabel}}
            title="On these steps the steps’ own values play, not this one"
            data-test-steps-badge
            {{on "click" this.showSteps}}
          ><span
              class="control-row__steps-icon"
              aria-hidden="true"
            ></span>{{this.stepsText}}</button>
        {{/if}}
      {{/if}}

      {{#if this.laneMissing}}
        <span
          class="control-row__effective"
          role="status"
          data-test-lane-missing
        >no sequence ‘{{this.laneMissing}}’: its steps wait</span>
      {{/if}}

      {{#if this.effectiveText}}
        <span
          class="control-row__effective"
          title="Where the script has moved the parameter"
          data-test-effective-text
        >now {{this.effectiveText}}</span>
      {{/if}}

      {{#if this.clampedText}}
        <span
          class="control-row__effective"
          role="status"
          title={{this.clampedTitle}}
          data-test-clamped
        >{{this.clampedText}}</span>
      {{/if}}

      {{#if this.glideOpen}}
        <span
          class="control-row__glide"
          role="group"
          aria-label="{{@control.label}} glide"
          data-test-glide-box
          {{onOutside this.closeGlide}}
          {{onEscape this.closeGlide}}
        >
          <span class="control-row__glide-label">Glide</span>
          <NumberEntry
            class="control-row__glide-value"
            @text={{this.glideText}}
            @label="{{@control.label}} glide"
            @value={{@control.glide.seconds}}
            @mapping={{this.glideMapping}}
            @onChange={{this.setGlide}}
            @onCommit={{this.commitGlide}}
          />
          <button
            type="button"
            class="btn btn--s"
            data-test-glide-done
            {{on "click" this.closeGlide}}
          >Done</button>
        </span>
      {{/if}}

      <PopupMenu
        class="control-row__menu"
        @label="{{@control.label}} menu"
        @items={{this.menuItems}}
        @open={{this.menuOpen}}
        @onOpenChange={{this.setMenuOpen}}
      />

      {{#if this.laneInline}}
        {{#if this.laneGrid}}
          <Grid
            class="control-row__steps"
            @scopeId={{@scopeId}}
            @control={{this.laneGrid}}
            @laneKeys={{this.laneKeys}}
            @hideSteps={{true}}
            data-test-control-steps
          />
        {{/if}}
      {{/if}}
    </li>
  </template>
}
