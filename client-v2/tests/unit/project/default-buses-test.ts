import { module, test } from 'qunit';
import {
  SEND_CONTROLS,
  SEND_LINES,
  defaultProject,
} from 'client-v2/project/default-project';
import {
  PROJECT_SCOPE,
  controlKey,
  type ProjectDocument,
} from 'client-v2/project/schema';
import { analyze, isAnalysis } from 'client-v2/script-edit/analyze';
import { rms, startProject } from 'client-v2/tests/helpers/runner';

/** The default project's script before the two effect buses were added: the dry output to match. */
const OLD_SCRIPT = `// Master: every track's \`channel\` arrives at main
__.bus('main')
  .compressor({ id: 'glue', threshold: -18, ratio: 3 });

// Controls
slider(__.bus('main'), 'gain', { label: 'master', default: 0.8 });
slider('#glue', 'threshold');
slider('#glue', 'ratio');
`;

/** The default project with the send idiom added to every track: the sends are at 0. */
function withSends(doc: ProjectDocument): ProjectDocument {
  return {
    ...doc,
    tracks: doc.tracks.map((track) => ({
      ...track,
      script: `${track.script}${SEND_LINES}${SEND_CONTROLS}\n`,
    })),
  };
}

function worst(a: AudioBuffer, b: AudioBuffer): number {
  let max = 0;
  for (let c = 0; c < 2; c++) {
    const x = a.getChannelData(c);
    const y = b.getChannelData(c);
    for (let i = 0; i < x.length; i++) {
      max = Math.max(max, Math.abs(x[i]! - y[i]!));
    }
  }
  return max;
}

module('Unit | Default project buses', function () {
  test('the project builds; reverb and delay are buses with one wet insert, returning to main', async function (assert) {
    const doc = defaultProject();
    const h = await startProject(doc, 1);
    for (const id of [PROJECT_SCOPE, ...doc.tracks.map((t) => t.id)]) {
      assert.strictEqual(h.runner.error(id), null, `${id} has no error`);
      assert.deepEqual(h.runner.warnings(id), [], `${id} has no warnings`);
    }
    const rows = h.runner.chainGraph(PROJECT_SCOPE)!.rows;
    for (const [bus, type] of [
      ['reverb', 'reverb'],
      ['delay', 'delay'],
    ] as const) {
      const row = rows.find((r) => r.bus === bus);
      assert.deepEqual(
        row?.nodes.map((n) => n.type),
        [type],
        `${bus} has one ${type}`,
      );
      assert.deepEqual(row?.destination, { kind: 'bus', name: 'main' });
      assert.strictEqual(
        h.runner.paramValue(
          PROJECT_SCOPE,
          bus === 'reverb' ? 'space' : 'echo',
          'mix',
        ),
        1,
        `${bus} is fully wet`,
      );
    }
    const labels = h.runner.allControls(PROJECT_SCOPE).map((c) => c.label);
    assert.true(labels.includes('reverb return'));
    assert.true(labels.includes('delay return'));
    assert.deepEqual(
      rows.find((r) => r.bus === 'main')?.nodes.map((n) => n.id),
      ['glue'],
      'main is unchanged',
    );
  });

  test('with every send at 0 the project sounds as it did without the buses', async function (assert) {
    const doc = defaultProject();
    const before = await (
      await startProject({ ...doc, script: OLD_SCRIPT }, 2)
    ).render();
    const after = await (await startProject(withSends(doc), 2)).render();
    assert.true(rms(before) > 0.01, 'it sounds');
    // (the renders are read once each, as copies: see `stable`. A browser that farbles audio, as Brave
    // does, changes what a buffer holds with every read, which looked like renders drifting apart by
    // 2e-4. With the copies the two differ by rounding at most.)
    assert.true(worst(before, after) < 1e-6, `${worst(before, after)}`);
    assert.true(Math.abs(rms(before) - rms(after)) < 1e-6, 'no level change');
  });

  for (const bus of ['reverb', 'delay']) {
    test(`a track's ${bus} send knob makes a wet signal; at 0 it makes none`, async function (assert) {
      const doc = withSends(defaultProject());
      const h = await startProject(doc, 2);
      const dry = await h.render();
      const knob = h.runner.allControls('t-snare').find((c) => c.label === bus);
      assert.ok(knob, `the snare has a ${bus} knob`);
      const up = await startProject(
        {
          ...doc,
          tracks: doc.tracks.map((t) =>
            t.id === 't-snare'
              ? {
                  ...t,
                  values: {
                    controls: {
                      ...t.values.controls,
                      [controlKey(`#${bus}-send`, 'gain')]: { value: 0.7 },
                    },
                  },
                }
              : t,
          ),
        },
        2,
      );
      const wet = await up.render();
      assert.true(
        worst(dry, wet) > 0.01,
        `with the send up the output differs (${worst(dry, wet)})`,
      );
    });
  }

  test('the Chain pane reads the send lines', async function (assert) {
    const doc = withSends(defaultProject());
    const h = await startProject(doc, 1);
    const types = h.runner.nodeTypes();
    const ctx = {
      nodeTypes: new Set(types.map((i) => i.type)),
      sourceTypes: new Set(['sampler']),
    };
    const a = analyze(doc.tracks[0]!.script, ctx);
    if (!isAnalysis(a)) throw new Error(a.cannot);
    assert.false(a.uncertain);
    assert.deepEqual(
      a.chains
        .filter((c) => c.root === 'branch')
        .map((c) => [c.from, c.tail?.name]),
      [
        ['level', 'to'],
        ['level', 'to'],
      ],
    );
  });
});
