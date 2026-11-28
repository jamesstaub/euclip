import Service, { service } from '@ember/service';
import {
  CLOCK_CONTINUE,
  CLOCK_START,
  CLOCK_STOP,
  CLOCK_TICK,
  ClockEstimator,
  ClockSender,
  worthWriting,
  type ClockMode,
} from 'client-v2/midi/clock';
import type AudioService from 'client-v2/services/audio';
import type MidiService from 'client-v2/services/midi';
import type { MidiInputInfo } from 'client-v2/services/midi';
import type ProjectService from 'client-v2/services/project';
import type ViewService from 'client-v2/services/view';

/**
 * MIDI clock, one setting: Off, Send or Follow (`view.midiClock`, kept per browser with the ports: the
 * port is the person's gear, not the project's). Nothing is asked of the browser on load unless the
 * person has used MIDI here and allowed it (the same silent reconnect as the mappings); choosing a mode
 * asks, as the panel does.
 *
 * Send: Start, Stop and 24 pulses a beat to the chosen output (midi/clock.ts, scheduled on the audio
 * clock). Follow: Start and Continue start the transport, Stop stops it, and the pulses of the chosen
 * input set the tempo. A tempo from the clock is written as a `silent` operation: it is heard and shown,
 * but is no undo step and does not mark the project changed (as the song player's recalls are). It is
 * tempo-follow: no phase lock.
 */
export default class MidiClockService extends Service {
  @service declare midi: MidiService;
  @service declare project: ProjectService;
  @service declare audio: AudioService;
  @service declare view: ViewService;

  /** `performance.now()`, in ms. Tests replace it. */
  now: () => number = () => performance.now();

  #sender: ClockSender | undefined;
  #offFollow: (() => void) | undefined;
  #estimator = new ClockEstimator();
  #generation = 0;

  get mode(): ClockMode {
    return this.view.midiClock.mode;
  }

  /** The tempo is the clock's: the tempo field shows it and does not take a value. */
  get following(): boolean {
    return this.mode === 'follow';
  }

  /** The output the clock goes to: the one chosen, or (none chosen yet) the first there is. */
  get output(): MidiInputInfo | undefined {
    return this.#port(this.midi.outputs, this.view.midiClock.output);
  }

  /** The input the clock is followed from: the one chosen, or the first there is. */
  get input(): MidiInputInfo | undefined {
    return this.#port(this.midi.inputs, this.view.midiClock.input);
  }

  #port(
    list: readonly MidiInputInfo[],
    key: string | null,
  ): MidiInputInfo | undefined {
    return key === null ? list[0] : list.find((port) => port.key === key);
  }

  /** Puts the setting into effect (on load, and after each change). Never rejects, never prompts by itself. */
  async apply(): Promise<void> {
    const generation = ++this.#generation;
    this.#sender?.detach();
    this.#sender = undefined;
    this.#offFollow?.();
    this.#offFollow = undefined;
    this.midi.realTimeFrom = () => null;
    const mode = this.mode;
    if (mode === 'off') return;
    await this.audio.boot();
    if (generation !== this.#generation) return;
    if (mode === 'send') this.#send();
    else this.#follow();
  }

  #send(): void {
    const engine = this.audio.engine;
    if (!engine) return;
    const sender = new ClockSender({
      transport: engine.transport,
      context: engine.context,
      output: () => {
        const port = this.output;
        return port
          ? {
              send: (data, at) => void this.midi.send(port.id, data, at),
              clear: () => this.midi.clear(port.id),
            }
          : null;
      },
      now: this.now,
    });
    this.#sender = sender;
    sender.attach();
  }

  #follow(): void {
    this.#estimator.reset();
    // (the port is looked up as each byte arrives: it may be plugged in after the mode is chosen)
    this.midi.realTimeFrom = () => this.input?.key ?? null;
    this.#offFollow = this.midi.onRealTime((status, time) =>
      this.#heard(status, time),
    );
  }

  #heard(status: number, time: number): void {
    switch (status) {
      case CLOCK_TICK: {
        const bpm = this.#estimator.pulse(time);
        if (bpm !== null && worthWriting(bpm, this.project.doc.bpm)) {
          this.project.apply({ type: 'setBpm', bpm }, { silent: true });
        }
        return;
      }
      case CLOCK_START:
      case CLOCK_CONTINUE:
        this.#estimator.reset();
        if (!this.audio.playing) this.audio.play();
        return;
      case CLOCK_STOP:
        if (this.audio.playing) this.audio.stop();
        return;
    }
  }

  /** Chooses the mode. Asks for MIDI access (the person chose it), then puts it into effect. */
  async setMode(mode: ClockMode): Promise<void> {
    this.view.setMidiClock({ mode });
    if (mode !== 'off') await this.midi.request();
    await this.apply();
  }

  setOutput(key: string): Promise<void> {
    this.view.setMidiClock({ output: key });
    return this.apply();
  }

  setInput(key: string): Promise<void> {
    this.view.setMidiClock({ input: key });
    return this.apply();
  }

  willDestroy(): void {
    super.willDestroy();
    this.#generation++;
    this.#sender?.detach();
    this.#offFollow?.();
    this.midi.realTimeFrom = () => null;
  }
}

declare module '@ember/service' {
  interface Registry {
    'midi-clock': MidiClockService;
  }
}
