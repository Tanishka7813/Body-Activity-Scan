import assert from "node:assert/strict";
import { test } from "node:test";
import { JumpMeter, Range, Symmetry } from "./moves.js";

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} is not within ${tolerance} of ${expected}`);
const G = 9.81;

// Stands for 1 s, dips for 0.5 s, then jumps `speeds.length` times with `contact` seconds on the floor in between.
function jumping(speeds, contact, rate = 30, lift = (foot, hip) => [foot, hip]) {
  const meter = new JumpMeter(), jumps = [];
  let at = 1.5;
  for (const v of speeds) { jumps.push([at, v]); at += (2 * v) / G + contact; }
  for (let i = 0; i / rate < at + 0.5; i++) {
    const t = i / rate, air = jumps.find(([start, v]) => t > start && t < start + (2 * v) / G);
    const h = air ? air[1] * (t - air[0]) - (G * (t - air[0]) ** 2) / 2 : 0;
    const dip = t > 1 && t < 1.5 ? 0.3 * Math.sin(((t - 1) / 0.5) * Math.PI) : 0;
    meter.step(t, ...lift(h, 0.9 + h - dip));
  }
  return meter.result;
}

test("a jump gives its take-off velocity, height and RSI from standing", () => {
  for (const v of [1.5, 2.5, 3]) for (const rate of [30, 60]) {
    const jump = jumping([v], 0.3, rate);
    near(jump.velocity, v, 0.08, "velocity");
    near(jump.height, v ** 2 / (2 * G), 0.03, "height");
    near(jump.rsi, v ** 2 / (2 * G) / 0.5, 0.1, "rsi");
    assert.equal(jump.rebound, false);
  }
});

test("a rebound jump uses the time on the floor", () => {
  const jump = jumping([2.5, 2.5], 0.25);
  assert.equal(jump.rebound, true);
  near(jump.rsi, 2.5 ** 2 / (2 * G) / 0.25, 0.2, "rsi");
});

test("lifting the feet without the hips rising, or shaking feet, is no jump", () => {
  assert.equal(jumping([2.5], 0.3, 30, (foot) => [foot, 0.9]), null);
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.04;
  assert.equal(jumping([0.01], 0.3, 30, () => [noise(), 0.9 + noise()]), null);
});

test("a hop under about 7 cm is not counted, because turning on the spot can look like one", () => {
  assert.equal(jumping([1.05], 0.3), null);
});

const bent = (left, right) => ({ left: { knee: left }, right: { knee: right } });

test("symmetry compares the furthest bends, also when the sides are seen one after the other", () => {
  const s = new Symmetry();
  for (let i = 0; i < 10; i++) s.step(bent(100, null));
  assert.equal(s.of("knee").percent, null);
  for (let i = 0; i < 10; i++) s.step(bent(null, 80));
  near(s.of("knee").percent, 80, 0.01, "knee");
});

test("one slip of the tracker does not set the record, and small bends give no symmetry", () => {
  const s = new Symmetry();
  for (let i = 0; i < 10; i++) s.step(bent(i === 5 ? 150 : 20, 25));
  assert.deepEqual(s.of("knee"), { percent: null, left: 20, right: 25 });
});

test("the range keeps the smallest and largest angle, also below zero, and ignores one slip and hidden joints", () => {
  const range = new Range();
  const hold = (left, times = 10) => { for (let i = 0; i < times; i++) range.step(bent(left, null)); };
  hold(-12);
  hold(150, 1);
  hold(20);
  hold(-80, 1);
  hold(95);
  hold(null);
  hold(40);
  assert.deepEqual(range.ends, { "left.knee": { min: -12, max: 95 } });
});

test("landing nearer or farther than the take-off spot, which moves the floor in the picture, still counts", () => {
  for (const off of [0.07, -0.07]) for (const v of [1.7, 2.5, 3]) {
    let before = 0, moved = false; // the feet drift away from the take-off spot on the way down
    const jump = jumping([v], 0.3, 30, (foot, hip) => {
      moved ||= foot < before;
      before = foot;
      return moved ? [foot + off, hip + off] : [foot, hip];
    });
    assert.ok(jump, `missed ${v} m/s landing ${off} m off`);
    near(jump.velocity, v, 0.15, "velocity");
  }
});

test("RSI from standing is not timed from the crouch of the jump before, also with a slow camera", () => {
  const meter = new JumpMeter();
  const jumps = [{ at: 1.5, v: 2 }, { at: 4.5, v: 2.6 }];
  for (let i = 0; i < 70; i++) {
    const t = i / 10;
    let foot = 0, hip = 0.9;
    for (const { at, v } of jumps) {
      const s = t - at, air = (2 * v) / G, after = s - air;
      if (s > -0.5 && s <= 0) hip -= 0.3 * Math.sin((Math.PI * (s + 0.5)) / 0.5);
      else if (s > 0 && after < 0) { foot = v * s - (G * s * s) / 2; hip += foot; }
      else if (after >= 0 && after < 0.5) hip -= 0.4 * Math.sin((Math.PI * after) / 0.5);
    }
    meter.step(t, foot, hip);
  }
  near(meter.result.rsi, 2.6 ** 2 / (2 * G) / 0.5, 0.2, "rsi");
});
