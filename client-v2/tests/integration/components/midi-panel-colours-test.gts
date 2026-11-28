import { module, test } from 'qunit';
import { click, find, findAll, render } from '@ember/test-helpers';
import { setupRenderingTest } from 'client-v2/tests/helpers';
import AppShell from 'client-v2/components/app-shell';
import { MemoryFiles, MemoryStorage } from 'client-v2/project/storage';
import { VIEW_STORAGE_KEY } from 'client-v2/services/view';
import {
  FakeAccess,
  FakeInput,
  FakeOutput,
} from 'client-v2/tests/helpers/midi';

type Rgba = [number, number, number, number];

function parse(color: string): Rgba {
  const numbers = color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
  return [numbers[0]!, numbers[1]!, numbers[2]!, numbers[3] ?? 1];
}

/** The colour an element is seen on: the first background up its ancestors that is not clear. */
function backdrop(element: Element): Rgba {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const color = parse(getComputedStyle(node).backgroundColor);
    if (color[3] > 0.99) return color;
  }
  return [0, 0, 0, 1];
}

function luminance([r, g, b]: Rgba): number {
  const lin = (value: number): number => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** The element's own background if it has one, else what it is on. */
const fill = (element: Element): Rgba => backdrop(element);
const text = (element: Element): Rgba => parse(getComputedStyle(element).color);
const border = (element: Element): Rgba =>
  parse(getComputedStyle(element).borderTopColor);

module('Integration | MIDI panel: colours', function (hooks) {
  setupRenderingTest(hooks);

  hooks.beforeEach(function () {
    window.localStorage.removeItem(VIEW_STORAGE_KEY);
    const project = this.owner.lookup('service:project');
    project.storage = new MemoryStorage();
    project.files = new MemoryFiles();
    this.owner.lookup('service:view').phone = false;
    const midi = this.owner.lookup('service:midi');
    midi.requestAccess = () =>
      Promise.resolve(
        new FakeAccess(new FakeInput('in', 'Pad')).withOutput(
          new FakeOutput('out', 'Synth'),
        ),
      );
  });
  hooks.afterEach(() => window.localStorage.removeItem(VIEW_STORAGE_KEY));

  test('text is read at 4.5:1 and the controls’ edges at 3:1, on the panel’s dark surface; a disabled select is quiet and still read at 3:1', async function (assert) {
    await render(<template><AppShell /></template>);
    await click('[data-test-project-menu-button]');
    await click('[data-test-midi-menu]');
    const panel = find('[data-test-midi-panel]')!;
    const surface = backdrop(panel);

    const channel = find('[data-test-midi-channel]')!;
    const mode = find('[data-test-midi-clock-mode]')!;
    const port = find('[data-test-midi-clock-port]') as HTMLSelectElement;
    assert.true(port.disabled, 'Off: the port is not to be chosen');

    for (const [name, select] of [
      ['channel', channel],
      ['clock mode', mode],
    ] as const) {
      const on = fill(select);
      assert.true(
        contrast(text(select), on) >= 4.5,
        `${name} text ${contrast(text(select), on).toFixed(1)}:1`,
      );
      assert.notDeepEqual(
        on,
        [255, 206, 85, 1],
        `${name} is not a yellow block`,
      );
      assert.true(
        contrast(border(select), surface) >= 3,
        `${name} edge ${contrast(border(select), surface).toFixed(1)}:1`,
      );
    }

    // disabled: muted, no fill of its own, text still 3:1 and more
    const quiet = contrast(text(port), fill(port));
    assert.true(quiet >= 3, `disabled select text ${quiet.toFixed(1)}:1`);
    assert.true(
      contrast(text(port), fill(port)) < contrast(text(mode), fill(mode)),
      'quieter than an enabled one',
    );
    assert.strictEqual(
      parse(getComputedStyle(port).backgroundColor)[3],
      0,
      'no fill',
    );

    for (const heading of findAll('.midi-panel .menu__heading')) {
      const ratio = contrast(text(heading), backdrop(heading));
      assert.true(
        ratio >= 4.5,
        `${heading.textContent?.trim()} ${ratio.toFixed(1)}:1`,
      );
    }
    for (const track of findAll('.midi-panel .toggle__track')) {
      assert.true(
        contrast(border(track), surface) >= 3,
        'a switch’s edge is seen',
      );
    }
    const light = find('[data-test-midi-activity]')!;
    assert.true(
      contrast(border(light), surface) >= 3,
      'the activity light’s outline is seen',
    );
    assert.strictEqual(
      parse(getComputedStyle(light).backgroundColor)[3],
      0,
      'a light that is out is an outline',
    );
    const quietButton = find('[data-test-midi-remove-all]')!;
    assert.true(
      contrast(text(quietButton), surface) >= 3,
      'Remove all, disabled, is read',
    );
  });
});
