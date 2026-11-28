import Component from '@glimmer/component';
import { fn } from '@ember/helper';
import { on } from '@ember/modifier';
import { service } from '@ember/service';
import Toggle from 'client-v2/components/ui/toggle';
import midiActivity from 'client-v2/modifiers/midi-activity';
import selectOptions, {
  type SelectOption,
} from 'client-v2/modifiers/select-options';
import { MIDI_STRINGS as S } from 'client-v2/midi/strings';
import type MidiService from 'client-v2/services/midi';
import type { ClockMode } from 'client-v2/midi/clock';
import type { MidiInputInfo } from 'client-v2/services/midi';
import type MidiClockService from 'client-v2/services/midi-clock';
import type MidiMapService from 'client-v2/services/midi-map';
import type ViewService from 'client-v2/services/view';

/** All, then 1 to 16: made once. */
const CHANNELS: readonly SelectOption[] = [
  { value: '0', label: S.channelAll },
  ...Array.from({ length: 16 }, (_, at) => ({
    value: String(at + 1),
    label: S.channelN(at + 1),
  })),
];

const CLOCK_MODES: readonly SelectOption[] = [
  { value: 'off', label: S.clockOff },
  { value: 'send', label: S.clockSend },
  { value: 'follow', label: S.clockFollow },
];

export interface MidiPanelSignature {
  Element: HTMLDivElement;
  Args: {
    onBack: () => void;
    /** the mode was turned on from here: the menu has done its part (it would cover what is to be mapped) */
    onMap?: () => void;
  };
}

/**
 * The MIDI panel, in the project menu: the inputs (each on or off, on one channel or all, with a mark
 * that blinks when it sends) and the project's mappings (what each drives, Remove, Remove all). What is
 * said of a browser with no MIDI is one line, in place of the inputs. Nothing here moves when a mark
 * blinks or a device comes or goes: the marks and the controls have cells of their own.
 */
export default class MidiPanel extends Component<MidiPanelSignature> {
  @service declare midi: MidiService;
  @service('midi-map') declare map: MidiMapService;
  @service declare view: ViewService;
  @service('midi-clock') declare clock: MidiClockService;

  S = S;
  channels = CHANNELS;
  clockModes = CLOCK_MODES;

  get clockMode(): string {
    return this.clock.mode;
  }

  /** The ports the clock's direction uses, as options: its own cell (and a placeholder) in every mode. */
  get clockPorts(): SelectOption[] {
    const ports =
      this.clock.mode === 'follow' ? this.midi.inputs : this.midi.outputs;
    return ports.length === 0
      ? [{ value: '', label: S.clockNoPort }]
      : ports.map((port) => ({ value: port.key, label: port.name }));
  }

  get clockPort(): string {
    const port =
      this.clock.mode === 'follow' ? this.clock.input : this.clock.output;
    return port?.key ?? '';
  }

  get clockPortLabel(): string {
    return this.clock.mode === 'follow' ? S.clockInput : S.clockOutput;
  }

  get clockOff(): boolean {
    return this.clock.mode === 'off';
  }

  setClockMode = (event: Event): void => {
    void this.clock.setMode(
      (event.target as HTMLSelectElement).value as ClockMode,
    );
  };

  setClockPort = (event: Event): void => {
    const key = (event.target as HTMLSelectElement).value;
    if (key === '') return;
    void (this.clock.mode === 'follow'
      ? this.clock.setInput(key)
      : this.clock.setOutput(key));
  };

  setMapMode = (on: boolean): void => {
    if (on) {
      this.map.enterMapMode();
      this.args.onMap?.();
    } else {
      this.map.exitMapMode();
    }
  };

  get unavailable(): boolean {
    return !this.midi.usable;
  }

  get requesting(): boolean {
    return this.midi.status === 'requesting';
  }

  isOn = (input: MidiInputInfo): boolean => this.view.midiPort(input.key).on;

  channelOf = (input: MidiInputInfo): string =>
    String(this.view.midiPort(input.key).channel);

  setOn = (input: MidiInputInfo, on: boolean): void =>
    this.view.setMidiPort(input.key, { on });

  setChannel = (input: MidiInputInfo, event: Event): void =>
    this.view.setMidiPort(input.key, {
      channel: Number((event.target as HTMLSelectElement).value),
    });

  <template>
    <div class="midi-panel" data-test-midi-panel>
      <button
        type="button"
        class="menu__item"
        data-test-midi-back
        {{on "click" @onBack}}
      >{{S.back}}</button>

      {{#if this.unavailable}}
        <p
          class="midi-panel__state menu__separated"
          role="status"
          data-test-midi-unavailable
        >{{S.unavailable}}</p>
      {{else}}
        <div class="midi-panel__map menu__separated">
          <Toggle
            class="midi-panel__toggle"
            @checked={{this.map.mapMode}}
            @label={{S.mapBarLabel}}
            @onChange={{this.setMapMode}}
            data-test-midi-map-toggle
          />
          <span class="midi-panel__name">{{S.map}}</span>
        </div>
        <h3 class="menu__heading menu__separated">{{S.inputs}}</h3>
        {{#if this.requesting}}
          <p class="midi-panel__state" role="status">{{S.requesting}}</p>
        {{else if this.midi.inputs.length}}
          <ul class="midi-panel__list" aria-label={{S.inputs}}>
            {{#each this.midi.inputs key="id" as |input|}}
              <li class="midi-panel__input" data-test-midi-input={{input.name}}>
                <Toggle
                  class="midi-panel__toggle"
                  @checked={{this.isOn input}}
                  @label={{S.inputOn input.name}}
                  @onChange={{fn this.setOn input}}
                />
                <span
                  class="midi-panel__name truncate"
                  title={{input.name}}
                >{{input.name}}</span>
                <select
                  class="select midi-panel__channel"
                  aria-label={{S.channelFor input.name}}
                  data-test-midi-channel
                  {{on "change" (fn this.setChannel input)}}
                  {{selectOptions this.channels (this.channelOf input)}}
                ></select>
                <span
                  class="midi-panel__activity"
                  role="img"
                  aria-label={{S.activity input.name}}
                  data-test-midi-activity
                  {{midiActivity this.midi input.id}}
                ></span>
              </li>
            {{/each}}
          </ul>
        {{else}}
          <p
            class="midi-panel__state"
            role="status"
            data-test-midi-none
          >{{S.noInputs}}</p>
        {{/if}}
      {{/if}}

      {{#unless this.unavailable}}
        <h3 class="menu__heading menu__separated">{{S.clock}}</h3>
        <div class="midi-panel__clock" data-test-midi-clock>
          <select
            class="select midi-panel__clock-mode"
            aria-label={{S.clock}}
            data-test-midi-clock-mode
            {{on "change" this.setClockMode}}
            {{selectOptions this.clockModes this.clockMode}}
          ></select>
          <select
            class="select midi-panel__clock-port"
            aria-label={{this.clockPortLabel}}
            disabled={{this.clockOff}}
            data-test-midi-clock-port
            {{on "change" this.setClockPort}}
            {{selectOptions this.clockPorts this.clockPort}}
          ></select>
        </div>
      {{/unless}}

      <div class="midi-panel__mappings-head menu__separated">
        <h3 class="menu__heading">{{S.mappings}}</h3>
        <button
          type="button"
          class="btn btn--s btn--ghost midi-panel__remove-all"
          aria-label={{S.removeAllLabel}}
          disabled={{if this.map.mappings.length false true}}
          data-test-midi-remove-all
          {{on "click" this.map.removeAll}}
        >{{S.removeAll}}</button>
      </div>
      {{#if this.map.rows.length}}
        <ul class="midi-panel__list" aria-label={{S.mappings}}>
          {{#each this.map.rows key="target" as |row|}}
            <li
              class="midi-panel__mapping"
              data-missing={{unless row.present "true"}}
              data-test-midi-mapping={{row.target}}
            >
              <span
                class="midi-panel__what truncate"
                title={{row.what}}
              >{{row.what}}{{#unless row.present}}<span class="sr-only">,
                    {{S.missing}}</span>{{/unless}}</span>
              <span class="midi-panel__source">{{row.source}}</span>
              <button
                type="button"
                class="btn btn--s btn--ghost midi-panel__cell"
                aria-label={{S.removeMapping row.what}}
                data-test-midi-remove
                {{on "click" (fn this.map.remove row.target)}}
              >{{S.remove}}</button>
            </li>
          {{/each}}
        </ul>
      {{else}}
        <p
          class="midi-panel__state"
          data-test-midi-no-mappings
        >{{S.noMappings}}</p>
      {{/if}}
    </div>
  </template>
}
