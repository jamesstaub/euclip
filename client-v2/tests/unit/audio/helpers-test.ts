import { module, test } from 'qunit';
import { builtinHelpers } from 'cracked-up/editor';
import { compile } from 'client-v2/audio/compile';
import type { ScopeApi } from 'cracked-up';

const TUNING_HELPERS = [
  'semitonesToSpeed',
  'speedToSemitones',
  'noteToPitch',
  'noteToFreq',
  'speedBetween',
  'scales',
];

module('Unit | Audio | the library’s helpers in a script', function () {
  test('a script can call the tuning helpers and scales', function (assert) {
    const seen: Record<string, unknown> = {};
    const api = ((): void => undefined) as unknown as ScopeApi &
      Record<string, unknown>;
    api['probe'] = (key: string, value: unknown) => {
      seen[key] = value;
    };
    compile(
      `
      __.probe('speed', semitonesToSpeed(12));
      __.probe('semitones', speedToSemitones(2));
      __.probe('pitch', noteToPitch('A4'));
      __.probe('between', speedBetween('C4', 'C5'));
      __.probe('dorian', scales('dorian'));
    `,
      true,
    )(api, {});
    assert.strictEqual(seen['speed'], 2);
    assert.strictEqual(seen['semitones'], 12);
    assert.strictEqual(typeof seen['pitch'], 'number');
    assert.strictEqual(seen['between'], 2);
    assert.deepEqual(seen['dorian'], [0, 2, 3, 5, 7, 9, 10]);
  });

  test('the editor’s reference lists the tuning helpers', function (assert) {
    const names = new Set(builtinHelpers().map((helper) => helper.name));
    for (const name of TUNING_HELPERS) {
      assert.true(names.has(name), name);
    }
  });
});
