import { module, test } from 'qunit';
import {
  PRESETS,
  DEFAULT_PRESET_ID,
  presetGroups,
} from 'client-v2/project/presets';
import { PRESET_GROUPS, PRESET_TEXTS } from 'client-v2/help/presets-text';
import {
  BUILT_IN_SAMPLES,
  defaultProject,
} from 'client-v2/project/default-project';
import { PROJECT_SCOPE, type ProjectDocument } from 'client-v2/project/schema';
import {
  addNode,
  type EditContext,
  type NodeRef,
} from 'client-v2/script-edit/edit';
import { analyze, isAnalysis } from 'client-v2/script-edit/analyze';
import { peak, rms, startProject } from 'client-v2/tests/helpers/runner';

module('Unit | Track presets', function () {
  test('the list and the text agree; ids are unique; groups are in order', function (assert) {
    assert.deepEqual(
      PRESETS.map((preset) => preset.id).sort(),
      Object.keys(PRESET_TEXTS).sort(),
    );
    assert.strictEqual(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
    assert.true(PRESETS.some((preset) => preset.id === DEFAULT_PRESET_ID));
    const order = presetGroups().map((entry) =>
      PRESET_GROUPS.indexOf(entry.group),
    );
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    for (const preset of PRESETS) {
      assert.false(
        'script' in preset,
        `${preset.id} has no project script field`,
      );
      assert.false(preset.description.includes('\n'), 'one line');
      for (const sound of preset.sounds) {
        assert.true(
          (BUILT_IN_SAMPLES as readonly string[]).includes(sound),
          `${preset.id} needs only built-in sounds (${sound})`,
        );
      }
    }
  });

  for (const preset of PRESETS) {
    test(`${preset.id} builds in the default project as it is, plays, and the Chain pane reads it`, async function (assert) {
      const track = preset.build('');
      assert.notStrictEqual(
        preset.build('').id,
        track.id,
        'a fresh id each time',
      );
      assert.strictEqual(preset.build('Mine').name, 'Mine');
      const base = defaultProject();
      const doc: ProjectDocument = { ...base, tracks: [track] };
      assert.strictEqual(
        doc.script,
        base.script,
        'the project script is untouched',
      );
      assert.deepEqual(Object.keys(doc.samples), Object.keys(base.samples));
      const h = await startProject(doc, 4);
      for (const id of [PROJECT_SCOPE, track.id]) {
        assert.strictEqual(h.runner.error(id), null, `${id} has no error`);
        assert.deepEqual(h.runner.warnings(id), [], `${id} has no warnings`);
        assert.true(h.runner.isBuilt(id), `${id} is built`);
      }
      assert.deepEqual(h.runner.missingSamples(), [], 'no sound missing');
      assert.true(h.runner.stepGrids(track.id).length > 0, 'a step grid');
      assert.true(h.runner.allControls(track.id).length > 0, 'controls');

      const buffer = await h.render();
      assert.true(rms(buffer) > 0.001, 'it sounds');
      assert.true(peak(buffer, 0, buffer.duration) < 1, 'it does not clip');
      assert.true(
        peak(buffer, 0, buffer.duration, 1) < 1,
        'it does not clip (right)',
      );

      // the Chain pane: its script is read whole, so "add effect" is possible on its nodes
      const types = h.runner.nodeTypes();
      const ctx: EditContext = {
        nodeTypes: new Set(types.map((info) => info.type)),
        sourceTypes: new Set(
          types
            .filter((i) => i.category === 'source' || i.category === 'synth')
            .map((i) => i.type),
        ),
        modulatorTypes: new Set(
          types.filter((i) => i.category === 'modulator').map((i) => i.type),
        ),
        shorthands: Object.fromEntries(
          types.flatMap((i) =>
            i.shorthand === null ? [] : [[i.type, i.shorthand]],
          ),
        ),
      };
      const analysis = analyze(track.script, ctx);
      if (!isAnalysis(analysis)) throw new Error(analysis.cannot);
      assert.false(analysis.uncertain, 'no code the analyser cannot read');
      const chain = analysis.chains.find((c) => c.root === 'chain');
      assert.ok(chain, 'it has a chain');
      for (const call of chain!.nodes) {
        const at: NodeRef = { id: call.id!, type: call.name, ordinal: null };
        const added = addNode(
          track.script,
          { at, side: 'after', type: 'gain' },
          ctx,
        );
        assert.false(
          'cannot' in added,
          `add effect after ${call.name} is possible`,
        );
      }
    });
  }
});
