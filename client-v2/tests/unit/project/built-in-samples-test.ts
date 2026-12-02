import { module, test } from 'qunit';
import {
  BUILT_IN_SAMPLES,
  SHIPPED_FILES,
  builtInSamples,
  defaultProject,
  withSound,
  newTrack,
} from 'client-v2/project/default-project';
import { rms, startProject } from 'client-v2/tests/helpers/runner';

module('Unit | Built-in sounds', function () {
  test('the cowbell is a shipped mp3, appended last, in every new pool', function (assert) {
    assert.strictEqual(BUILT_IN_SAMPLES.at(-1), 'cowbell');
    assert.deepEqual(Object.keys(builtInSamples()), [...BUILT_IN_SAMPLES]);
    assert.strictEqual(SHIPPED_FILES['cowbell'], 'cowbell.mp3');
    assert.deepEqual(builtInSamples()['cowbell'], {
      url: '/samples/cowbell.mp3',
    });
    assert.deepEqual(Object.keys(defaultProject().samples), [
      ...BUILT_IN_SAMPLES,
    ]);
  });

  test('the cowbell loads, decodes, and sounds', async function (assert) {
    const base = defaultProject();
    const track = withSound(newTrack('bell'), 'cowbell');
    const h = await startProject({ ...base, tracks: [track] }, 2);
    assert.deepEqual(h.runner.missingSamples(), []);
    assert.deepEqual(h.runner.missingFiles(), []);
    assert.strictEqual(h.runner.error(track.id), null);
    assert.true(rms(await h.render()) > 0.001, 'it sounds');
  });
});
