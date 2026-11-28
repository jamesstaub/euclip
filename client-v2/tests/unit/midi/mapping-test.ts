import { module, test } from 'qunit';
import {
  controlTarget,
  describeSource,
  parseTarget,
  sequenceTarget,
  scaleToControl,
  snapshotTarget,
  sourceOf,
  stripTarget,
  transportTarget,
} from 'client-v2/midi/mapping';
import { controlKey } from 'client-v2/project/schema';
import type { ControlView } from 'client-v2/audio/runner';

const view = (
  meta: ControlView['meta'],
  mode: ControlView['mode'] = 'linear',
): Pick<ControlView, 'meta' | 'mode'> => ({ meta, mode });

module('Unit | MIDI | mapping', function () {
  test('target keys: the format, and the way back', function (assert) {
    const key = controlKey('#filter', 'frequency');
    assert.strictEqual(
      controlTarget('t-kick', key),
      'control:t-kick:#filter › frequency',
    );
    assert.strictEqual(stripTarget('t-kick', 'mute'), 'strip:t-kick:mute');
    assert.strictEqual(transportTarget('play'), 'transport:play');
    assert.strictEqual(snapshotTarget('snap_2'), 'snapshot:snap_2');
    assert.deepEqual(parseTarget(controlTarget('project', key)), {
      kind: 'control',
      scope: 'project',
      key,
    });
    assert.deepEqual(parseTarget('strip:t-a:level'), {
      kind: 'strip',
      track: 't-a',
      part: 'level',
    });
    assert.deepEqual(parseTarget('transport:stop'), {
      kind: 'transport',
      action: 'stop',
    });
    assert.deepEqual(parseTarget('snapshot:snap_2'), {
      kind: 'snapshot',
      id: 'snap_2',
    });
    for (const bad of ['', 'nope:x', 'strip:t-a:volume', 'transport:rec']) {
      assert.strictEqual(parseTarget(bad), null, bad);
    }
  });

  test('sequence keys: scope, sequence name, option; the name may hold a colon, the option must be a known one', function (assert) {
    assert.strictEqual(
      sequenceTarget('t-kick', 'fills', 'swing'),
      'sequence:t-kick:fills:swing',
    );
    assert.deepEqual(parseTarget('sequence:t-kick:fills:swing'), {
      kind: 'sequence',
      scope: 't-kick',
      sequence: 'fills',
      option: 'swing',
    });
    assert.deepEqual(parseTarget('sequence:project:a:b:hits'), {
      kind: 'sequence',
      scope: 'project',
      sequence: 'a:b',
      option: 'hits',
    });
    for (const bad of [
      'sequence:',
      'sequence:t-kick',
      'sequence:t-kick:fills',
      'sequence:t-kick:fills:nonsense',
      'sequence::fills:length',
      'sequence:t-kick::length',
    ]) {
      assert.strictEqual(parseTarget(bad), null, bad);
    }
  });

  test('a note on, a control change and a program change can be learned; a note off cannot', function (assert) {
    assert.deepEqual(
      sourceOf({ kind: 'noteOn', channel: 2, note: 60, velocity: 9 }),
      { kind: 'note', number: 60, channel: 2 },
    );
    assert.deepEqual(
      sourceOf({ kind: 'cc', channel: 1, controller: 21, value: 3 }),
      { kind: 'cc', number: 21, channel: 1 },
    );
    assert.strictEqual(
      sourceOf({ kind: 'noteOff', channel: 1, note: 60, velocity: 0 }),
      null,
    );
    assert.strictEqual(
      describeSource({ kind: 'cc', number: 21, channel: 1 }),
      'CC 21 ch 1',
    );
  });

  test('a controller scales across a number control’s range, to its min and max', function (assert) {
    const meta = { kind: 'number', unit: 'none', min: 200, max: 400 } as const;
    assert.strictEqual(scaleToControl(view(meta), 0), 200);
    assert.strictEqual(scaleToControl(view(meta), 127), 400);
    assert.strictEqual(scaleToControl(view(meta), 63.5), 300);
  });

  test('a stepped control moves in whole steps', function (assert) {
    const meta = {
      kind: 'number',
      unit: 'none',
      min: 0,
      max: 10,
      step: 2,
    } as const;
    for (let raw = 0; raw <= 127; raw++) {
      const value = scaleToControl(view(meta, 'stepped'), raw) as number;
      const inRange = value >= 0 && value <= 10;
      assert.true(inRange, `${raw} gives ${value}`);
      assert.strictEqual(value % 2, 0, `${raw} is a whole step`);
    }
    assert.strictEqual(scaleToControl(view(meta, 'stepped'), 127), 10);
  });

  test('a select steps through its values across the range; a toggle is on from 64', function (assert) {
    const meta = {
      kind: 'choice',
      choices: ['lowpass', 'highpass', 'bandpass'],
    } as const;
    assert.strictEqual(scaleToControl(view(meta), 0), 'lowpass');
    assert.strictEqual(scaleToControl(view(meta), 42), 'lowpass');
    assert.strictEqual(scaleToControl(view(meta), 43), 'highpass');
    assert.strictEqual(scaleToControl(view(meta), 127), 'bandpass');
    assert.false(scaleToControl(view({ kind: 'boolean' }), 63));
    assert.true(scaleToControl(view({ kind: 'boolean' }), 64));
  });
});
