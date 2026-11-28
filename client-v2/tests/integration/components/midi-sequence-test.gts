import { module, test } from 'qunit';
import {
  click,
  find,
  findAll,
  render,
  select,
  settled,
} from '@ember/test-helpers';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import { MemoryFiles, MemoryStorage } from 'client-v2/project/storage';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import { sequenceTarget } from 'client-v2/midi/mapping';
import {
  CC,
  FakeAccess,
  FakeInput,
  NOTE_ON,
} from 'client-v2/tests/helpers/midi';
import type { StepGridView } from 'client-v2/audio/runner';
import type { SequenceOption } from 'client-v2/controls/grid-ops';

const key = (option: SequenceOption, scope = 't-kick', name = 'steps') =>
  sequenceTarget(scope, name, option);
const target = (k: string): string => `[data-midi-target="${k}"]`;
const box = (k: string): string => `[data-test-midi-map-box="${k}"]`;

module('Integration | MIDI map mode: sequence controls', function (hooks) {
  setupRenderingTest(hooks);

  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    const project = this.owner.lookup('service:project');
    project.storage = new MemoryStorage();
    project.files = new MemoryFiles();
    const view = this.owner.lookup('service:view');
    view.phone = false;
    view.footerOpen = true;
    view.footerPane = 'sequence';
  });
  hooks.afterEach(() => window.localStorage.removeItem(VIEW_STORAGE_KEY));
  hooks.beforeEach(function () {
    const container = document.getElementById('ember-testing-container')!;
    const was = container.getAttribute('style');
    container.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;';
    (this as unknown as { restore: () => void }).restore = () =>
      was === null
        ? container.removeAttribute('style')
        : container.setAttribute('style', was);
  });
  hooks.afterEach(function () {
    (this as unknown as { restore: () => void }).restore();
  });

  async function start(owner: {
    lookup: (name: 'service:midi') => unknown;
  }): Promise<FakeInput> {
    const midi = owner.lookup(
      'service:midi',
    ) as import('client-v2/services/midi').default;
    const pad = new FakeInput('a', 'Pad');
    midi.requestAccess = () => Promise.resolve(new FakeAccess(pad));
    await render(<template><AppShell /></template>);
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-map-menu]');
    return pad;
  }

  const grid = (owner: {
    lookup: (name: 'service:audio') => unknown;
  }): StepGridView =>
    (
      owner.lookup(
        'service:audio',
      ) as import('client-v2/services/audio').default
    )
      .stepGrids('t-kick')
      .find((candidate) => candidate.name === 'steps')!;

  /** Selects an element in map mode and teaches it a controller: the first message maps, none drives. */
  async function learn(pad: FakeInput, k: string, controller: number) {
    await click(target(k));
    pad.send(...CC(1, controller, 64));
    await settled();
  }

  test('the sequence card’s controls are highlighted and declare their keys; its steps are not targets', async function (assert) {
    await start(this.owner);
    const options: SequenceOption[] = [
      'length',
      'swing',
      'step',
      'combine',
      'hits',
      'rotate',
      'left',
      'right',
      'reverse',
      'invert',
    ];
    for (const option of options) {
      assert.dom(target(key(option))).exists(`${option} declares its key`);
      assert.dom(box(key(option))).exists(`${option} is highlighted`);
    }
    assert.dom(`${target(key('length'))}[data-test-grid-length]`).exists();
    assert.dom(`${target(key('swing'))}[data-test-grid-swing]`).exists();
    assert.dom(`${target(key('step'))} [data-test-grid-step]`).exists();
    assert.dom(`${target(key('hits'))}[data-test-gen-dial="hits"]`).exists();
    assert
      .dom(`${target(key('invert'))}[data-test-gen-tool="invert"]`)
      .exists();
    const steps = findAll('[data-test-pane="sequence"] [data-test-step]');
    assert.true(steps.length > 0);
    assert.true(
      steps.every(
        (step) =>
          !step.hasAttribute('data-midi-target') &&
          step.closest('[data-midi-target]') === null,
      ),
      'no step is a target',
    );
    // a click selects, and does not operate (no length typed, no step toggled)
    const before = [...grid(this.owner).steps];
    await click(target(key('length')));
    assert.deepEqual(
      grid(this.owner).steps,
      before,
      'selecting operates nothing',
    );
    assert.strictEqual(
      this.owner.lookup('service:midi-map').learning,
      key('length'),
    );

    await click(steps[0]!);
    assert.notDeepEqual(grid(this.owner).steps, before, 'a step still toggles');
  });

  test('each kind of control is driven by its mapped message through the card’s own operation', async function (assert) {
    const pad = await start(this.owner);
    const project = this.owner.lookup('service:project');
    const length = (): number => grid(this.owner).steps.length;
    const sum = (): number => grid(this.owner).steps.reduce((a, b) => a + b, 0);
    const first = length();

    // Length: whole numbers, 1 to 64, the pattern fitted
    await learn(pad, key('length'), 21);
    assert.strictEqual(length(), first, 'the learning message drives nothing');
    pad.send(...CC(1, 21, 127));
    await settled();
    assert.strictEqual(length(), 64);
    assert.dom('[data-test-pane="sequence"] [data-test-step]').exists({
      count: 64,
    });
    pad.send(...CC(1, 21, 0));
    await settled();
    assert.strictEqual(length(), 1);
    pad.send(...CC(1, 21, 64));
    await settled();
    const middle = Number.isInteger(length()) && length() > 20 && length() < 44;
    assert.true(middle, 'a whole number from the middle of the range');
    pad.send(...CC(1, 21, 127));
    await settled();
    pad.send(...CC(1, 21, 0));
    pad.send(...CC(1, 21, 18));
    await settled();
    const sixteenish = length();
    const near = sixteenish >= 8 && sixteenish <= 12;
    assert.true(near, `near the bottom: ${sixteenish}`);
    const stored = project.doc.tracks[0]!.values.controls;
    assert.true(
      Object.values(stored).some(
        (state) => (state.options as { length?: number })?.length === length(),
      ),
      'stored in the project like the card’s own',
    );

    // Swing: whole percent, 0 to 75
    await learn(pad, key('swing'), 22);
    pad.send(...CC(1, 22, 127));
    await settled();
    assert.strictEqual(grid(this.owner).swing, 0.75);
    pad.send(...CC(1, 22, 0));
    await settled();
    assert.strictEqual(grid(this.owner).swing, 0);
    assert.dom('[data-test-grid-swing] [data-test-number-entry]').hasText('0%');

    // Step: through the lengths on offer
    await learn(pad, key('step'), 23);
    pad.send(...CC(1, 23, 0));
    await settled();
    assert.strictEqual(grid(this.owner).step, '1/2');
    pad.send(...CC(1, 23, 127));
    await settled();
    assert.strictEqual(grid(this.owner).step, '1/32');
    assert.dom('[data-test-grid-step]').hasValue('1/32');

    // Hits and Rotate (Euclidean): the pattern is written, and kept in the generator's dials
    await learn(pad, key('hits'), 24);
    await learn(pad, key('rotate'), 25);
    pad.send(...CC(1, 24, 127));
    await settled();
    assert.strictEqual(sum(), length(), 'hits to the length: every step');
    assert.strictEqual(grid(this.owner).generator?.['hits'], length());
    pad.send(...CC(1, 24, 0));
    await settled();
    assert.strictEqual(sum(), 0);
    pad.send(...CC(1, 24, 40));
    await settled();
    const hits = sum();
    const some = hits > 0 && hits < length();
    assert.true(some, 'some hits, not all');
    pad.send(...CC(1, 25, 127));
    await settled();
    assert.strictEqual(grid(this.owner).generator?.['rotate'], length() - 1);
    assert.strictEqual(sum(), hits, 'turning keeps the hits');

    // Onto: through its choices
    await learn(pad, key('combine'), 26);
    pad.send(...CC(1, 26, 127));
    await settled();
    assert.strictEqual(grid(this.owner).generator?.['combine'], 'xor');
    assert.dom('[data-test-gen-combine]').hasValue('xor');

    // a tool is a button: a note, or a controller crossing the middle, presses it once
    await click(target(key('invert')));
    pad.send(...NOTE_ON(1, 40));
    await settled();
    const pattern = [...grid(this.owner).steps];
    pad.send(...NOTE_ON(1, 40));
    await settled();
    assert.deepEqual(
      grid(this.owner).steps.map((step) => 1 - step),
      pattern,
      'Invert twice is the pattern as it was, once is its opposite',
    );
    await learn(pad, key('left'), 27);
    pad.send(...CC(1, 27, 100));
    await settled();
    const turned = [...grid(this.owner).steps];
    assert.notDeepEqual(
      turned,
      pattern.map((step) => 1 - step),
      'a press',
    );
    pad.send(...CC(1, 27, 110));
    await settled();
    assert.deepEqual(
      grid(this.owner).steps,
      turned,
      'held high: no second press',
    );
    pad.send(...CC(1, 27, 0));
    pad.send(...CC(1, 27, 100));
    await settled();
    assert.notDeepEqual(
      grid(this.owner).steps,
      turned,
      'a new rise is a press',
    );
  });

  test('a run of messages on one control is one step to undo', async function (assert) {
    const pad = await start(this.owner);
    const project = this.owner.lookup('service:project');
    const first = grid(this.owner).steps.length;
    await learn(pad, key('length'), 21);
    for (const value of [10, 40, 80, 100, 120]) pad.send(...CC(1, 21, value));
    await settled();
    assert.notStrictEqual(grid(this.owner).steps.length, first);
    project.undo();
    await settled();
    assert.strictEqual(grid(this.owner).steps.length, first, 'one undo');
  });

  test('the dials of the other generators are targets while they show, and drive from any tab', async function (assert) {
    const pad = await start(this.owner);
    const card = '[data-test-pane="sequence"] [data-test-sequence="steps"]';
    await select(`${card} [data-test-gen-kind]`, 'onoff');
    assert.dom(target(key('on'))).exists();
    assert.dom(target(key('off'))).exists();
    assert
      .dom(target(key('hits')))
      .doesNotExist('Euclidean’s dials are not on show');
    await learn(pad, key('on'), 30);
    await learn(pad, key('off'), 31);
    await select(`${card} [data-test-gen-kind]`, 'sieve');
    assert.dom(target(key('every0'))).exists();
    assert.dom(target(key('from1'))).exists();
    await learn(pad, key('every0'), 32);
    // (the sieve tab is showing; the mapped On / Off still drive the generator they belong to)
    pad.send(...CC(1, 30, 127));
    await settled();
    assert.strictEqual(grid(this.owner).generator?.['kind'], 'onoff');
    assert.strictEqual(
      grid(this.owner).generator?.['on'],
      grid(this.owner).steps.length,
    );
    pad.send(...CC(1, 32, 20));
    await settled();
    assert.strictEqual(grid(this.owner).generator?.['kind'], 'sieve');
    const every = (grid(this.owner).generator?.['sieve'] as number[][])[0]![0]!;
    const whole = Number.isInteger(every) && every > 0;
    assert.true(whole, 'a whole step count');
    await select(`${card} [data-test-gen-kind]`, 'binary');
    for (const dial of ['beat0', 'beat3'] as const) {
      assert.dom(target(key(dial))).exists();
    }
  });

  test('mappings are kept in the project, listed in the panel, and greyed where the sequence or the track is gone', async function (assert) {
    const pad = await start(this.owner);
    const project = this.owner.lookup('service:project');
    await learn(pad, key('length'), 21);
    assert.deepEqual(
      project.doc.midiMappings.map((item) => item.target),
      [key('length')],
    );
    const copy = JSON.parse(JSON.stringify(project.doc)) as typeof project.doc;
    assert.deepEqual(copy.midiMappings, project.doc.midiMappings, 'plain data');

    await click('[data-test-midi-map-done]');
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-menu]');
    const rowSelector = `[data-test-midi-mapping="${key('length')}"]`;
    assert.dom(rowSelector).includesText('steps Length');
    assert.dom(rowSelector).doesNotHaveAttribute('data-missing');

    // the sequence is renamed in the script: the mapping is kept, greyed
    const script = project.doc.tracks[0]!.script;
    project.apply({
      type: 'setScript',
      scope: 't-kick',
      script: script.replaceAll("'steps'", "'beats'"),
    });
    await settled();
    assert.dom(rowSelector).hasAttribute('data-missing', 'true');
    // and live again when the name comes back
    project.apply({ type: 'setScript', scope: 't-kick', script });
    await settled();
    assert.dom(rowSelector).doesNotHaveAttribute('data-missing');

    // the track is removed: kept, greyed, and a message does nothing (and does not throw)
    project.apply({ type: 'removeTrack', id: 't-kick' });
    await settled();
    assert.dom(rowSelector).hasAttribute('data-missing', 'true');
    pad.send(...CC(1, 21, 100));
    await settled();
    assert.strictEqual(project.doc.midiMappings.length, 1);
    assert.notStrictEqual(find(rowSelector), null);
  });
});
