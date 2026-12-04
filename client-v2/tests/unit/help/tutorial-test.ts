import { module, test } from 'qunit';
import { compile } from 'client-v2/audio/compile';
import { defaultProject } from 'client-v2/project/default-project';
import { PRESET_TEXTS } from 'client-v2/help/presets-text';
import { PRESET_GROUP_TITLES } from 'client-v2/help/presets-text';
import { STARTER_TEXTS } from 'client-v2/help/starters-text';
import {
  TUTORIAL_TEXT,
  type TutorialExample,
} from 'client-v2/utils/tutorial-text';
import { startProject } from 'client-v2/tests/helpers/runner';

/** The default project's kick, with the example in the place the step says. */
function kickWith(example: TutorialExample) {
  const doc = defaultProject();
  const kick = doc.tracks[0]!;
  let script = kick.script;
  if (example.replaces !== undefined) {
    if (!script.includes(example.replaces)) throw new Error('no such line');
    script = script.replace(example.replaces, example.code);
  } else if (example.after !== undefined) {
    if (!script.includes(example.after)) throw new Error('no such line');
    script = script.replace(example.after, `${example.after}\n${example.code}`);
  } else {
    throw new Error('the example says where it goes');
  }
  return {
    doc: { ...doc, tracks: [{ ...kick, script }, ...doc.tracks.slice(1)] },
    kick,
    script,
  };
}

module('Unit | Tutorial', function () {
  test('the steps are six to eight, each with a heading and two or three sentences', function (assert) {
    const steps = TUTORIAL_TEXT.steps;
    assert.true(steps.length >= 6, 'six or more');
    assert.true(steps.length <= 8, 'eight or fewer');
    assert.strictEqual(new Set(steps.map((s) => s.id)).size, steps.length);
    for (const step of steps) {
      assert.notStrictEqual(step.heading, '', step.id);
      assert.true(step.paragraphs.length >= 1, step.id);
      assert.false(
        /[\u{1F300}-\u{1FAFF}]/u.test(step.paragraphs.join('')),
        'no emoji',
      );
    }
  });

  test('every example is a real change to the default project’s kick, compiles and runs with no error or warning', async function (assert) {
    const examples = TUTORIAL_TEXT.steps.flatMap((s) =>
      s.example ? [s.example] : [],
    );
    assert.true(examples.length >= 2, 'there are examples');
    for (const example of examples) {
      const { doc, kick, script } = kickWith(example);
      assert.strictEqual(
        typeof compile(script, true),
        'function',
        example.caption,
      );
      assert.true(script.includes(example.code), 'the line is in the script');
      assert.false(example.code.includes('\n\n'));
      const h = await startProject(doc, 2);
      assert.strictEqual(h.runner.error(kick.id), null, example.caption);
      assert.deepEqual(h.runner.warnings(kick.id), [], example.caption);
      const buffer = await h.render();
      assert.strictEqual(
        h.runner.error(kick.id),
        null,
        `${example.caption} renders`,
      );
      assert.true(buffer.length > 0);
    }
  });

  test('the control the tutorial declares has a lane (a sampler’s controls are shown in the source pane)', async function (assert) {
    const control = TUTORIAL_TEXT.steps.find(
      (s) => s.id === 'control',
    )!.example!;
    const { doc, kick } = kickWith(control);
    const h = await startProject(doc, 1);
    const lanes = h.runner.lanes(kick.id, 'steps').map((lane) => lane.key);
    assert.true(
      lanes.some((key) => key.includes('#sampler') && key.includes('start')),
      `the start control has a lane (${lanes.join(', ')})`,
    );
  });

  test('the preset and starter names the text uses are the app’s own', function (assert) {
    const all = [
      ...TUTORIAL_TEXT.steps.flatMap((s) => s.paragraphs),
      ...TUTORIAL_TEXT.next.paragraphs,
    ].join('\n');
    assert.true(all.includes(PRESET_TEXTS['filter-sweep'].name));
    assert.true(all.includes(PRESET_GROUP_TITLES['effects-lfo']));
    assert.true(all.includes(PRESET_GROUP_TITLES.basics));
    assert.true(all.includes(PRESET_GROUP_TITLES['multi-sequencer']));
    for (const starter of Object.values(STARTER_TEXTS)) {
      assert.true(all.includes(starter.name), starter.name);
    }
  });
});
