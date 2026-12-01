import Component from '@glimmer/component';
import { service } from '@ember/service';
import ControlsPane from 'client-v2/components/controls-pane';
import SourceControls from 'client-v2/components/source-controls';
import SourcePane from 'client-v2/components/source-pane';
import type { SynthView } from 'client-v2/audio/runner';
import type AudioService from 'client-v2/services/audio';
import type ViewService from 'client-v2/services/view';

export interface SoundPaneSignature {
  Element: HTMLElement;
  Args: {
    /** a track's id */
    scopeId: string;
    /** the track's name, for accessible names */
    label: string;
  };
}

/**
 * The "sound" view of a track: everything that sets how it sounds, in one place: the source's editor
 * (a sampler's waveform, a synth's keyboard and scope, with the source's controls) and every other node's controls (the
 * processors), side by side where the footer is wide and one under the other where it is not. Each
 * column scrolls by itself, so the editor stays in view while the controls are scrolled.
 *
 * A track whose script declares no source editor has the processors alone, under a line that says so.
 *
 * A synth's own controls are dials at the top of the processors' column, under the synth's name, so the
 * keyboard (or its lane) has the source column's height to itself; stacked, they follow the synth.
 */
export default class SoundPane extends Component<SoundPaneSignature> {
  @service declare audio: AudioService;
  @service declare view: ViewService;

  get hasSource(): boolean {
    return this.audio.sources(this.args.scopeId).length > 0;
  }

  /** The synth the source column shows (the one chosen, else the first source), when it is one with controls. */
  get synth(): SynthView | undefined {
    const sources = this.audio.sources(this.args.scopeId);
    const chosen = this.view.chosenWaveform(this.args.scopeId);
    const shown = sources.find((source) => source.key === chosen) ?? sources[0];
    if (shown?.kind !== 'synth') return undefined;
    return this.audio.sourceControls(this.args.scopeId, shown.nodeId).length > 0
      ? shown.synth
      : undefined;
  }

  <template>
    <section
      class="footer-pane sound-pane {{if this.hasSource 'sound-pane--source'}}"
      aria-label="{{@label}} sound"
      data-test-pane="sound"
      ...attributes
    >
      <div class="sound-pane__layout">
        <div class="sound-pane__columns">
          {{#if this.hasSource}}
            <div
              class="sound-pane__source scroll-y scroll--on-yellow scroll--always"
              data-test-sound-source
            >
              <SourcePane @scopeId={{@scopeId}} @label={{@label}} />
            </div>
          {{/if}}
          <div
            class="sound-pane__processors scroll-y scroll--on-yellow scroll--always"
            data-test-sound-processors
          >
            {{#if this.synth}}
              <section
                class="footer-pane sound-pane__synth-controls"
                aria-label="{{this.synth.label}} controls"
                data-test-synth-controls
              >
                <h3 class="pane-heading">{{this.synth.label}}</h3>
                <SourceControls
                  @scopeId={{@scopeId}}
                  @nodeId={{this.synth.nodeId}}
                  @dials={{true}}
                />
              </section>
            {{/if}}
            {{#unless this.hasSource}}
              {{! (it says how to declare one, behind its "?") }}
              <SourcePane @scopeId={{@scopeId}} @label={{@label}} />
            {{/unless}}
            <ControlsPane @scopeId={{@scopeId}} @heading="Processors" />
          </div>
        </div>
      </div>
    </section>
  </template>
}
