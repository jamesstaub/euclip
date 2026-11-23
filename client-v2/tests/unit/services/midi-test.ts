import { module, test } from 'qunit';
import { settled } from '@ember/test-helpers';
import { setupTest } from 'client-v2/tests/helpers';
import {
  CC,
  FakeAccess,
  FakeInput,
  NOTE_ON,
} from 'client-v2/tests/helpers/midi';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import type { MidiMessage } from 'client-v2/midi/messages';

module('Unit | Service | midi', function (hooks) {
  setupTest(hooks);

  test('without Web MIDI the service says unavailable, and asks for nothing', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    midi.requestAccess = null;
    assert.strictEqual(midi.status, 'unavailable');
    assert.false(midi.usable);
    await midi.request();
    assert.strictEqual(midi.status, 'unavailable');
    assert.deepEqual(midi.inputs, []);
  });

  test('nothing is asked until request() is called; a refusal is "denied"', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    let asked = 0;
    midi.requestAccess = () => {
      asked++;
      return Promise.reject(new Error('refused'));
    };
    assert.strictEqual(midi.status, 'idle');
    assert.true(midi.usable);
    assert.strictEqual(asked, 0, 'not on load');
    await midi.request();
    assert.strictEqual(asked, 1);
    assert.strictEqual(midi.status, 'denied');
    assert.false(midi.usable);
  });

  test('inputs that are there, that appear and that disappear while it is open', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    const pad = new FakeInput('a', 'Pad');
    const keys = new FakeInput('b', 'Keys');
    const access = new FakeAccess(pad);
    midi.requestAccess = () => Promise.resolve(access);
    await midi.request();
    assert.strictEqual(midi.status, 'ready');
    assert.deepEqual(
      midi.inputs.map((input) => input.name),
      ['Pad'],
    );
    access.plug(keys);
    assert.deepEqual(
      midi.inputs.map((input) => input.name),
      ['Pad', 'Keys'],
    );
    const heard: MidiMessage[] = [];
    midi.subscribe((message) => heard.push(message));
    keys.send(...NOTE_ON(1, 60));
    assert.strictEqual(heard.length, 1, 'the new input is listened to');
    access.unplug(keys);
    assert.deepEqual(
      midi.inputs.map((input) => input.name),
      ['Pad'],
    );
    assert.strictEqual(keys.onmidimessage, null, 'and let go when it is gone');
    access.plug(keys);
    keys.send(...NOTE_ON(1, 61));
    assert.strictEqual(heard.length, 2, 'it comes back');
  });

  test('an input can be off, or listened to on one channel; the setting is kept by name and manufacturer', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    const view = this.owner.lookup('service:view');
    const pad = new FakeInput('a', 'Pad', 'Acme');
    midi.requestAccess = () => Promise.resolve(new FakeAccess(pad));
    await midi.request();
    const heard: MidiMessage[] = [];
    const blinks: string[] = [];
    midi.subscribe((message) => heard.push(message));
    midi.onActivity((id) => blinks.push(id));
    const key = midi.inputs[0]!.key;

    pad.send(...CC(3, 1, 10));
    assert.strictEqual(heard.length, 1, 'on, on every channel, by default');

    view.setMidiPort(key, { channel: 2 });
    pad.send(...CC(3, 1, 10));
    pad.send(...CC(2, 1, 10));
    assert.strictEqual(heard.length, 2, 'only channel 2 gets through');

    view.setMidiPort(key, { on: false });
    pad.send(...CC(2, 1, 10));
    assert.strictEqual(heard.length, 2, 'off');
    assert.strictEqual(blinks.length, 4, 'but its mark still blinks');
    pad.send(0xf8);
    assert.strictEqual(blinks.length, 4, 'the clock is not activity');

    const stored = JSON.parse(
      window.localStorage.getItem(VIEW_STORAGE_KEY) ?? '{}',
    ) as { midiPorts: Record<string, unknown> };
    assert.deepEqual(stored.midiPorts[key], { on: false, channel: 2 });
    assert.true(key.includes('Pad'), 'by name');
    assert.true(key.includes('Acme'), 'and manufacturer');
  });

  for (const state of ['granted', 'prompt', 'denied', null, 'throws']) {
    test(`reconnect on load with the permission ${state}: only "granted" goes live, and nothing else asks`, async function (assert) {
      const midi = this.owner.lookup('service:midi');
      let asked = 0;
      midi.requestAccess = () => {
        asked++;
        return Promise.resolve(new FakeAccess(new FakeInput('a', 'Pad')));
      };
      midi.permission = () =>
        state === 'throws'
          ? Promise.reject(new Error('unsupported'))
          : Promise.resolve(state);
      await midi.reconnect(true);
      assert.strictEqual(asked, state === 'granted' ? 1 : 0);
      assert.strictEqual(midi.status, state === 'granted' ? 'ready' : 'idle');
      assert.strictEqual(midi.inputs.length, state === 'granted' ? 1 : 0);
    });
  }

  test('reconnect needs a mapping or MIDI used here before', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    const view = this.owner.lookup('service:view');
    let asked = 0;
    midi.requestAccess = () => {
      asked++;
      return Promise.resolve(new FakeAccess());
    };
    midi.permission = () => Promise.resolve('granted');
    await midi.reconnect(false);
    assert.strictEqual(asked, 0, 'no mapping, never used');
    view.markMidiOpened();
    await midi.reconnect(false);
    assert.strictEqual(asked, 1, 'used before');
    const stored = JSON.parse(
      window.localStorage.getItem(VIEW_STORAGE_KEY) ?? '{}',
    ) as { midiOpened?: boolean };
    assert.true(stored.midiOpened);
  });

  test('opening a project with mappings reconnects', async function (assert) {
    const midi = this.owner.lookup('service:midi');
    const project = this.owner.lookup('service:project');
    const map = this.owner.lookup('service:midi-map');
    let asked = 0;
    midi.requestAccess = () => {
      asked++;
      return Promise.resolve(new FakeAccess());
    };
    midi.permission = () => Promise.resolve('granted');
    project.apply({
      type: 'setMidiMapping',
      mapping: {
        target: 'transport:play',
        source: { kind: 'cc', number: 1, channel: 1 },
      },
    });
    const id = await project.newProject({ ...project.doc });
    await project.openProject(id);
    await project.newProject({ ...project.doc });
    await settled();
    assert.strictEqual(map.mappings.length, 1);
    assert.strictEqual(asked, 1, 'asked once, silently');
  });
});
