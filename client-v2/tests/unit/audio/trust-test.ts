import { module, test } from 'qunit';
import { compile, UntrustedScriptError } from 'client-v2/audio/compile';
import { PROJECT_SCOPE } from 'client-v2/project/schema';
import { startProject } from 'client-v2/tests/helpers/runner';
import {
  hostileDoc,
  watchSentinels,
  type Sentinels,
} from 'client-v2/tests/helpers/trust';

module(
  'Unit | Audio | trust: scripts of an untrusted project',
  function (hooks) {
    let seen: Sentinels;
    hooks.beforeEach(() => {
      seen = watchSentinels();
    });
    hooks.afterEach(() => seen.restore());

    test('compile does not touch the text of a project that is not trusted', function (assert) {
      // (even text that is not valid: nothing, not even the parser, looks at it)
      assert.throws(
        () => compile('this is not javascript (', false),
        UntrustedScriptError,
      );
      assert.throws(
        () => compile("window.__pwned = 1; fetch('/__pwned');", false),
        UntrustedScriptError,
      );
      assert.true(seen.untouched());
      // and a trusted one is compiled and runs as ever
      compile('window.__pwned = 7;', true)({} as never, {});
      assert.strictEqual(seen.pwned(), 7);
    });

    test('the runner runs nothing while the host says the project is not trusted, by any way in', async function (assert) {
      let trusted = false;
      const h = await startProject(hostileDoc(), 1, [], {}, new Map(), {
        trusted: () => trusted,
      });
      // (start has run: every script is "run")
      assert.true(seen.untouched(), 'start');
      await h.runner.run(PROJECT_SCOPE, true);
      await h.runner.run('t-kick', true, true);
      await h.runner.sync();
      h.apply({
        type: 'resetControl',
        scope: 't-kick',
        key: 'anything',
      });
      assert.true(seen.untouched(), 'run, forced, edited, sync, reset');
      assert.strictEqual(
        h.runner.allControls('t-kick').length,
        0,
        'no controls',
      );

      trusted = true;
      await h.runner.sync();
      assert.strictEqual(seen.stored(), '1', 'trusted: the scripts run');
      assert.true((seen.pwned() ?? 0) > 0);
      assert.true(seen.fetched() > 0);
      assert.true(
        h.runner.allControls('t-kick').length > 0,
        'and have controls',
      );
    });

    test('a project that was running and becomes held back is taken down, not left sounding', async function (assert) {
      let trusted = true;
      const h = await startProject(hostileDoc(), 1, [], {}, new Map(), {
        trusted: () => trusted,
      });
      assert.true(h.runner.allControls('t-kick').length > 0, 'it ran');
      seen.restore();
      seen = watchSentinels();
      trusted = false;
      await h.runner.sync();
      assert.strictEqual(
        h.runner.allControls('t-kick').length,
        0,
        'the old controls are gone',
      );
      assert.strictEqual(h.runner.allControls(PROJECT_SCOPE).length, 0);
      assert.true(seen.untouched(), 'and nothing ran to take them down');
    });
  },
);
