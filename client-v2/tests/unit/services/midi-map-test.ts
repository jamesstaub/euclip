import { module, test } from 'qunit';
import { settled } from '@ember/test-helpers';
import { setupTest } from 'client-v2/tests/helpers';
import {
  CC,
  FakeAccess,
  FakeInput,
  NOTE_OFF,
  NOTE_ON,
  PROGRAM,
} from 'client-v2/tests/helpers/midi';
import {
  controlTarget,
  snapshotTarget,
  stripTarget,
  transportTarget,
} from 'client-v2/midi/mapping';
import { MIDI_PAUSE_MS } from 'client-v2/services/midi-map';
import { newSynthTrack } from 'client-v2/project/default-project';
import { controlKey } from 'client-v2/project/schema';
import { MIDI_STRINGS } from 'client-v2/midi/strings';
import type { ControlView } from 'client-v2/audio/runner';
import type Owner from '@ember/owner';

const KICK = 't-kick';
const CUTOFF = controlKey('#filter', 'frequency');
const FILTER_TYPE = controlKey('#filter', 'type');
const LOOP = controlKey('#sampler', 'loop');

async function setup(owner: Owner) {
  const audio = owner.lookup('service:audio');
  const project = owner.lookup('service:project');
  const midi = owner.lookup('service:midi');
  const map = owner.lookup('service:midi-map');
  const view = owner.lookup('service:view');
  const snapshots = owner.lookup('service:snapshots');
  const pad = new FakeInput('a', 'Pad');
  midi.requestAccess = () => Promise.resolve(new FakeAccess(pad));
  await audio.boot();
  await audio.runner!.samplesReady();
  const kick = project.tracks.find((track) => track.id === KICK)!;
  project.apply({
    type: 'setScript',
    scope: KICK,
    script: `${kick.script}\ntoggle('#sampler', 'loop');`,
  });
  await audio.runNow(KICK);
  await settled();
  await midi.request();
  let t = 1000;
  map.now = () => t;
  const wait = (ms: number) => {
    t += ms;
  };
  const control = (key: string) =>
    audio.allControls(KICK).find((candidate) => candidate.key === key)!;
  const sourceOf = (target: string) =>
    project.doc.midiMappings.find((item) => item.target === target)?.source;
  /** Learns a target from the next message the pad sends. */
  const learn = (target: string, ...bytes: number[]) => {
    map.learn(target);
    pad.send(...bytes);
  };
  return {
    audio,
    project,
    midi,
    map,
    view,
    snapshots,
    pad,
    wait,
    control,
    sourceOf,
    learn,
  };
}

module('Unit | Service | midi-map', function (hooks) {
  setupTest(hooks);

  test('learn: a slider, a toggle, a select, the strip, the transport and a snapshot each take the next message', async function (assert) {
    const h = await setup(this.owner);
    const snap = h.snapshots.take();
    const targets: [string, number[], string][] = [
      [controlTarget(KICK, CUTOFF), CC(1, 21, 5), 'cc'],
      [controlTarget(KICK, LOOP), NOTE_ON(1, 40), 'note'],
      [controlTarget(KICK, FILTER_TYPE), CC(1, 22, 5), 'cc'],
      [stripTarget(KICK, 'level'), CC(1, 23, 5), 'cc'],
      [stripTarget(KICK, 'pan'), CC(1, 24, 5), 'cc'],
      [stripTarget(KICK, 'mute'), NOTE_ON(1, 41), 'note'],
      [stripTarget(KICK, 'solo'), NOTE_ON(1, 42), 'note'],
      [transportTarget('play'), PROGRAM(1, 1), 'program'],
      [transportTarget('stop'), PROGRAM(1, 2), 'program'],
      [snapshotTarget(snap), CC(2, 30, 5), 'cc'],
    ];
    for (const [target, bytes, kind] of targets) {
      h.learn(target, ...bytes);
      assert.strictEqual(
        h.map.learning,
        null,
        `${target} is no longer waiting`,
      );
      assert.strictEqual(h.sourceOf(target)?.kind, kind, target);
    }
    assert.strictEqual(h.project.doc.midiMappings.length, targets.length);
    assert.strictEqual(
      h.sourceOf(snapshotTarget(snap))?.channel,
      2,
      'the channel is part of the source',
    );
  });

  test('choosing Learn again, or Escape, gives up; a message then does nothing to the project', async function (assert) {
    const h = await setup(this.owner);
    const target = controlTarget(KICK, CUTOFF);
    h.map.learn(target);
    h.map.learn(target);
    assert.strictEqual(h.map.learning, null, 'again: cancelled');
    h.map.learn(target);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    assert.strictEqual(h.map.learning, null, 'Escape: cancelled');
    h.pad.send(...CC(1, 21, 5));
    assert.deepEqual(h.project.doc.midiMappings, []);
  });

  test('a message already mapped elsewhere moves to the new target; a target learned again takes the new message', async function (assert) {
    const h = await setup(this.owner);
    const a = controlTarget(KICK, CUTOFF);
    const b = stripTarget(KICK, 'level');
    h.learn(a, ...CC(1, 21, 5));
    h.learn(b, ...CC(1, 21, 6));
    assert.strictEqual(h.sourceOf(a), undefined, 'the first lost it');
    assert.deepEqual(h.sourceOf(b), { kind: 'cc', number: 21, channel: 1 });
    h.learn(b, ...CC(1, 30, 6));
    assert.deepEqual(h.sourceOf(b), { kind: 'cc', number: 30, channel: 1 });
    assert.strictEqual(h.project.doc.midiMappings.length, 1);
  });

  test('a controller moves a slider across its range, by the same path as a drag', async function (assert) {
    const h = await setup(this.owner);
    const target = controlTarget(KICK, CUTOFF);
    h.learn(target, ...CC(1, 21, 0));
    const meta = h.control(CUTOFF).meta;
    assert.strictEqual(meta.kind, 'number');
    const { min, max } = meta as { min: number; max: number };
    h.pad.send(...CC(1, 21, 127));
    assert.strictEqual(
      h.project.tracks.find((t) => t.id === KICK)!.values.controls[CUTOFF]
        ?.value,
      h.control(CUTOFF).value,
    );
    assert.strictEqual(h.control(CUTOFF).value, max, '127 is the maximum');
    h.pad.send(...CC(1, 21, 0));
    assert.strictEqual(h.control(CUTOFF).value, min, '0 is the minimum');
    h.pad.send(...CC(2, 21, 127));
    assert.strictEqual(
      h.control(CUTOFF).value,
      min,
      'another channel is another message',
    );
  });

  test('a run of controller messages is one step to undo, ended by a pause', async function (assert) {
    const h = await setup(this.owner);
    const target = controlTarget(KICK, CUTOFF);
    const start = h.project.doc;
    h.learn(target, ...CC(1, 21, 0));
    const before = h.control(CUTOFF).value;
    for (let value = 10; value <= 100; value += 10) {
      h.pad.send(...CC(1, 21, value));
      h.wait(20);
    }
    const first = h.control(CUTOFF).value;
    assert.notStrictEqual(first, before);
    h.wait(MIDI_PAUSE_MS + 1);
    h.pad.send(...CC(1, 21, 120));
    h.wait(20);
    h.pad.send(...CC(1, 21, 125));
    const second = h.control(CUTOFF).value;
    assert.notStrictEqual(second, first);

    h.project.undo();
    assert.strictEqual(
      h.control(CUTOFF).value,
      first,
      'the second run is one step',
    );
    h.project.undo();
    assert.strictEqual(
      h.control(CUTOFF).value,
      before,
      'the first run is one step',
    );
    h.project.undo();
    assert.deepEqual(
      h.project.doc.midiMappings,
      [],
      'the mapping is a step of its own',
    );
    assert.strictEqual(h.project.doc, start, 'and nothing else was recorded');
  });

  test('a level and a pan are scaled and coalesced the same way', async function (assert) {
    const h = await setup(this.owner);
    h.learn(stripTarget(KICK, 'level'), ...CC(1, 7, 0));
    h.learn(stripTarget(KICK, 'pan'), ...CC(1, 10, 0));
    const track = () => h.project.tracks.find((t) => t.id === KICK)!;
    h.pad.send(...CC(1, 10, 0));
    assert.strictEqual(track().pan, -1);
    h.pad.send(...CC(1, 10, 127));
    assert.strictEqual(track().pan, 1);
    h.pad.send(...CC(1, 7, 127));
    assert.strictEqual(track().level, 1.5, 'the top of the fader');
    h.project.undo();
    assert.strictEqual(track().level, 1, 'the level run is one step');
    h.project.undo();
    assert.strictEqual(track().pan, 0, 'and so is the pan run');
  });

  test('a toggle, mute and solo flip on a controller rising through 64, and on a note on', async function (assert) {
    const h = await setup(this.owner);
    h.learn(controlTarget(KICK, LOOP), ...CC(1, 50, 0));
    h.learn(stripTarget(KICK, 'mute'), ...NOTE_ON(1, 36));
    h.learn(stripTarget(KICK, 'solo'), ...CC(1, 51, 0));
    const was = h.control(LOOP).value;
    h.pad.send(...CC(1, 50, 127));
    assert.strictEqual(
      h.control(LOOP).value,
      !was,
      'flipped on the rising edge',
    );
    h.pad.send(...CC(1, 50, 127));
    h.pad.send(...CC(1, 50, 100));
    assert.strictEqual(
      h.control(LOOP).value,
      !was,
      'not again while it stays up',
    );
    h.pad.send(...CC(1, 50, 0));
    assert.strictEqual(h.control(LOOP).value, !was, 'not on the way down');
    h.pad.send(...CC(1, 50, 64));
    assert.strictEqual(
      h.control(LOOP).value,
      was,
      'flipped again on the next rise',
    );

    const track = () => h.project.tracks.find((t) => t.id === KICK)!;
    h.pad.send(...NOTE_ON(1, 36));
    assert.true(track().mute);
    h.pad.send(...NOTE_OFF(1, 36));
    assert.true(track().mute, 'a note off does nothing');
    h.pad.send(...NOTE_ON(1, 36));
    assert.false(Boolean(track().mute));
    h.pad.send(...CC(1, 51, 127));
    assert.true(track().solo);
  });

  test('a select steps through its values across the controller’s range', async function (assert) {
    const h = await setup(this.owner);
    const choices = ['soft', 'hard', 'fold'];
    let value = 'soft';
    const key = controlKey('#c', 'shape');
    // (no node of the library has a choice parameter: a stand-in control is what the script would declare)
    const fake = {
      key,
      label: 'shape',
      kind: 'select',
      mode: 'linear',
      meta: { kind: 'choice', choices },
      get value() {
        return value;
      },
    } as unknown as ControlView;
    h.audio.allControls = () => [fake];
    const set: unknown[] = [];
    h.audio.setControl = (_scope, _key, next) => {
      set.push(next);
      value = next as string;
    };
    h.learn(controlTarget(KICK, key), ...CC(1, 60, 0));
    for (let raw = 0; raw <= 127; raw++) h.pad.send(...CC(1, 60, raw));
    assert.deepEqual(
      set,
      ['hard', 'fold'],
      'it changes only where the choice does',
    );
    h.pad.send(...CC(1, 60, 0));
    assert.strictEqual(value, 'soft');
  });

  test('Play and Stop fire on a note on, a rising controller and a program change', async function (assert) {
    const h = await setup(this.owner);
    h.learn(transportTarget('play'), ...NOTE_ON(1, 36));
    h.learn(transportTarget('stop'), ...CC(1, 52, 0));
    const calls: string[] = [];
    h.audio.play = () => calls.push('play');
    h.audio.stop = () => calls.push('stop');
    h.pad.send(...NOTE_ON(1, 36));
    h.pad.send(...CC(1, 52, 127));
    h.pad.send(...CC(1, 52, 127));
    h.pad.send(...CC(1, 52, 0));
    h.pad.send(...CC(1, 52, 127));
    assert.deepEqual(calls, ['play', 'stop', 'stop']);
    h.learn(transportTarget('play'), ...PROGRAM(1, 9));
    h.pad.send(...PROGRAM(1, 9));
    assert.deepEqual(calls.slice(3), ['play']);
  });

  test('a snapshot is recalled by its message, with the usual quantise', async function (assert) {
    const h = await setup(this.owner);
    const original = h.control(CUTOFF).value;
    const snap = h.snapshots.take();
    h.audio.setControl(KICK, CUTOFF, 777);
    h.learn(snapshotTarget(snap), ...PROGRAM(1, 3));
    const recalled: string[] = [];
    const recall = h.snapshots.recall.bind(h.snapshots);
    h.snapshots.recall = (id, ...rest) => {
      recalled.push(id);
      return recall(id, ...rest);
    };
    h.pad.send(...PROGRAM(1, 3));
    await settled();
    assert.deepEqual(recalled, [snap]);
    assert.strictEqual(h.control(CUTOFF).value, original, 'stopped: at once');
  });

  test('a snapshot recalled by its message leaves Song when it lands', async function (assert) {
    const h = await setup(this.owner);
    const snap = h.snapshots.take();
    h.project.apply({ type: 'setPlayMode', mode: 'song' });
    h.learn(snapshotTarget(snap), ...PROGRAM(1, 3));
    h.pad.send(...PROGRAM(1, 3));
    await settled();
    assert.strictEqual(h.project.doc.arrangement.mode, 'loop');
  });

  test('a mapped message is not played as a note', async function (assert) {
    const h = await setup(this.owner);
    const played: number[] = [];
    h.audio.playNote = (_s, _n, note) => {
      played.push(note.midi);
      return Promise.resolve(true);
    };
    h.project.apply({ type: 'addTrack', track: newSynthTrack('Synth') });
    const id = h.project.tracks.at(-1)!.id;
    h.view.selectTrack(id);
    await h.audio.runNow(id);
    await settled();
    h.learn(transportTarget('play'), ...NOTE_ON(1, 40));
    h.audio.play = () => undefined;
    h.pad.send(...NOTE_ON(1, 40));
    assert.deepEqual(played, []);
  });

  test('a mapping whose target is gone is kept, and listed as not present; a new project keeps its own', async function (assert) {
    const h = await setup(this.owner);
    h.learn(controlTarget(KICK, CUTOFF), ...CC(1, 21, 0));
    h.learn(
      controlTarget(KICK, controlKey('#nothing', 'gain')),
      ...CC(1, 22, 0),
    );
    const rows = h.map.rows;
    assert.deepEqual(
      rows.map((row) => row.present),
      [true, false],
    );
    assert.strictEqual(h.map.rows[0]!.source, 'CC 21 ch 1');
    h.map.remove(rows[1]!.target);
    assert.strictEqual(h.project.doc.midiMappings.length, 1);
    h.map.removeAll();
    assert.strictEqual(h.project.doc.midiMappings.length, 0);
  });

  test('where MIDI is not available the Learn entry is one disabled line with the words', function (assert) {
    const midi = this.owner.lookup('service:midi');
    midi.requestAccess = null;
    const map = this.owner.lookup('service:midi-map');
    const items = map.menuItems(transportTarget('play'));
    assert.strictEqual(items.length, 1);
    assert.strictEqual(
      items[0]!.label,
      'MIDI is not available in this browser',
    );
    assert.strictEqual(items[0]!.label, MIDI_STRINGS.unavailable);
    assert.true(items[0]!.disabled);
    map.learn(transportTarget('play'));
    assert.strictEqual(map.learning, null, 'it cannot be started');
  });
});

module('Unit | Service | midi-map notes', function (hooks) {
  setupTest(hooks);

  test('a note plays the selected synth through the keyboard’s own function, and its note off releases it', async function (assert) {
    const h = await setup(this.owner);
    h.project.apply({ type: 'addTrack', track: newSynthTrack('Synth') });
    const id = h.project.tracks.at(-1)!.id;
    h.view.selectTrack(id);
    await h.audio.runNow(id);
    await settled();
    const calls: string[] = [];
    h.audio.playNote = (scope, node, note) => {
      calls.push(`play ${scope === id} ${node} ${note.midi} ${note.param}`);
      return Promise.resolve(true);
    };
    h.audio.releaseNote = (scope, node) => {
      calls.push(`release ${scope === id} ${node}`);
    };
    h.pad.send(...NOTE_ON(1, 69, 90));
    await settled();
    assert.deepEqual(calls, ['play true synth 69 frequency']);
    const pitch = h.audio
      .sources(id)
      .find((source) => source.kind === 'synth')!;
    assert.strictEqual(
      pitch.kind === 'synth' ? pitch.synth.pitch?.value : null,
      440,
      'the pitch control is set, as a key press sets it',
    );
    h.pad.send(...NOTE_OFF(1, 70));
    assert.strictEqual(
      calls.length,
      1,
      'another note’s off is not this note’s',
    );
    h.pad.send(...NOTE_OFF(1, 69));
    assert.deepEqual(calls.slice(1), ['release true synth']);
  });

  test('a note on a sampler track triggers the sample (every note, as its play path takes no pitch); no track, no sound', async function (assert) {
    const h = await setup(this.owner);
    h.view.selectTrack(KICK);
    const triggered: string[] = [];
    h.audio.audition = (scope, node, slice) => {
      triggered.push(`${scope} ${node} ${slice}`);
      return Promise.resolve(true);
    };
    h.pad.send(...NOTE_ON(1, 60));
    h.pad.send(...NOTE_ON(1, 64));
    assert.deepEqual(triggered, [
      `${KICK} sampler undefined`,
      `${KICK} sampler undefined`,
    ]);
    h.view.selectedTrack = undefined;
    h.pad.send(...NOTE_ON(1, 60));
    assert.strictEqual(triggered.length, 2, 'nothing selected: ignored');
  });
});
