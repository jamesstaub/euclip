import Service, { service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { endNote, startNote } from 'client-v2/audio/notes';
import type { MenuItem } from 'client-v2/components/ui/popup-menu';
import {
  SEQUENCE_OPTIONS,
  moveSequenceOption,
  useGridTool,
} from 'client-v2/controls/grid-ops';
import { LEVEL, PAN } from 'client-v2/controls/strip';
import type { MidiMessage } from 'client-v2/midi/messages';
import {
  MIDI_MAX,
  SWITCH_ON,
  describeSource,
  parseTarget,
  scaleToControl,
  sourceKey,
  sourceOf,
  valueOfMessage,
  type MidiMapping,
  type MidiTarget,
} from 'client-v2/midi/mapping';
import { MIDI_STRINGS as S } from 'client-v2/midi/strings';
import { PROJECT_SCOPE } from 'client-v2/project/schema';
import type AudioService from 'client-v2/services/audio';
import type MidiService from 'client-v2/services/midi';
import type ProjectService from 'client-v2/services/project';
import type SnapshotsService from 'client-v2/services/snapshots';
import type ViewService from 'client-v2/services/view';

/**
 * A run of messages on one target is one step to undo; it ends when this long goes by with none. (The
 * same mechanism a drag uses: operations given one `group` are one step.)
 */
export const MIDI_PAUSE_MS = 400;

/**
 * MIDI map mode finds what can be mapped by this attribute: each mappable element declares its target
 * key (`control:t-kick:#filter › frequency`, `strip:t-kick:mute`, `transport:play`, `snapshot:s1`) and
 * nothing else. The mode's own parts (the bar, the badges) carry `data-midi-ui` and are left alone.
 */
export const MIDI_TARGET_ATTR = 'data-midi-target';
export const MIDI_UI_ATTR = 'data-midi-ui';
/**
 * An open popup that takes Escape to close itself (the project menu) carries this: the first Esc closes
 * it, and the mode is left by the next.
 */
export const ESCAPE_FIRST_ATTR = 'data-escape-first';
const TARGET_SELECTOR = `[${MIDI_TARGET_ATTR}]`;
const UI_SELECTOR = `[${MIDI_UI_ATTR}]`;

/** Events a mappable element never hears while the mode is on (a press, a drag, a long press, a touch). */
const SWALLOWED = [
  'pointerdown',
  'pointerup',
  'touchstart',
  'touchend',
  'mouseup',
  'dblclick',
  'contextmenu',
  'auxclick',
] as const;

function isEditable(node: EventTarget | null): boolean {
  return (
    node instanceof HTMLElement &&
    (node.isContentEditable ||
      node instanceof HTMLTextAreaElement ||
      (node instanceof HTMLInputElement && node.type !== 'checkbox'))
  );
}

/** What a mapping is shown as in the panel. */
export interface MappingRow {
  target: string;
  /** `Track 1 · Level`, `Play`... */
  what: string;
  /** `CC 21 ch 1` */
  source: string;
  /** the target is there now; a mapping to one that is not is kept and shown greyed */
  present: boolean;
}

/**
 * MIDI learn and what mapped messages do. Messages come from the `midi` service; here a message is
 * either learned (it becomes the mapping of the one target that is waiting), or looked up in the
 * project's mappings and carried out through the same calls the screen's own controls make, or, if
 * nothing maps it and it is a note, played on the selected track's source.
 */
export default class MidiMapService extends Service {
  @service declare midi: MidiService;
  @service declare project: ProjectService;
  @service declare audio: AudioService;
  @service declare snapshots: SnapshotsService;
  @service declare view: ViewService;

  /** The target waiting for a message (see `targetKey`): at most one. */
  @tracked learning: string | null = null;

  /**
   * MIDI map mode (Ableton's): every mappable element is marked, a click or Enter on one selects it (it
   * becomes `learning`) instead of operating it, and the next message maps it. View state: not stored,
   * no undo.
   */
  @tracked mapMode = false;
  /** what a screen reader is told when the mode turns on or off (empty until it does) */
  @tracked announcement = '';

  /** The clock, in ms. Tests replace it. */
  now: () => number = () => performance.now();

  #off: () => void;
  #offProject: () => void;
  #lookup:
    { for: readonly MidiMapping[]; map: Map<string, string> } | undefined;
  /** per target: when it last heard a message, and which run of messages that is */
  #last = new Map<string, number>();
  #runs = new Map<string, number>();
  #run = 0;
  /** per target: the last value of a controller that drives a switch, to find its rising edge */
  #edge = new Map<string, number>();
  #held: { note: number; token: { down: boolean }; scope: string } | undefined;
  #noteGroup = 0;

  constructor(...args: ConstructorParameters<typeof Service>) {
    super(...args);
    this.#off = this.midi.subscribe((message) => this.#handle(message));
    this.#offProject = this.project.subscribe((change) => {
      // another project opened or imported: its mappings should be live too
      if (change.kind === 'replace' && change.reason === 'switch') {
        this.reconnect();
      }
    });
  }

  willDestroy(): void {
    super.willDestroy();
    this.#unwatchMap();
    this.#off();
    this.#offProject();
    this.#stopWatching();
  }

  /** Goes live without a prompt where MIDI is already allowed (see `MidiService#reconnect`). */
  reconnect = (): void => {
    void this.midi.reconnect(
      this.mappings.length > 0 || this.view.midiClock.mode !== 'off',
    );
  };

  // --- the mappings --------------------------------------------------------------------------------

  get mappings(): readonly MidiMapping[] {
    return this.project.doc.midiMappings;
  }

  mappingOf(target: string): MidiMapping | undefined {
    return this.mappings.find((item) => item.target === target);
  }

  remove = (target: string): void => {
    this.project.apply({ type: 'removeMidiMapping', target });
  };

  removeAll = (): void => {
    this.project.apply({ type: 'clearMidiMappings' });
  };

  /** The panel's list. */
  get rows(): MappingRow[] {
    return this.mappings.map((item) => {
      const found = this.#describe(item.target);
      return {
        target: item.target,
        what: found.what,
        source: describeSource(item.source),
        present: found.present,
      };
    });
  }

  #describe(key: string): { what: string; present: boolean } {
    const target = parseTarget(key);
    const doc = this.project.doc;
    if (!target) return { what: key, present: false };
    const trackOf = (
      id: string,
    ): { track: (typeof doc.tracks)[number]; order: number } | undefined => {
      const at = doc.tracks.findIndex((candidate) => candidate.id === id);
      const track = doc.tracks[at];
      return track ? { track, order: at + 1 } : undefined;
    };
    switch (target.kind) {
      case 'control': {
        const owner =
          target.scope === PROJECT_SCOPE
            ? 'Main'
            : (() => {
                const found = trackOf(target.scope);
                return found
                  ? this.audio.trackName(found.track, found.order)
                  : target.scope;
              })();
        const view = this.audio
          .allControls(target.scope)
          .find((control) => control.key === target.key);
        const present =
          (target.scope === PROJECT_SCOPE ||
            trackOf(target.scope) !== undefined) &&
          (view !== undefined || this.audio.declares(target.scope, target.key));
        return {
          what: `${owner} · ${view?.label ?? target.key}`,
          present,
        };
      }
      case 'strip': {
        const found = trackOf(target.track);
        const part = S[target.part];
        return found
          ? {
              what: S.strip(
                this.audio.trackName(found.track, found.order),
                part,
              ),
              present: true,
            }
          : { what: S.strip(target.track, part), present: false };
      }
      case 'transport':
        return {
          what: target.action === 'play' ? S.play : S.stop,
          present: true,
        };
      case 'sequence': {
        const owner =
          target.scope === PROJECT_SCOPE
            ? 'Main'
            : (() => {
                const found = trackOf(target.scope);
                return found
                  ? this.audio.trackName(found.track, found.order)
                  : target.scope;
              })();
        const grid = this.audio
          .stepGrids(target.scope)
          .find((candidate) => candidate.name === target.sequence);
        const present =
          (target.scope === PROJECT_SCOPE ||
            trackOf(target.scope) !== undefined) &&
          this.audio.declaresGrid(target.scope, target.sequence);
        return {
          what: `${owner} · ${S.sequence(grid?.label ?? target.sequence, SEQUENCE_OPTIONS[target.option].label)}`,
          present,
        };
      }
      case 'snapshot': {
        const snap = doc.snapshots.find((item) => item.id === target.id);
        return {
          what: S.snapshot(snap?.name ?? target.id),
          present: snap !== undefined,
        };
      }
    }
  }

  // --- learn ---------------------------------------------------------------------------------------

  isLearning = (target: string): boolean => this.learning === target;

  /** Starts waiting for a message for this target; again for the same target, gives up. */
  learn = (target: string): void => {
    if (this.learning === target) return this.cancelLearn();
    if (!this.midi.usable) return;
    this.learning = target;
    document.addEventListener('keydown', this.#onKey, true);
    void this.midi.request().then(() => {
      if (!this.midi.usable && this.learning === target) this.cancelLearn();
    });
  };

  cancelLearn = (): void => {
    this.learning = null;
    this.#stopWatching();
  };

  #onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || this.learning === null) return;
    event.stopPropagation();
    this.cancelLearn();
  };

  #stopWatching(): void {
    document.removeEventListener('keydown', this.#onKey, true);
  }

  // --- map mode ------------------------------------------------------------------------------------

  /** Turns the mode on (a user gesture: it may ask for MIDI, as opening the panel does). */
  enterMapMode = (): void => {
    if (this.mapMode || !this.midi.usable) return;
    this.mapMode = true;
    this.announcement = S.mapOn;
    document.documentElement.setAttribute('data-midi-map', 'on');
    this.#watchMap();
    void this.midi.request().then(() => {
      if (!this.midi.usable) this.exitMapMode();
    });
  };

  exitMapMode = (): void => {
    if (!this.mapMode) return;
    this.mapMode = false;
    this.announcement = S.mapOff;
    this.cancelLearn();
    this.#unwatchMap();
  };

  toggleMapMode = (): void => {
    if (this.mapMode) this.exitMapMode();
    else this.enterMapMode();
  };

  /** Selects a target to be mapped by the next message (unlike `learn`, again does not give up). */
  select = (target: string): void => {
    if (this.mapMode) this.learning = target;
  };

  #watchMap(): void {
    const options = { capture: true };
    for (const type of SWALLOWED) {
      document.addEventListener(type, this.#swallow, options);
    }
    document.addEventListener('mousedown', this.#mouseDown, options);
    document.addEventListener('click', this.#click, options);
    document.addEventListener('keydown', this.#mapKey, options);
  }

  #unwatchMap(): void {
    const options = { capture: true };
    for (const type of SWALLOWED) {
      document.removeEventListener(type, this.#swallow, options);
    }
    document.removeEventListener('mousedown', this.#mouseDown, options);
    document.removeEventListener('click', this.#click, options);
    document.removeEventListener('keydown', this.#mapKey, options);
    document.documentElement.removeAttribute('data-midi-map');
  }

  /** The element in the event's path that declares a target (not one of the mode's own parts). */
  #targetOf(event: Event): HTMLElement | null {
    const node = event.target;
    if (!(node instanceof Element) || node.closest(UI_SELECTOR)) return null;
    return node.closest<HTMLElement>(TARGET_SELECTOR);
  }

  /** (no preventDefault: a touch that starts on a mappable element can still scroll) */
  #swallow = (event: Event): void => {
    if (this.#targetOf(event)) event.stopPropagation();
  };

  /** A mouse press would focus and, on a select, open it; neither happens. */
  #mouseDown = (event: Event): void => {
    if (!this.#targetOf(event)) return;
    event.stopPropagation();
    event.preventDefault();
  };

  #click = (event: Event): void => {
    const target = this.#targetOf(event);
    if (target) {
      event.stopPropagation();
      event.preventDefault();
      this.select(target.getAttribute(MIDI_TARGET_ATTR)!);
      return;
    }
    const node = event.target;
    if (node instanceof Element && !node.closest(UI_SELECTOR)) {
      // empty space: nothing is selected
      this.learning = null;
    }
  };

  #mapKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      // (a popup that is open closes first: its own handler hears this Esc)
      if (document.querySelector(`[${ESCAPE_FIRST_ATTR}]`)) return;
      event.stopPropagation();
      this.exitMapMode();
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      const selected = this.learning;
      const inTarget = this.#targetOf(event) !== null;
      if (
        selected !== null &&
        this.mappingOf(selected) &&
        (inTarget || !isEditable(event.target))
      ) {
        event.stopPropagation();
        event.preventDefault();
        this.remove(selected);
      }
      return;
    }
    const target = this.#targetOf(event);
    if (!target || event.key === 'Tab') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    event.stopPropagation();
    event.preventDefault();
    if (event.key === 'Enter' || event.key === ' ') {
      this.select(target.getAttribute(MIDI_TARGET_ATTR)!);
    }
  };

  /**
   * The entries a target's context menu has: Learn MIDI (or its cancelling), and where it is mapped, its
   * source with Remove. Where MIDI is not available, one disabled entry says so.
   */
  menuItems(target: string, prefix = ''): MenuItem[] {
    if (!this.midi.usable) {
      return [
        {
          id: `${prefix}midi-learn`,
          label: S.unavailable,
          disabled: true,
          separated: true,
        },
      ];
    }
    const mapped = this.mappingOf(target);
    const items: MenuItem[] = [
      this.learning === target
        ? {
            id: `${prefix}midi-learn`,
            label: S.cancelLearn,
            separated: true,
            onSelect: this.cancelLearn,
          }
        : {
            id: `${prefix}midi-learn`,
            label: S.learn,
            separated: true,
            onSelect: () => this.learn(target),
          },
    ];
    if (mapped) {
      items.push({
        id: `${prefix}midi-remove`,
        label: S.mappedItem(describeSource(mapped.source)),
        onSelect: () => this.remove(target),
      });
    }
    return items;
  }

  /** The entries for several targets in one menu (a channel strip's four, the transport's two): each under its name. */
  sectionItems(
    sections: readonly { name: string; target: string }[],
  ): MenuItem[] {
    if (sections.length === 1) return this.menuItems(sections[0]!.target);
    return sections.flatMap(({ name, target }, at) => [
      { id: `head-${target}`, label: name, heading: true, separated: at > 0 },
      ...this.menuItems(target, `${target}-`).map((item) => ({
        ...item,
        separated: false,
      })),
    ]);
  }

  // --- messages ------------------------------------------------------------------------------------

  #lookupTable(): Map<string, string> {
    const mappings = this.mappings;
    if (this.#lookup?.for !== mappings) {
      this.#lookup = {
        for: mappings,
        map: new Map(
          mappings.map((item) => [sourceKey(item.source), item.target]),
        ),
      };
    }
    return this.#lookup.map;
  }

  #handle(message: MidiMessage): void {
    const learning = this.learning;
    if (learning !== null) {
      const source = sourceOf(message);
      // In map mode the selected target stays selected once it is mapped, and from then on a source that
      // is mapped already keeps driving what it drives; only a new source moves the mapping.
      const settled =
        this.mapMode &&
        this.mappingOf(learning) !== undefined &&
        (source === null || this.#lookupTable().has(sourceKey(source)));
      if (!settled) {
        if (!source) return;
        if (!this.mapMode) this.cancelLearn();
        this.project.apply({
          type: 'setMidiMapping',
          mapping: { target: learning, source },
        });
        return;
      }
    }
    // a note off finds the mapping its note on found: a mapped note is the mapping's, not played
    const source =
      message.kind === 'noteOff'
        ? {
            kind: 'note' as const,
            number: message.note,
            channel: message.channel,
          }
        : sourceOf(message);
    const target = source
      ? this.#lookupTable().get(sourceKey(source))
      : undefined;
    if (target !== undefined) {
      if (message.kind !== 'noteOff') this.#perform(target, message);
      return;
    }
    if (message.kind === 'noteOn' || message.kind === 'noteOff') {
      this.#note(message);
    }
  }

  /** The name of the undo step a run of messages on one target belongs to. */
  #group(target: string): string {
    const now = this.now();
    const last = this.#last.get(target);
    this.#last.set(target, now);
    let run = this.#runs.get(target);
    if (run === undefined || last === undefined || now - last > MIDI_PAUSE_MS) {
      run = ++this.#run;
      this.#runs.set(target, run);
    }
    return `midi ${target} ${run}`;
  }

  /** A switch is thrown by a note, a program, or a controller crossing up through the middle. */
  #thrown(target: string, message: MidiMessage): boolean {
    if (message.kind !== 'cc') return true;
    const before = this.#edge.get(target) ?? 0;
    this.#edge.set(target, message.value);
    return message.value >= SWITCH_ON && before < SWITCH_ON;
  }

  #perform(key: string, message: MidiMessage): void {
    const target = parseTarget(key);
    if (!target) return;
    const raw = valueOfMessage(message);
    switch (target.kind) {
      case 'control':
        return this.#control(key, target, message, raw);
      case 'strip':
        return this.#strip(key, target, message, raw);
      case 'transport':
        if (!this.#thrown(key, message)) return;
        if (target.action === 'play') this.audio.play();
        else this.audio.stop();
        return;
      case 'snapshot':
        if (!this.#thrown(key, message)) return;
        this.snapshots.recall(target.id);
        return;
      case 'sequence':
        return this.#sequence(key, target, message, raw);
    }
  }

  /** A sequence card's control: the card's own operation, in one undo step per run of messages. */
  #sequence(
    key: string,
    target: Extract<MidiTarget, { kind: 'sequence' }>,
    message: MidiMessage,
    raw: number,
  ): void {
    const grid = this.audio
      .stepGrids(target.scope)
      .find((candidate) => candidate.name === target.sequence);
    if (!grid) return;
    if (SEQUENCE_OPTIONS[target.option].kind === 'trigger') {
      if (!this.#thrown(key, message)) return;
      useGridTool(
        this.audio,
        target.scope,
        grid,
        target.option as 'left' | 'right' | 'reverse' | 'invert',
        `midi ${key} ${++this.#run}`,
      );
      return;
    }
    moveSequenceOption(
      this.audio,
      target.scope,
      grid,
      target.option,
      Math.min(Math.max(raw, 0), MIDI_MAX) / MIDI_MAX,
      this.#group(key),
    );
  }

  #control(
    key: string,
    target: Extract<MidiTarget, { kind: 'control' }>,
    message: MidiMessage,
    raw: number,
  ): void {
    const control = this.audio
      .allControls(target.scope)
      .find((candidate) => candidate.key === target.key);
    if (!control) return;
    if (control.meta.kind === 'boolean') {
      if (!this.#thrown(key, message)) return;
      this.audio.setControl(target.scope, target.key, control.value !== true);
      return;
    }
    const value = scaleToControl(control, raw);
    if (value === undefined || value === control.value) return;
    this.audio.setControl(target.scope, target.key, value, this.#group(key));
  }

  #strip(
    key: string,
    target: Extract<MidiTarget, { kind: 'strip' }>,
    message: MidiMessage,
    raw: number,
  ): void {
    const track = this.project.doc.tracks.find(
      (item) => item.id === target.track,
    );
    if (!track) return;
    const position = raw / MIDI_MAX;
    switch (target.part) {
      case 'level':
        this.project.apply(
          {
            type: 'setTrackLevel',
            id: track.id,
            level: LEVEL.toValue(position),
          },
          { group: this.#group(key) },
        );
        return;
      case 'pan':
        this.project.apply(
          { type: 'setTrackPan', id: track.id, pan: PAN.toValue(position) },
          { group: this.#group(key) },
        );
        return;
      case 'mute':
        if (!this.#thrown(key, message)) return;
        this.project.apply({
          type: 'setTrackMute',
          id: track.id,
          mute: !track.mute,
        });
        return;
      case 'solo':
        if (!this.#thrown(key, message)) return;
        this.project.apply({
          type: 'setTrackSolo',
          id: track.id,
          solo: !track.solo,
        });
        return;
    }
  }

  // --- notes ---------------------------------------------------------------------------------------

  /**
   * A note that is nobody's mapping plays the selected track's source: a synth exactly as the on-screen
   * keyboard plays it (audio/notes.ts), held until its note off; a sampler is triggered (its play path
   * takes no pitch, so every note is the same sound). No track, or no source: ignored.
   */
  #note(message: Extract<MidiMessage, { kind: 'noteOn' | 'noteOff' }>): void {
    const scope = this.view.selectedTrack;
    if (scope === undefined) return;
    const sources = this.audio.sources(scope);
    const chosen = this.view.chosenWaveform(scope);
    const source = sources.find((item) => item.key === chosen) ?? sources[0];
    if (!source) return;
    if (message.kind === 'noteOff') {
      const held = this.#held;
      if (
        source.kind !== 'synth' ||
        held?.note !== message.note ||
        held.scope !== scope
      ) {
        return;
      }
      held.token.down = false;
      this.#held = undefined;
      endNote(this.audio, scope, source.synth);
      return;
    }
    if (source.kind === 'waveform') {
      void this.audio.audition(scope, source.nodeId);
      return;
    }
    const token = { down: true };
    if (this.#held) this.#held.token.down = false;
    this.#held = { note: message.note, token, scope };
    startNote(
      this.audio,
      scope,
      source.synth,
      message.note,
      `midi note ${++this.#noteGroup}`,
      () => token.down,
    );
  }
}

declare module '@ember/service' {
  interface Registry {
    'midi-map': MidiMapService;
  }
}
