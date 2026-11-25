import { module, test } from 'qunit';
import { HOST_PAN_ID } from 'client-v2/audio/runner';
import { STARTERS, emptyProject } from 'client-v2/project/starters';
import { PROJECT_SCOPE } from 'client-v2/project/schema';
import { STARTER_TEXTS } from 'client-v2/help/starters-text';
import { rms, startProject } from 'client-v2/tests/helpers/runner';

module('Unit | Starter projects', function () {
  test('every starter has a name and a description', function (assert) {
    assert.deepEqual(
      STARTERS.map((starter) => starter.id).sort(),
      Object.keys(STARTER_TEXTS).sort(),
    );
  });

  for (const starter of STARTERS) {
    test(`${starter.id} builds with no error or warning, and has steps`, async function (assert) {
      const doc = starter.build();
      assert.strictEqual(doc.name, STARTER_TEXTS[starter.id].name);
      const h = await startProject(doc, 1);
      for (const id of [PROJECT_SCOPE, ...doc.tracks.map((t) => t.id)]) {
        assert.strictEqual(h.runner.error(id), null, `${id} has no error`);
        assert.deepEqual(h.runner.warnings(id), [], `${id} has no warnings`);
        assert.true(h.runner.isBuilt(id), `${id} is built`);
      }
      for (const track of doc.tracks) {
        assert.true(
          h.runner.stepGrids(track.id).length > 0,
          `${track.id} has a step grid`,
        );
        assert.true(
          [...h.engine.scope(track.id).select('*')].some(
            (node) => node.id !== HOST_PAN_ID,
          ),
          `${track.id} made nodes`,
        );
      }
    });
  }

  test('sound-rotation makes a sampler for every sound of the pool, none missing; its slider chooses the one the steps play', async function (assert) {
    const doc = STARTERS.find((s) => s.id === 'sound-rotation')!.build();
    const pool = Object.keys(doc.samples);
    const shown: string[] = [];
    const h = await startProject(doc, 3, [], {}, new Map(), {
      showWaveform: (_scope, key) => shown.push(key),
    });
    const samplers = [...h.engine.scope('t-rotation').select('sampler')].sort(
      (a, b) => a.id.localeCompare(b.id),
    );
    assert.deepEqual(
      samplers.map((node) => node.buffer?.key),
      pool,
      'hit0 is sounds()[0], hit1 sounds()[1], ...',
    );
    assert.deepEqual(h.runner.missingSamples(), [], 'no sound missing');
    assert.deepEqual(h.runner.missingFiles(), []);
    assert.strictEqual(h.runner.waveforms('t-rotation').length, pool.length);
    const slider = h.runner
      .allControls('t-rotation')
      .find((control) => control.key === 'pick')!;
    assert.strictEqual(slider.label, 'sound');
    assert.strictEqual(slider.value, 0);
    h.engine.transport.start();
    assert.true(rms(await h.engine.render()) > 0.001, 'it sounds');

    // the slider is a value of the project: moved, it changes which sampler is played
    const played = async (pick: number): Promise<string[]> => {
      const seen: string[] = [];
      (globalThis as unknown as { __rotation: string[] }).__rotation = seen;
      try {
        const noting = {
          ...doc,
          tracks: doc.tracks.map((track) => ({
            ...track,
            script: track.script.replace(
              '.trigger();',
              ".trigger(); __rotation.push('hit' + Math.round(pick.value));",
            ),
          })),
        };
        const again = await startProject(noting, 3);
        again.apply({
          type: 'setControlValue',
          scope: 't-rotation',
          key: 'pick',
          value: pick,
        });
        again.engine.transport.start();
        await again.engine.render();
        assert.strictEqual(
          again.doc.tracks[0]!.values.controls['pick']?.value,
          pick,
          'stored in the project',
        );
      } finally {
        delete (globalThis as unknown as { __rotation?: string[] }).__rotation;
      }
      return seen;
    };
    // its lane: a sampler for each step
    assert.strictEqual(
      h.runner.allControls('t-rotation').find((c) => c.key === 'pick')!.lane
        ?.steps,
      16,
      'the slider has a lane',
    );
    for (const pick of [0, 3]) {
      const seen = await played(pick);
      assert.true(seen.length > 2, `${seen.length} hits`);
      assert.deepEqual([...new Set(seen)], [`hit${pick}`]);
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.strictEqual(
      shown[0],
      '#hit0 › waveform',
      'the editor shows the picked sampler',
    );
    h.apply({
      type: 'setControlValue',
      scope: 't-rotation',
      key: 'pick',
      value: 4,
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.strictEqual(
      shown.at(-1),
      '#hit4 › waveform',
      'and follows the slider',
    );
    assert.true(
      h.runner.waveforms('t-rotation').every((view) => !view.soundStored),
      'nothing stored: the script chooses',
    );
  });

  test('the empty project has no tracks and builds', async function (assert) {
    const h = await startProject(emptyProject(), 1);
    assert.strictEqual(h.runner.error(PROJECT_SCOPE), null);
  });
});
