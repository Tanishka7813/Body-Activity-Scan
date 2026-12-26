import assert from "node:assert/strict";
import { test } from "node:test";
import { BONES, FixedBones, HIPS, Smoother, handSquare, jointAngles, placeInRoom, trustIn, turnedAway, withCentres, settle } from "./pose.js";

const near = (actual, expected, tolerance = 0.5) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

// Standing straight, facing the camera, in MediaPipe axes: x right, y down, z away from the camera.
// The person's left is on the picture's right, so left points have positive x.
function standing() {
  const p = Array.from({ length: 33 }, () => ({ x: 0, y: -0.7, z: 0, seen: true }));
  const put = (i, x, y, z = 0) => (p[i] = { x, y, z, seen: true });
  for (const [s, side] of [[0, 1], [1, -1]]) {
    put(7 + s, 0.07 * side, -0.68);
    put(11 + s, 0.18 * side, -0.5);
    put(13 + s, 0.18 * side, -0.2);
    put(15 + s, 0.18 * side, 0.05);
    put(19 + s, 0.18 * side, 0.15);
    put(23 + s, 0.1 * side, 0);
    put(25 + s, 0.1 * side, 0.42);
    put(27 + s, 0.1 * side, 0.82);
    put(29 + s, 0.1 * side, 0.87, 0.05);
    put(31 + s, 0.1 * side, 0.87, -0.15);
  }
  return p;
}
const angles = (p) => jointAngles(withCentres(p));

test("standing straight reads zero everywhere", () => {
  const a = angles(standing());
  for (const side of ["left", "right"])
    for (const joint of ["shoulder", "elbow", "hip", "hipOut", "knee", "ankle"]) near(a[side][joint], 0);
  near(a.trunkForward, 0);
  near(a.trunkLeft, 0);
});

// Turns a point about the up axis, as if the person turned on the spot.
const turned = (p, degrees) => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return p.map((q) => ({ ...q, x: c * q.x + s * q.z, z: c * q.z - s * q.x }));
};

test("the raise direction tells a sideways arm (0) from a forward one (90) and a backward one (-90)", () => {
  for (const facing of [0, 50, 90, 200]) {
    const p = standing();
    p[13] = { x: 0.48, y: -0.5, z: 0, seen: true }; // left arm out sideways
    p[14] = { x: -0.18, y: -0.5, z: -0.3, seen: true }; // right arm straight ahead
    const a = angles(turned(p, facing));
    near(a.left.shoulder, 90);
    near(a.left.shoulderWay, 0);
    near(a.right.shoulder, 90);
    near(a.right.shoulderWay, 90);
  }
  const p = standing();
  p[13] = { x: 0.18, y: -0.5 + 0.3 * Math.cos(Math.PI / 4), z: 0.3 * Math.sin(Math.PI / 4), seen: true };
  near(angles(p).left.shoulderWay, -90);
});

test("a hanging arm has no raise direction", () => {
  assert.equal(angles(standing()).left.shoulderWay, null);
});

test("the hip separates bending, stretching back and moving outwards", () => {
  const p = standing(), leg = (degrees) => [0.42 * Math.sin((degrees * Math.PI) / 180), 0.42 * Math.cos((degrees * Math.PI) / 180)];
  p[25] = { x: 0.1, y: leg(60)[1], z: -leg(60)[0], seen: true }; // left thigh forward
  p[26] = { x: -0.1 - leg(30)[0], y: leg(30)[1], z: 0, seen: true }; // right thigh outwards
  for (const facing of [0, 90]) {
    const a = angles(turned(p, facing));
    near(a.left.hip, 60);
    near(a.left.hipOut, 0);
    near(a.right.hip, 0);
    near(a.right.hipOut, 30);
  }
  p[25] = { x: 0.1, y: leg(20)[1], z: leg(20)[0], seen: true };
  near(angles(p).left.hip, -20);
});

test("trunk lean has a direction, and follows the up that was measured", () => {
  const lean = (forward, left) => {
    const p = standing();
    for (const i of [7, 8, 11, 12]) p[i] = { ...p[i], x: p[i].x + left, z: p[i].z - forward };
    return angles(p);
  };
  const tan20 = 0.5 * Math.tan(Math.PI / 9);
  near(lean(tan20, 0).trunkForward, 20);
  near(lean(-tan20, 0).trunkForward, -20);
  near(lean(0, tan20).trunkLeft, 20);
  const tilt = Math.PI / 12, up = { x: 0, y: -Math.cos(tilt), z: Math.sin(tilt) };
  near(jointAngles(withCentres(standing()), up).trunkForward, 15);
});

test("known bends read correctly and stay on their own side", () => {
  const p = standing();
  p[15] = { x: 0.43, y: -0.2, z: 0, seen: true }; // left forearm out sideways
  p[14] = { x: -0.48, y: -0.5, z: 0, seen: true }; // right upper arm level
  p[16] = { x: -0.73, y: -0.5, z: 0, seen: true };
  const a = angles(p);
  near(a.left.elbow, 90);
  near(a.right.elbow, 0);
  near(a.right.shoulder, 90);
  near(a.left.shoulder, 0);
});

test("sitting reads 90 at hip and knee, bending towards the camera", () => {
  const p = standing();
  p[25] = { x: 0.1, y: 0, z: -0.42, seen: true };
  p[27] = { x: 0.1, y: 0.4, z: -0.42, seen: true };
  const a = angles(p);
  near(a.left.hip, 90);
  near(a.left.knee, 90);
});

test("ankle is positive with toes up and negative with toes down", () => {
  const p = standing();
  p[31] = { x: 0.1, y: 0.87 - 0.2 * Math.sin(Math.PI / 9), z: 0.05 - 0.2 * Math.cos(Math.PI / 9), seen: true };
  p[32] = { x: -0.1, y: 0.87 + 0.2 * Math.sin(Math.PI / 6), z: 0.05 - 0.2 * Math.cos(Math.PI / 6), seen: true };
  const a = angles(p);
  near(a.left.ankle, 20);
  near(a.right.ankle, -30);
});

test("a hidden point blanks only the angles that need it", () => {
  const p = standing();
  p[27].seen = false; // left ankle
  const a = angles(p);
  assert.equal(a.left.knee, null);
  assert.equal(a.left.ankle, null);
  near(a.left.hip, 0);
  near(a.right.knee, 0);
});

test("points on top of each other give no angle instead of NaN", () => {
  const p = standing();
  p[15] = { ...p[13] };
  assert.equal(angles(p).left.elbow, null);
});

test("fixed bones keep their length and their direction", () => {
  const bones = new FixedBones();
  for (let i = 0; i < 60; i++) bones.apply(withCentres(standing()));
  const p = standing();
  p[13] = { x: 0.18 + 0.6, y: -0.5, z: 0, seen: true }; // upper arm level and stretched to double length
  p[15] = { x: 0.18 + 0.6, y: -0.25, z: 0, seen: true };
  const fixed = bones.apply(withCentres(p));
  near(Math.hypot(fixed[13].x - fixed[11].x, fixed[13].y - fixed[11].y), 0.3, 0.001);
  near(jointAngles(fixed).left.elbow, 90);
  near(jointAngles(fixed).left.shoulder, 90);
});

test("every bone hangs from a point that is already placed", () => {
  const placed = new Set([HIPS]);
  for (const [parent, child] of BONES) {
    assert.ok(placed.has(parent), `${parent} is not placed before ${child}`);
    placed.add(child);
  }
});

test("smoothing removes most shake but follows a fast move", () => {
  const still = new Smoother(1, 5);
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
  let rawJump = 0, smoothJump = 0, lastRaw = 0, lastSmooth = 0;
  for (let i = 0; i < 300; i++) {
    const raw = noise();
    const [smooth] = still.step([raw], i / 30);
    if (i > 30) {
      rawJump += Math.abs(raw - lastRaw);
      smoothJump += Math.abs(smooth - lastSmooth);
    }
    [lastRaw, lastSmooth] = [raw, smooth];
  }
  assert.ok(smoothJump < rawJump * 0.4, `shake only fell to ${(100 * smoothJump) / rawJump}%`);

  const moving = new Smoother(1, 5);
  let out = 0;
  for (let i = 0; i <= 30; i++) [out] = moving.step([i / 15], i / 30); // 2 m/s
  near(out, 2, 0.06); // under one frame behind
});

test("smoothing restarts after a gap instead of sliding across it", () => {
  const s = new Smoother(1, 5);
  s.step([0], 0);
  assert.deepEqual(s.step([1], 2), [1]);
});

test("the body is placed in the room from where it appears in the picture", () => {
  const [w, h, f] = [1280, 720, 0.8 * 1280];
  const world = standing();
  world[15] = { x: 0.3, y: -0.2, z: -0.2, seen: true };
  const hips = { x: 0.3, y: 0.1, z: 3 };
  const image = world.map((p) => ({
    x: 0.5 + (f * (p.x + hips.x)) / (p.z + hips.z) / w,
    y: 0.5 + (f * (p.y + hips.y)) / (p.z + hips.z) / h,
  }));
  const placed = placeInRoom(world, image, w, h);
  for (const axis of ["x", "y", "z"]) {
    near(placed.hips[axis], hips[axis], 0.001);
    near(placed.points[15][axis], world[15][axis], 0.001);
  }
  assert.equal(placed.points[15].seen, true);
  assert.equal(placeInRoom(world.map((p) => ({ ...p, seen: false })), image, w, h), null);
});

test("the picture decides sideways position when the 3D points disagree with it", () => {
  const [w, h, f] = [1280, 720, 0.8 * 1280];
  const real = standing();
  const image = real.map((p) => ({ x: 0.5 + (f * p.x) / (p.z + 3) / w, y: 0.5 + (f * p.y) / (p.z + 3) / h }));
  const world = standing();
  world[15] = { x: 0.3, y: 0, z: 0, seen: true }; // the model wrongly bends the left elbow
  assert.ok(angles(world).left.elbow > 25);
  near(angles(placeInRoom(world, image, w, h).points).left.elbow, 0, 1);
});

test("the close-up of a hand holds the whole hand, near or far, even when it points at the camera", () => {
  const [w, h, f] = [1280, 720, 0.8 * 1280];
  for (const distance of [0.8, 2.5]) {
    const world = standing();
    const wrist = { x: 0.4, y: -0.3, z: -0.3 };
    world[15] = { ...wrist, seen: true };
    world[17] = { ...wrist, x: 0.37, z: -0.38, seen: true }; // the knuckles, straight ahead of the wrist
    world[19] = { ...wrist, x: 0.43, z: -0.38, seen: true };
    const image = world.map((p) => ({ x: 0.5 + (f * p.x) / (p.z + distance) / w, y: 0.5 + (f * p.y) / (p.z + distance) / h }));
    const square = handSquare(image, placeInRoom(world, image, w, h), 0, w, h);
    const metre = f / (distance - 0.38);
    near(square.x + square.size / 2, image[17].x * w / 2 + image[19].x * w / 2, 0.01);
    near(square.y + square.size / 2, image[17].y * h, 0.01);
    assert.ok(square.size > 0.3 * metre && square.size < 0.5 * metre, `${square.size / metre} m wide at ${distance} m`);
  }
});

test("the drawn point is where the body is now, not where the last picture showed it", () => {
  const s = new Smoother(1, 5);
  for (let i = 0; i <= 30; i++) s.step([i / 30], i / 30); // 1 m/s
  for (const late of [0, 0.03, 0.08]) near(s.at(1 + late)[0], 1 + late, 0.01);
  near(s.at(3)[0], 1.1, 0.01); // when pictures stop coming it runs on for a tenth of a second at most
});

test("catching up does not make a still point shake or a stopped one run on", () => {
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.004;
  const still = new Smoother(1, 5);
  let rawJump = 0, drawnJump = 0, lastRaw = 0, lastDrawn = 0;
  for (let i = 0; i < 300; i++) {
    const raw = noise();
    still.step([raw], i / 30);
    const [drawn] = still.at(i / 30 + 0.05);
    if (i > 30) {
      rawJump += Math.abs(raw - lastRaw);
      drawnJump += Math.abs(drawn - lastDrawn);
    }
    [lastRaw, lastDrawn] = [raw, drawn];
  }
  assert.ok(drawnJump < rawJump * 0.4, `shake only fell to ${(100 * drawnJump) / rawJump}%`);

  const s = new Smoother(1, 5);
  for (let i = 0; i <= 45; i++) {
    s.step([Math.min(i / 30, 1)], i / 30); // 1 m/s, then a dead stop at 1 m
    if (i >= 30) assert.ok(s.at(i / 30 + 0.05)[0] < 1.06, "ran on after the stop");
    if (i >= 37) near(s.at(i / 30 + 0.05)[0], 1, 0.01);
  }
});

test("depth can be kept from running ahead", () => {
  const s = new Smoother(1, 5, Infinity);
  let last;
  for (let i = 0; i <= 30; i++) last = s.step([i / 30], i / 30);
  assert.deepEqual(s.at(1.05), last);
});

test("with only 12 pictures a second it makes up for the smoothing but does not guess ahead", () => {
  const s = new Smoother(1, 5);
  for (let i = 0; i <= 24; i++) s.step([i / 12], i / 12); // 1 m/s
  near(s.at(2)[0], 2, 0.01);
  near(s.at(2.08)[0], 2, 0.01);
});

test("a point the camera cannot see hardly shakes, and is not moved on", () => {
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.1;
  const s = new Smoother(1, 5);
  let raw = 0, drawn = 0, lastRaw = 0, last = 0;
  for (let i = 0; i < 300; i++) {
    const value = noise();
    s.step([value], i / 30, [0]);
    const [now] = s.at(i / 30 + 0.05);
    if (i > 30) { raw += Math.abs(value - lastRaw); drawn += Math.abs(now - last); }
    [lastRaw, last] = [value, now];
  }
  assert.ok(drawn < raw * 0.05, `shake only fell to ${(100 * drawn) / raw}%`);
});

test("a body knows whether it faces the camera, stands side-on or shows its back", () => {
  near(turnedAway(standing()), -1, 0.001);
  near(turnedAway(turned(standing(), 90)), 0, 0.001);
  near(turnedAway(turned(standing(), 180)), 1, 0.001);
});

test("from behind, a foot that the model draws too short still reads flat", () => {
  const [w, h, f] = [1280, 720, 0.8 * 1280];
  const real = turned(standing(), 180).map((p, i) => (i >= 31 ? { ...p, z: p.z - 0.05 } : p)); // 15 cm feet
  const hips = { x: 0, y: 0, z: 3 };
  const image = real.map((p) => ({ x: 0.5 + (f * p.x) / (p.z + hips.z) / w, y: 0.5 + (f * p.y) / (p.z + hips.z) / h }));
  const world = real.map((p, i) => (i >= 31 ? { ...p, z: p.z - 0.12 } : p));
  near(angles(placeInRoom(world, image, w, h).points).left.ankle, 0, 6);
});

test("trust is full for a seen point, partial for a covered one and none outside the picture", () => {
  const at = (x, visibility) => ({ x, y: 0.5, visibility });
  assert.deepEqual(trustIn([at(0.5, 0.9), at(0.5, 0.25), at(1.1, 0.9)]), [1, 0.5, 0]);
});

test("the skeleton shows a step or a jump and then comes back to the middle", () => {
  for (const rate of [12, 30]) {
    const start = { n: 0, x: 0, y: 0 };
    const run = (from, to, x, y) => { for (let i = from * rate; i < to * rate; i++) settle(start, { x, y }, i / rate); };
    run(0, 5, 0.4, 0);
    assert.ok(Math.abs(start.x - 0.4) < 1e-9);
    run(5, 5.25, 1.4, 0);
    assert.ok(1.4 - start.x > 0.8, "the step shows");
    run(5.25, 13, 1.4, 0);
    assert.ok(1.4 - start.x < 0.03, "and is back in the middle");
    run(13, 13.5, 1.4, 0.2);
    assert.ok(start.y < 0.06, "a jump hardly moves the floor");
  }
});

test("a squat or a raised knee seen from the front or back bends the legs although the model draws them flat", () => {
  const [w, h, f] = [1280, 720, 0.8 * 1280];
  const lengths = new FixedBones();
  lengths.apply(withCentres(standing()));
  for (const back of [1, -1]) for (const bend of [0, 60, 90]) {
    const turned = (p) => p.map((q) => ({ ...q, x: back * q.x, z: back * q.z }));
    const real = standing(), flat = standing();
    const sin = Math.sin((bend * Math.PI) / 180), cos = Math.cos((bend * Math.PI) / 180);
    for (const s of [0, 1]) {
      const knee = { ...real[25 + s], y: 0.42 * cos, z: -0.42 * sin }; // thigh forward, shin straight down
      real[25 + s] = knee;
      for (const [i, down, ahead] of [[27, 0.4, 0], [29, 0.45, 0.05], [31, 0.45, -0.15]])
        real[i + s] = { ...real[i + s], y: knee.y + down, z: knee.z + ahead };
      for (const i of [25, 27, 29, 31]) flat[i + s] = { ...real[i + s], z: real[i + s].z * 0.2 };
    }
    const image = turned(real).map((p) => ({ x: 0.5 + (f * p.x) / (p.z + 3) / w, y: 0.5 + (f * p.y) / (p.z + 3) / h }));
    const got = angles(placeInRoom(turned(flat), image, w, h, lengths.lengths).points.slice(0, 33));
    near(got.left.knee, bend, 8);
    near(got.right.hip, bend, 8);
  }
});
