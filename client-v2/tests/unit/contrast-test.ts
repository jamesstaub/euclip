import { module, test } from 'qunit';

/** The colour a token paints, as [r, g, b] (read the way the page reads it). */
function rgb(token: string): [number, number, number] {
  const probe = document.createElement('span');
  probe.style.color = `var(${token})`;
  document.body.append(probe);
  const text = getComputedStyle(probe).color;
  probe.remove();
  const [r, g, b] = (text.match(/[\d.]+/g) ?? []).map(Number);
  return [r!, g!, b!];
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (x: number): number => {
    const c = x / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(foreground: string, background: string): number {
  const [a, b] = [luminance(rgb(foreground)), luminance(rgb(background))].sort(
    (x, y) => y - x,
  );
  return (a! + 0.05) / (b! + 0.05);
}

/** [foreground, background, least ratio, what it is]: 4.5 for text, 3 for the parts of a control. */
const PAIRS: [string, string, number, string][] = [
  ['--text-on-dark', '--dark-gray', 4.5, 'text on the panels'],
  ['--text-on-dark', '--near-black', 4.5, 'text on the dialogs'],
  ['--text-on-dark', '--dark-blue', 4.5, 'text on the app background'],
  ['--text-muted', '--dark-gray', 4.5, 'quiet text on the panels'],
  ['--text-muted', '--near-black', 4.5, 'quiet text on the dialogs'],
  ['--text-on-light', '--surface-bar', 4.5, 'text on the project bar'],
  ['--text-on-light', '--near-white', 4.5, 'text on the light fields'],
  ['--text-on-accent', '--yellow', 4.5, 'text on the selection'],
  ['--text-on-song', '--song', 4.5, 'text on the song colour'],
  ['--text-on-midi-map', '--midi-map', 4.5, 'text on the MIDI map colour'],
  ['--yellow', '--near-black', 4.5, 'accent text on the dialogs'],
  ['--yellow', '--dark-gray', 4.5, 'accent text on the panels'],
  ['--song', '--dark-gray', 4.5, 'the song readout'],
  ['--light-blue', '--dark-gray', 4.5, 'cyan text on the panels'],
  ['--white', '--alert-fill', 4.5, 'the error mark'],
  ['--mid-gray', '--near-white', 4.5, 'placeholders in the light fields'],
  ['--focus-ring', '--dark-gray', 3, 'the focus ring on the panels'],
  ['--focus-ring', '--near-black', 3, 'the focus ring on the dialogs'],
  ['--focus-ring', '--dark-blue', 3, 'the focus ring on the app background'],
  ['--focus-ring-on-light', '--light-gray', 3, 'the focus ring on the bar'],
  ['--focus-ring-on-light', '--near-white', 3, 'the focus ring on the footer'],
  ['--focus-ring-on-light', '--yellow', 3, 'the focus ring on the selection'],
  ['--step-current', '--near-white', 3, 'the playing step on an off step'],
  ['--step-line', '--near-white', 3, 'a step’s outline on an off step'],
];

module('Unit | Contrast of the design tokens', function () {
  for (const [foreground, background, least, what] of PAIRS) {
    test(`${what}: ${foreground} on ${background} is ${least}:1 or more`, function (assert) {
      const measured = ratio(foreground, background);
      assert.true(
        measured >= least,
        `${measured.toFixed(2)}:1 (needs ${least}:1)`,
      );
    });
  }

  test('a placeholder is dark enough on a light field', function (assert) {
    const input = document.createElement('input');
    input.placeholder = 'Search';
    input.style.background = 'var(--near-white)';
    document.body.append(input);
    const color = getComputedStyle(input, '::placeholder').color;
    input.remove();
    const probe = document.createElement('span');
    probe.style.color = 'var(--mid-gray)';
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    assert.strictEqual(color, expected);
  });
});
