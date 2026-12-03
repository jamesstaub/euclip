import { module, test } from 'qunit';
import { accessibilityProblems } from 'client-v2/tests/helpers/a11y';

module('Unit | Accessibility check', function () {
  function problemsIn(html: string): string[] {
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.append(root);
    try {
      return accessibilityProblems(root);
    } finally {
      root.remove();
    }
  }

  test('a well-made control is clean', function (assert) {
    assert.deepEqual(
      problemsIn(`
        <button type="button" aria-pressed="false">Mute</button>
        <button type="button" aria-label="Close"><svg aria-hidden="true"></svg></button>
        <div role="slider" tabindex="0" aria-label="Level" aria-valuenow="1"></div>
        <div role="tablist"><button role="tab" aria-selected="true">One</button></div>
        <label>Name <input type="text" /></label>`),
      [],
    );
  });

  test('it finds what an audit would', function (assert) {
    const found = problemsIn(`
      <button type="button"><svg aria-hidden="true"></svg></button>
      <div role="slider" tabindex="0" aria-label="Level"></div>
      <div aria-pressed="true" role="group">x</div>
      <div id="a"></div><div id="a"></div>
      <button type="button" aria-labelledby="gone">x</button>
      <div aria-hidden="true"><button type="button">Hidden</button></div>
      <div role="tab" aria-label="Lonely"></div>
      <span tabindex="0">no role</span>
      <input type="text" />
      <img src="x.png" />`);
    for (const part of [
      'has no name',
      'slider with no aria-valuenow',
      'aria-pressed but is role "group"',
      'used twice',
      'aria-labelledby "gone" is missing',
      'aria-hidden but can take focus',
      'tab outside a tablist',
      'takes focus but has no role',
      'field with no label',
      'has no alt',
    ]) {
      assert.true(
        found.some((line) => line.includes(part)),
        `finds: ${part}`,
      );
    }
  });
});
