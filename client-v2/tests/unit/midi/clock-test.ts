import { module, test } from 'qunit';
import {
  BEATS_PER_BAR,
  CLOCK_CONTINUE,
  CLOCK_POSITION,
  CLOCK_START,
  CLOCK_STOP,
  CLOCK_TICK,
  ClockEstimator,
  ClockSender,
  OFFSET_SLACK_MS,
  PREAMBLE_GAP_MS,
  PULSES_PER_BEAT,
  SEND_AHEAD_MS,
  worthWriting,
  type ClockTransport,
} from 'client-v2/midi/clock';
import { FakeOutput } from 'client-v2/tests/helpers/midi';

/** A transport on a clock we move: tempo segments like the real one's (the new tempo from a beat on). */
class FakeTransport implements ClockTransport {
  state = 'stopped';
  segments = [{ beat: 0, time: 10.1, spb: 0.5 }];
  #listeners = new Map<
    string,
    Array<(e: { time: number; beat: number }) => void>
  >();

  on(
    event: 'start' | 'stop',
    listener: (e: { time: number; beat: number }) => void,
  ) {
    const list = this.#listeners.get(event) ?? [];
    list.push(listener);
    this.#listeners.set(event, list);
    return () => list.splice(list.indexOf(listener), 1);
  }

  emit(event: 'start' | 'stop', time = 0, beat = 0): void {
    this.state = event === 'start' ? 'started' : 'stopped';
    for (const listener of this.#listeners.get(event) ?? [])
      listener({ time, beat });
  }

  toAudioTime(beats: number): number {
    let segment = this.segments[0]!;
    for (const next of this.segments) if (next.beat <= beats) segment = next;
    return segment.time + (beats - segment.beat) * segment.spb;
  }

  toBeats(time: number): number {
    return (time - this.segments[0]!.time) / this.segments[0]!.spb;
  }

  /** a new tempo from a beat on */
  tempoFrom(beat: number, bpm: number): void {
    this.segments.push({ beat, time: this.toAudioTime(beat), spb: 60 / bpm });
  }
}

function setup() {
  const transport = new FakeTransport();
  const output = new FakeOutput('o', 'Synth');
  const clock = { ms: 5000 };
  // the audio clock is at 10 s while performance.now() says 5000 ms
  const context = {
    currentTime: 10,
    getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 5000 }),
  };
  const sender = new ClockSender({
    transport,
    context,
    output: () => output,
    now: () => clock.ms,
  });
  sender.attach();
  return { transport, output, clock, sender };
}

const ticks = (output: FakeOutput) =>
  output.sent.filter((s) => s.data[0] === CLOCK_TICK).map((s) => s.timestamp!);

module('Unit | MIDI | clock: send', function () {
  test('Start, then pulses 24 a beat at the audio clock’s times, then Stop', function (assert) {
    const { transport, output, clock, sender } = setup();
    transport.emit('start', 10.1, 0);
    assert.deepEqual(
      output.sent[0],
      { data: [CLOCK_START], timestamp: 5100 - PREAMBLE_GAP_MS },
      'Start at the start’s time (a hair before, so it is first)',
    );

    // 120 bpm: a pulse every 500 / 24 ms, from 5100
    clock.ms = 5500;
    sender.tick();
    const times = ticks(output);
    const gap = 500 / PULSES_PER_BEAT;
    times.forEach((time, n) =>
      assert.true(Math.abs(time - (5100 + n * gap)) < 1e-6, `pulse ${n}`),
    );
    assert.strictEqual(
      times.length,
      Math.floor((5500 + SEND_AHEAD_MS - 5100) / gap) + 1,
      'every pulse due in the look-ahead, no more',
    );
    assert.strictEqual(new Set(times).size, times.length, 'none twice');

    transport.emit('stop');
    assert.deepEqual(output.sent.at(-1), {
      data: [CLOCK_STOP],
      timestamp: undefined,
    });
    const count = output.sent.length;
    clock.ms = 9000;
    sender.tick();
    assert.strictEqual(output.sent.length, count, 'nothing after Stop');
    sender.detach();
  });

  test('pulses follow a tempo change', function (assert) {
    const { transport, output, clock, sender } = setup();
    transport.emit('start', 10.1, 0);
    clock.ms = 5400;
    sender.tick();
    // 60 bpm from beat 2 (after 24 * 2 = 48 pulses were due at 120)
    transport.tempoFrom(2, 60);
    clock.ms = 6600;
    sender.tick();
    const times = ticks(output);
    const at = (n: number): number => times[n]!;
    assert.true(Math.abs(at(1) - at(0) - 500 / 24) < 1e-6, 'before: 120 bpm');
    const after = times.filter((time) => time > 5100 + 1000 + 1);
    assert.true(after.length > 10);
    assert.deepEqual(
      output.sent.filter((s) => s.data[0] !== CLOCK_TICK).map((s) => s.data),
      [[CLOCK_START]],
      'a tempo change is pulses further apart: no Start, no Stop',
    );
    for (let n = 1; n < after.length; n++) {
      assert.true(
        Math.abs(after[n]! - after[n - 1]! - 1000 / 24) < 1e-6,
        'after: 60 bpm, twice as far apart',
      );
    }
    sender.detach();
  });

  test('without output access the timeline falls back on the context clock, and no port sends nothing', function (assert) {
    const transport = new FakeTransport();
    const output = new FakeOutput('o', 'Synth');
    let port: FakeOutput | null = null;
    const sender = new ClockSender({
      transport,
      context: { currentTime: 10 },
      output: () => port,
      now: () => 2000,
    });
    sender.attach();
    transport.emit('start', 10.1, 0);
    assert.strictEqual(output.sent.length, 0, 'no port: nothing');
    port = output;
    sender.tick();
    // 10.1 s on a clock that says 10 s is 2000 ms: 2100 ms
    assert.true(
      Math.abs(output.sent[0]!.timestamp! - (2100 - PREAMBLE_GAP_MS)) < 1e-6,
      'Start',
    );
    sender.detach();
  });

  class ClearingOutput extends FakeOutput {
    log: string[] = [];
    clear(): void {
      this.log.push('clear');
    }
    override send(data: number[], timestamp?: number): void {
      this.log.push(`send ${data.join(',')}`);
      super.send(data, timestamp);
    }
  }

  test('Start comes before the first pulse, which is the downbeat, even in a port that does not keep order', function (assert) {
    const { transport, output, clock, sender } = setup();
    transport.emit('start', 10.1, 0);
    clock.ms = 5100;
    sender.tick();
    const [start, first] = output.sent;
    assert.deepEqual(start?.data, [CLOCK_START]);
    assert.deepEqual(first?.data, [CLOCK_TICK]);
    assert.true(
      start!.timestamp! < first!.timestamp!,
      'earlier by its own stamp',
    );
    assert.true(
      first!.timestamp! - start!.timestamp! <= PREAMBLE_GAP_MS + 1e-9,
      'and by a hair',
    );
    assert.true(
      Math.abs(first!.timestamp! - 5100) < 1e-6,
      'the pulse is on the downbeat',
    );
    sender.detach();
  });

  test('Stop goes out at once, with the pulses handed over ahead cleared where the port can, and no pulse after it', function (assert) {
    const transport = new FakeTransport();
    const output = new ClearingOutput('o', 'Synth');
    const clock = { ms: 5000 };
    const sender = new ClockSender({
      transport,
      context: {
        currentTime: 10,
        getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 5000 }),
      },
      output: () => output,
      now: () => clock.ms,
    });
    sender.attach();
    transport.emit('start', 10.1, 0);
    clock.ms = 5200;
    sender.tick();
    const ahead = output.sent.filter((s) => s.data[0] === CLOCK_TICK).at(-1)!;
    assert.true(
      ahead.timestamp! > 5200,
      'some pulses are waiting for their time',
    );
    transport.emit('stop');
    assert.deepEqual(output.log.slice(-2), ['clear', `send ${CLOCK_STOP}`]);
    assert.strictEqual(
      output.sent.at(-1)!.timestamp,
      undefined,
      'now, not behind the queue',
    );
    const count = output.sent.length;
    clock.ms = 6000;
    sender.tick();
    assert.strictEqual(output.sent.length, count, 'nothing after Stop');
    sender.detach();
    assert.strictEqual(output.sent.length, count, 'and no second Stop');
  });

  test('a stop before anything was sent (Send on, transport stopped) sends no Stop', function (assert) {
    const { transport, output, sender } = setup();
    transport.emit('start', 10.1, 0);
    transport.emit('stop');
    assert.deepEqual(
      output.sent.map((s) => s.data),
      [[CLOCK_START], [CLOCK_STOP]],
      'the start was sent, so a Stop is owed',
    );
    const second = setup();
    second.sender.detach();
    assert.deepEqual(
      second.output.sent,
      [],
      'a stopped transport, a detach: nothing',
    );
    sender.detach();
  });

  test('attached to a transport already playing: Song Position and Continue at the next bar, then pulses from it', function (assert) {
    const transport = new FakeTransport();
    transport.state = 'started';
    const output = new FakeOutput('o', 'Synth');
    const clock = { ms: 5000 };
    // 6.5 beats in: 10.1 + 3.25 = 13.35 s
    const context = {
      currentTime: 13.35,
      getOutputTimestamp: () => ({ contextTime: 13.35, performanceTime: 5000 }),
    };
    const sender = new ClockSender({
      transport,
      context,
      output: () => output,
      now: () => clock.ms,
    });
    sender.attach();
    assert.deepEqual(
      output.sent,
      [],
      'no pulses with no Start, nothing yet: the bar is 0.75 s away',
    );
    // beat 8 is at 14.1 s: 750 ms from now
    clock.ms = 5000 + 750 - SEND_AHEAD_MS / 2;
    sender.tick();
    const messages = output.sent.map((s) => s.data);
    // beat 8 = 32 sixteenths = 0x20, 0
    assert.deepEqual(messages.slice(0, 3), [
      [CLOCK_POSITION, 32, 0],
      [CLOCK_CONTINUE],
      [CLOCK_TICK],
    ]);
    const bar = 5750;
    assert.true(
      Math.abs(output.sent[1]!.timestamp! - (bar - PREAMBLE_GAP_MS)) < 1e-6,
      'Continue a hair before the bar line',
    );
    assert.true(
      Math.abs(output.sent[2]!.timestamp! - bar) < 1e-6,
      'the first pulse is the bar line',
    );
    assert.strictEqual(
      messages.filter((m) => m[0] === CLOCK_START).length,
      0,
      'never a Start',
    );
    assert.strictEqual(BEATS_PER_BAR, 4);
    transport.emit('stop');
    assert.deepEqual(output.sent.at(-1)!.data, [CLOCK_STOP]);
    sender.detach();
  });

  test('on a bar line exactly it joins at once, and a position beyond 127 sixteenths uses both bytes', function (assert) {
    const transport = new FakeTransport();
    transport.state = 'started';
    const output = new FakeOutput('o', 'Synth');
    // beat 40: 160 sixteenths
    const time = 10.1 + 20;
    const sender = new ClockSender({
      transport,
      context: { currentTime: time },
      output: () => output,
      now: () => 0,
    });
    sender.attach();
    assert.deepEqual(output.sent[0]!.data, [CLOCK_POSITION, 160 & 0x7f, 1]);
    sender.detach();
  });

  test('detached while running (Send off, or another port chosen): the port it was sending to is stopped', function (assert) {
    const transport = new FakeTransport();
    const old = new FakeOutput('a', 'Old');
    const next = new FakeOutput('b', 'New');
    let port = old;
    const clock = { ms: 5000 };
    const deps = {
      transport,
      context: {
        currentTime: 10,
        getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 5000 }),
      },
      now: () => clock.ms,
    };
    const sender = new ClockSender({ ...deps, output: () => port });
    sender.attach();
    transport.emit('start', 10.1, 0);
    port = next; // the chosen port changes before the old sender is detached
    sender.detach();
    assert.deepEqual(
      old.sent.at(-1)!.data,
      [CLOCK_STOP],
      'the old port got it',
    );
    assert.deepEqual(next.sent, [], 'the new one nothing from the old sender');
  });

  test('the pairing of the two clocks is not re-read for noise, only for drift', function (assert) {
    const transport = new FakeTransport();
    const output = new FakeOutput('o', 'Synth');
    const clock = { ms: 5000 };
    const jitter = { ms: 0 };
    const sender = new ClockSender({
      transport,
      context: {
        currentTime: 10,
        getOutputTimestamp: () => ({
          contextTime: 10,
          performanceTime: 5000 + jitter.ms,
        }),
      },
      output: () => output,
      now: () => clock.ms,
    });
    sender.attach();
    transport.emit('start', 10.1, 0);
    // each tick reads the pairing a little differently (within the slack)
    for (const [n, noise] of [
      0.4, -0.3, 0.45, -0.4, 0.2, 0.1, -0.2, 0.3, -0.45, 0.4, 0.3, -0.1,
    ].entries()) {
      jitter.ms = noise;
      clock.ms = 5000 + n * 30;
      sender.tick();
    }
    const times = ticks(output);
    assert.true(times.length > 8);
    for (let n = 1; n < times.length; n++) {
      assert.true(
        Math.abs(times[n]! - times[n - 1]! - 500 / 24) < 1e-9,
        `pulse ${n}`,
      );
    }
    // the clocks really drift apart: the pairing moves
    jitter.ms = OFFSET_SLACK_MS * 3;
    clock.ms = 5400;
    sender.tick();
    const last = ticks(output).at(-1)!;
    const idx = ticks(output).length - 1;
    assert.true(
      Math.abs(last - (5100 + idx * (500 / 24) + OFFSET_SLACK_MS * 3)) < 1e-6,
    );
    sender.detach();
  });

  test('detached, it sends nothing more', function (assert) {
    const { transport, output, sender } = setup();
    sender.detach();
    transport.emit('start', 10.1, 0);
    sender.tick();
    assert.strictEqual(output.sent.length, 0);
  });
});

module('Unit | MIDI | clock: follow', function () {
  const stream = (
    bpm: number,
    count: number,
    start = 1000,
    jitter = 0,
  ): number[] => {
    const gap = 60000 / (bpm * PULSES_PER_BEAT);
    return Array.from(
      { length: count },
      (_, n) => start + n * gap + (n % 2 ? jitter : -jitter),
    );
  };
  const last = (times: number[]): number | null => {
    const estimator = new ClockEstimator();
    let value: number | null = null;
    for (const time of times) value = estimator.pulse(time);
    return value;
  };

  test('the tempo is read from the pulses, at two tempi, within a bpm, with jitter', function (assert) {
    for (const bpm of [92, 140]) {
      const measured = last(stream(bpm, 60, 1000, 1.5));
      assert.true(Math.abs(measured! - bpm) < 1, `${bpm}: ${measured}`);
    }
  });

  test('nothing is said until there are enough pulses', function (assert) {
    assert.strictEqual(last(stream(120, 3)), null);
  });

  test('what cannot be a tempo is ignored: too fast, too slow, time standing still or going back', function (assert) {
    assert.strictEqual(last(stream(10_000, 40)), null, 'above the range');
    assert.strictEqual(
      last(stream(0.2, 40)),
      null,
      'a gap that long is a stopped clock',
    );
    assert.strictEqual(
      last(Array.from({ length: 40 }, () => 500)),
      null,
      'no time passes',
    );
    assert.strictEqual(
      last([...stream(120, 30), 10, 5]),
      null,
      'time goes back: starts again',
    );
    const estimator = new ClockEstimator();
    assert.strictEqual(estimator.pulse(Number.NaN), null);
  });

  test('a new tempo is only worth writing when it is far enough from the one in force', function (assert) {
    assert.false(worthWriting(120.4, 120));
    assert.false(worthWriting(119.4, 120));
    assert.true(worthWriting(121, 120));
    assert.true(worthWriting(90, 120));
  });
});
