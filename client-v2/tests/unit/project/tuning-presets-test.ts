import { module, test } from 'qunit';
import { chords, scales, semitonesToSpeed } from 'cracked-up/util';
import {
  harmoniserTrack,
  tunedSamplerTrack,
} from 'client-v2/project/tuning-presets';
import { withLane, withPattern } from 'client-v2/project/default-project';
import {
  renderTrack,
  strengthAt,
  strongestPartial,
  withValues,
} from 'client-v2/tests/helpers/preset-render';
import { rms } from 'client-v2/tests/helpers/runner';

/** The cowbell's stronger tone, measured (see BUILT_IN_SAMPLES): the upper of its two. */
const HIGH = 813;

module('Unit | Track presets | Tuning', function () {
  test('Tuned sampler: two steps whose degrees differ are the interval of the scale apart', async function (assert) {
    const major = scales('major');
    // one hit, on step 0, with a degree: the cowbell's strongest partial then, in Hz
    const sound = async (
      degree: number,
      values: Record<string, number> = {},
    ): Promise<number> => {
      const one = withLane(
        withPattern(tunedSamplerTrack(''), 'steps', [1, 0, 0, 0, 0, 0, 0, 0]),
        'degree',
        [degree, null, null, null, null, null, null, null],
        0,
      );
      const buffer = await renderTrack(withValues(one, values), 3);
      assert.true(rms(buffer, 0, 0.3) > 0.003, `degree ${degree} sounds`);
      // (not step 0 itself: the first step is quieter while the strip fades in, but its pitch is the same)
      return strongestPartial(buffer, 0.05, 0.25, 500, 3500);
    };
    const first = await sound(0);
    assert.true(
      Math.abs(first / HIGH - 1) < 0.03,
      `the bell’s own pitch (${first})`,
    );
    // degree 4 of the major scale is 7 semitones up (a fifth)
    const fifth = await sound(4);
    assert.true(
      Math.abs(fifth / first - semitonesToSpeed(major[4]!)) < 0.01,
      `degree 4 is ${major[4]} semitones up (${fifth / first})`,
    );
    // degree 7 is the octave
    const octave = await sound(7);
    assert.true(
      Math.abs(octave / first - 2) < 0.02,
      'degree 7 is an octave up',
    );
    // the scale slider: degree 2 is a major third (4) in major, a minor third (3) in minor
    const major3 = await sound(2);
    const minor3 = await sound(2, { scale: 1 });
    assert.true(
      Math.abs(major3 / first - semitonesToSpeed(4)) < 0.01,
      'a major third in major',
    );
    assert.true(
      Math.abs(minor3 / first - semitonesToSpeed(scales('minor')[2]!)) < 0.01,
      'a minor third once the scale control says minor',
    );
    // the transpose control moves everything
    const up = await sound(0, { transpose: 5 });
    assert.true(Math.abs(up / first - semitonesToSpeed(5)) < 0.01, 'transpose');
  });

  test('Tuned sampler: the tune is in its lane, one degree per step', async function (assert) {
    const track = tunedSamplerTrack('');
    const heard = await renderTrack(track, 2);
    assert.true(rms(heard) > 0.003, 'it sounds');
    const at = (step: number): number =>
      strongestPartial(heard, step * 0.25 + 0.03, 0.2, 500, 3500);
    // C C G G A A: steps 2 and 3 are a fifth above steps 0 and 1, steps 4 and 5 a tone above those
    const ratio = at(2) / at(1);
    assert.true(
      Math.abs(ratio - semitonesToSpeed(7)) < 0.02,
      `step 2 is a fifth above step 1 (${ratio})`,
    );
    assert.true(Math.abs(at(3) / at(2) - 1) < 0.01, 'steps 2 and 3 repeat');
    assert.true(
      Math.abs(at(4) / at(3) - semitonesToSpeed(2)) < 0.02,
      'step 4 is a tone above step 3',
    );
  });

  test('Harmoniser: one hit sounds every note of the chord at once, with per-trigger speed on one unchoked sampler', async function (assert) {
    const hit = (values: Record<string, number>, root: number) =>
      renderTrack(
        withValues(
          withLane(
            withPattern(harmoniserTrack(''), 'steps', [1, 0, 0, 0]),
            'root',
            [root, null, null, null],
            0,
          ),
          values,
        ),
        3,
      );
    const buffer = await hit({}, 7);
    // partials of every voice: the upper tone of the cowbell at each chord note
    const partial = (semitones: number): number =>
      strengthAt(buffer, 0.05, 0.3, HIGH * semitonesToSpeed(semitones));
    const notes = chords('major').map((n) => n + 7);
    const between = strengthAt(
      buffer,
      0.05,
      0.3,
      HIGH * semitonesToSpeed(7 + 2),
    );
    for (const n of notes) {
      assert.true(
        partial(n) > 3 * between,
        `the voice at ${n} semitones is there`,
      );
    }
    // the chord control: minor has its third a semitone lower
    const minor = await hit({ chord: 1 }, 7);
    const third = (b: AudioBuffer, n: number): number =>
      strengthAt(b, 0.05, 0.3, HIGH * semitonesToSpeed(n));
    assert.true(third(minor, 7 + 3) > 3 * third(minor, 7 + 4), 'minor third');
    assert.true(third(buffer, 7 + 4) > 3 * third(buffer, 7 + 3), 'major third');
    // the voices do not choke each other: all of them at once, not the last alone
    assert.true(
      partial(notes[0]!) > 0.5 * partial(notes[2]!),
      'the first voice was not cut',
    );
  });

  test('Harmoniser: the root follows the lane, one chord per step', async function (assert) {
    const heard = await renderTrack(harmoniserTrack(''), 4);
    // step n starts at n seconds (a half note at 120 bpm); the roots are 0, 5, 7, 5 semitones
    const strongest = [0, 1, 2, 3].map((n) =>
      strongestPartial(heard, n + 0.05, 0.3, 500, 3500),
    );
    assert.true(strongest.every((hz) => hz > 400));
    assert.true(
      Math.abs(strongest[1]! / strongest[0]! - strongest[3]! / strongest[0]!) <
        0.01,
      'steps 1 and 3 are the same chord',
    );
    assert.notStrictEqual(
      strongest[2],
      strongest[1],
      'and the third step is another',
    );
  });
});
