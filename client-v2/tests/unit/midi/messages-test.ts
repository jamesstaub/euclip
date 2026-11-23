import { module, test } from 'qunit';
import { isRealTime, parseMidi } from 'client-v2/midi/messages';

module('Unit | MIDI | messages', function () {
  test('note on and off, with the channel counted from 1', function (assert) {
    assert.deepEqual(parseMidi([0x90, 60, 100]), {
      kind: 'noteOn',
      channel: 1,
      note: 60,
      velocity: 100,
    });
    assert.deepEqual(parseMidi([0x8f, 61, 40]), {
      kind: 'noteOff',
      channel: 16,
      note: 61,
      velocity: 40,
    });
  });

  test('a note on with velocity 0 is a note off', function (assert) {
    assert.deepEqual(parseMidi([0x93, 60, 0]), {
      kind: 'noteOff',
      channel: 4,
      note: 60,
      velocity: 0,
    });
  });

  test('control change and program change', function (assert) {
    assert.deepEqual(parseMidi([0xb1, 21, 127]), {
      kind: 'cc',
      channel: 2,
      controller: 21,
      value: 127,
    });
    assert.deepEqual(parseMidi([0xc2, 5]), {
      kind: 'program',
      channel: 3,
      program: 5,
    });
  });

  test('pitch bend, aftertouch, system messages, clock and broken messages are ignored', function (assert) {
    assert.strictEqual(parseMidi([0xe0, 0, 64]), null, 'pitch bend');
    assert.strictEqual(parseMidi([0xd0, 30]), null, 'channel pressure');
    assert.strictEqual(parseMidi([0xa0, 60, 30]), null, 'key pressure');
    assert.strictEqual(parseMidi([0xf8]), null, 'clock');
    assert.strictEqual(parseMidi([0xf0, 1, 2, 0xf7]), null, 'sysex');
    assert.strictEqual(parseMidi([0x90, 60]), null, 'note with no velocity');
    assert.strictEqual(parseMidi([0xb0, 7]), null, 'cc with no value');
    assert.strictEqual(parseMidi([0xc0]), null, 'program with no number');
    assert.strictEqual(parseMidi([60, 100]), null, 'no status byte');
    assert.strictEqual(parseMidi([]), null, 'nothing');
    assert.true(isRealTime([0xf8]));
    assert.false(isRealTime([0x90, 60, 1]));
  });
});
