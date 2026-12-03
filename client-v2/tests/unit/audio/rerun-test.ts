import { module, test } from 'qunit';
import { startProject } from 'client-v2/tests/helpers/runner';

/**
 * The performance budget's guard against leaks (docs/plans/euclip-v2-relaunch.md, "Performance budget"):
 * a script that runs again, with nothing changed or with its chain changing back and forth, must not
 * leave nodes or connections behind.
 */
module('Unit | Running a script again does not leak', function () {
  const RUNS = 50;

  /** Runs `work` with every connect and disconnect between audio nodes counted. */
  async function counting(
    work: () => Promise<void>,
  ): Promise<{ connect: number; disconnect: number }> {
    const proto = AudioNode.prototype as unknown as Record<
      'connect' | 'disconnect',
      (...args: unknown[]) => unknown
    >;
    const counts = { connect: 0, disconnect: 0 };
    const originals = { connect: proto.connect, disconnect: proto.disconnect };
    for (const name of ['connect', 'disconnect'] as const) {
      proto[name] = function (this: AudioNode, ...args: unknown[]) {
        counts[name]++;
        return originals[name].apply(this, args);
      };
    }
    try {
      await work();
    } finally {
      proto.connect = originals.connect;
      proto.disconnect = originals.disconnect;
    }
    return counts;
  }

  const nodesOf = (h: Awaited<ReturnType<typeof startProject>>, id: string) =>
    [...h.engine.scope(id).select('*')].length;

  test('a forced run of every script leaves the same nodes, and makes no connection', async function (assert) {
    const h = await startProject();
    const ids = h.doc.tracks.map((track) => track.id);
    const before = ids.map((id) => nodesOf(h, id));
    const connections = await counting(async () => {
      for (let run = 0; run < RUNS; run++) await h.runner.sync();
    });
    assert.deepEqual(
      ids.map((id) => nodesOf(h, id)),
      before,
      'the nodes of every track',
    );
    assert.deepEqual(
      connections,
      { connect: 0, disconnect: 0 },
      'unchanged nodes are not disturbed',
    );
  });

  test('a chain that changes and changes back leaves no node behind, and every connection made is undone', async function (assert) {
    const h = await startProject();
    const track = h.doc.tracks[0]!;
    const plain = track.script;
    const longer = plain.replace(
      ".gain({ id: 'level'",
      ".highpass({ id: 'extra', frequency: 800 }).gain({ id: 'level'",
    );
    assert.notStrictEqual(longer, plain, 'the longer chain differs');
    const before = nodesOf(h, track.id);
    const connections = await counting(async () => {
      for (let run = 0; run < RUNS; run++) {
        await h.setScript(track.id, run % 2 === 0 ? longer : plain);
        assert.strictEqual(h.runner.error(track.id), null);
      }
    });
    assert.strictEqual(
      nodesOf(h, track.id),
      before + (RUNS % 2 === 0 ? 0 : 1),
      'the node count is the chain it ends on',
    );
    assert.true(
      connections.disconnect >= connections.connect,
      `connections made (${connections.connect}) do not outnumber those undone (${connections.disconnect})`,
    );
  });
});
