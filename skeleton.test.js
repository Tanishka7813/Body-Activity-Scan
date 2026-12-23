import assert from "node:assert/strict";
import { test } from "node:test";
import { Matrix4, Vector3 } from "three";
import { FixedBones, HIPS, NECK, jointAngles, withCentres } from "./pose.js";
import { CENTRE, FINGERS, JOINTS, partOf, placeParts } from "./skeleton.js";

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} is not within ${tolerance} of ${expected}`);

// A person in MediaPipe axes (x right, y down, z away), facing the camera. `bend` moves the points about.
function person(bend = () => 0) {
  const p = Array.from({ length: 33 }, () => [0, -0.7, 0]);
  p[0] = [0, -0.67, -0.12];
  for (const [s, m] of [[0, 1], [1, -1]]) {
    Object.assign(p, {
      [7 + s]: [0.07 * m, -0.69, 0], [11 + s]: [0.17 * m, -0.5, 0], [13 + s]: [0.2 * m, -0.22, 0.01],
      [15 + s]: [0.2 * m, 0.03, -0.02], [17 + s]: [0.2 * m, 0.11, 0], [19 + s]: [0.2 * m, 0.12, -0.05],
      [21 + s]: [0.2 * m, 0.08, -0.06], [23 + s]: [0.1 * m, 0, 0], [25 + s]: [0.1 * m, 0.41, -0.005],
      [27 + s]: [0.1 * m, 0.81, 0], [29 + s]: [0.1 * m, 0.875, 0.05], [31 + s]: [0.12 * m, 0.875, -0.16],
    });
  }
  return withCentres(p.map(([x, y, z], i) => ({ x: x + bend(i, 0), y: y + bend(i, 1), z: z + bend(i, 2), seen: true })));
}
const place = (points) => placeParts(new FixedBones().apply(points), points);

// Joint positions as the placed bones have them, in MediaPipe axes so that jointAngles can read them.
function jointsOf(parts) {
  const at = (part, joint) => {
    const v = joint.clone().applyMatrix4(parts[part].matrix);
    return { x: v.x, y: -v.y, z: -v.z, seen: true };
  };
  const p = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, seen: true }));
  ["left", "right"].forEach((side, s) => {
    const j = (name) => (s ? new Vector3(-JOINTS[name].x, JOINTS[name].y, JOINTS[name].z) : JOINTS[name]);
    const holds = {
      11: ["humerus", "shoulder"], 13: ["humerus", "elbow"], 15: ["hand", "wrist"], 23: ["femur", "hip"],
      25: ["femur", "knee"], 27: ["shin", "ankle"], 29: ["foot", "heel"], 31: ["foot", "toe"],
    };
    for (const [i, [part, joint]] of Object.entries(holds)) p[+i + s] = at(`${side}-${part}`, j(joint));
  });
  const all = withCentres(p);
  all[HIPS] = at("pelvis", CENTRE.hips);
  all[NECK] = at("thorax", CENTRE.neck);
  return all;
}

test("the bones bend by the same angles the app shows, in any pose", () => {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 300; n++) {
    const points = person(() => (random() - 0.5) * 0.3);
    const shown = jointAngles(points), bones = jointAngles(jointsOf(place(points)));
    for (const way of ["trunkForward", "trunkLeft"]) near(bones[way], shown[way], 0.01, way);
    for (const side of ["left", "right"])
      for (const joint of Object.keys(shown[side])) near(bones[side][joint], shown[side][joint], 0.01, `${side} ${joint}`);
  }
});

test("neighbouring bones meet at the tracked joint", () => {
  const points = person((i, axis) => ((i * 7 + axis * 3) % 5) * 0.03), parts = place(points), fixed = new FixedBones().apply(points);
  const meet = (joint, i, ...names) => {
    for (const name of names) {
      const v = joint.clone().applyMatrix4(parts[name].matrix);
      near(Math.hypot(v.x - fixed[i].x, v.y + fixed[i].y, v.z + fixed[i].z), 0, 1e-6, name);
    }
  };
  meet(JOINTS.shoulder, 11, "left-humerus", "left-scapula");
  meet(JOINTS.elbow, 13, "left-humerus", "left-ulna");
  meet(JOINTS.hip, 23, "left-femur");
  meet(JOINTS.knee, 25, "left-femur", "left-shin");
  meet(JOINTS.ankle, 27, "left-shin", "left-foot");
});

test("bones keep their own side and face forward", () => {
  const parts = place(person());
  for (const [name, { matrix }] of Object.entries(parts)) {
    assert.ok(matrix.determinant() > 0, `${name} is turned inside out`);
    const forward = new Vector3(0, 0, 1).transformDirection(matrix);
    if (!/hand|radius|thumb|index|middle|ring|little/.test(name)) assert.ok(forward.z > 0.8, `${name} faces ${forward.z}`);
  }
});

test("a nearly straight knee or elbow does not spin the bones", () => {
  const turned = (a, b) => (Math.acos(Math.min(1, (new Matrix4().multiplyMatrices(a.clone().invert(), b).elements.reduce((s, v, i) => s + (i % 5 === 0 && i < 15 ? v : 0), 0) - 1) / 2)) * 180) / Math.PI;
  const wobble = (dx, dz) => place(person((i, axis) => ([13, 14, 25, 26].includes(i) ? [dx, 0, dz][axis] : 0)));
  const still = wobble(0, 0);
  for (const [dx, dz] of [[0.01, 0], [-0.01, 0], [0, 0.01], [0, -0.01], [0.007, 0.007]])
    for (const name of ["left-femur", "right-femur", "left-shin", "left-humerus", "right-humerus"])
      near(turned(still[name].matrix, wobble(dx, dz)[name].matrix), 0, 15, `${name} turn`);
});

test("hidden points hide their bones, and unknown bones are reported", () => {
  const points = person();
  points[27].seen = false;
  const parts = place(points);
  assert.equal(parts["left-shin"].seen, false);
  assert.equal(parts["left-femur"].seen, true);
  assert.equal(parts["right-shin"].seen, true);
  assert.equal(partOf("right-navicular"), "right-foot");
  assert.equal(partOf("right-nasal-bone"), "head");
  assert.equal(partOf("left-lower-costal-cartilages"), "thorax");
  assert.throws(() => partOf("left-wing"));
});

// MediaPipe's 21 hand points: the wrist, then four for each finger from the thumb to the little finger.
// `bend` turns each finger bone further than the one before, in degrees; 0 leaves the hand as it is in the model file.
function handPoints(side, bend) {
  const m = side === "left" ? 1 : -1, points = [JOINTS.wrist.clone()];
  for (const joints of Object.values(FINGERS)) {
    const at = joints[0].clone();
    points.push(at.clone());
    for (let n = 0; n < 3; n++) {
      const bone = joints[n + 1].clone().sub(joints[n]).applyAxisAngle(new Vector3(1, 0, 0), (-bend * (n + 1) * Math.PI) / 180);
      points.push(at.add(bone).clone());
    }
  }
  return points.map((v) => ({ x: (m * v.x) / 2.5, y: -v.y / 2.5, z: -v.z / 2.5 }));
}

test("every finger bone points where the tracked finger points, and the joints stay together", () => {
  const points = person();
  for (const bend of [-20, 0, 30, 80]) {
    const hands = ["left", "right"].map((side) => handPoints(side, bend));
    const parts = placeParts(new FixedBones().apply(points), points, hands.map((points) => ({ points, found: true })));
    ["left", "right"].forEach((side, s) => {
      Object.entries(FINGERS).forEach(([finger, joints], f) => {
        const at = (n, part) => joints[n].clone().multiply(new Vector3(s ? -1 : 1, 1, 1)).applyMatrix4(parts[part].matrix);
        for (let n = 0; n < 3; n++) {
          const name = `${side}-${finger}-${n + 1}`, before = n ? `${side}-${finger}-${n}` : `${side}-hand`;
          near(at(n, name).distanceTo(at(n, before)), 0, 1e-6, `${name} leaves its joint`);
          const [a, b] = [hands[s][1 + 4 * f + n], hands[s][2 + 4 * f + n]];
          const tracked = new Vector3(b.x - a.x, a.y - b.y, a.z - b.z);
          near((at(n + 1, name).sub(at(n, name)).angleTo(tracked) * 180) / Math.PI, 0, 0.01, `${name} at bend ${bend}`);
          assert.ok(parts[name].seen);
          assert.ok(parts[name].matrix.determinant() > 0, `${name} is turned inside out`);
        }
      });
    });
  }
});

test("a hand held as in the model file keeps its fingers straight on the palm", () => {
  const points = person(), hands = ["left", "right"].map((side) => ({ points: handPoints(side, 0), found: true }));
  const parts = placeParts(new FixedBones().apply(points), points, hands);
  for (const side of ["left", "right"])
    for (const finger of Object.keys(FINGERS))
      parts[`${side}-${finger}-3`].matrix.elements.forEach((v, i) => near(v, parts[`${side}-hand`].matrix.elements[i], 0.01, `${side} ${finger} ${i}`)); // under 2 degrees
});

test("without a tracked hand the fingers rest on the palm and are drawn as a guess", () => {
  const parts = place(person());
  assert.equal(parts["left-hand"].seen, true);
  assert.equal(parts["left-index-2"].seen, false);
  parts["left-index-2"].matrix.elements.forEach((v, i) => near(v, parts["left-hand"].matrix.elements[i], 1e-6, i));
  assert.equal(partOf("left-first-metacarpal-bone"), "left-thumb-1");
  assert.equal(partOf("right-thumb-distal-phalanx"), "right-thumb-3");
  assert.equal(partOf("left-little-finger-middle-phalanx"), "left-little-2");
  assert.equal(partOf("left-second-metacarpal-bone"), "left-hand");
});

// Bends of a drawn finger at the knuckle, middle and end joint, in degrees.
function bends(parts, side, finger) {
  const at = (joint, part) => joint.clone().multiply(new Vector3(side === "left" ? 1 : -1, 1, 1)).applyMatrix4(parts[`${side}-${part}`].matrix);
  const joints = FINGERS[finger], bone = (n) => at(joints[n], `${finger}-${n}`).sub(at(joints[n - 1], `${finger}-${n}`));
  const palm = at(joints[0], "hand").sub(at(JOINTS.wrist, "hand"));
  return [palm.angleTo(bone(1)), bone(1).angleTo(bone(2)), bone(2).angleTo(bone(3))].map((a) => (a * 180) / Math.PI);
}
// Straight fingers bent by the given degrees at the knuckle, middle and end joint.
function bentHand(side, ...degrees) {
  const m = side === "left" ? 1 : -1, points = [new Vector3()];
  [-0.04, -0.03, -0.01, 0.01, 0.03].forEach((x, f) => {
    const palm = new Vector3(-x, f ? 0.09 : 0.04, 0), along = palm.clone().normalize(), at = palm.clone(); // the thumb is on the left hand's left
    points.push(at.clone());
    for (const bend of degrees) points.push(at.addScaledVector(along.applyAxisAngle(new Vector3(1, 0, 0), ((f ? bend : 0) * Math.PI) / 180), 0.03).clone());
  });
  return points.map((v) => ({ x: m * v.x, y: -v.y, z: -v.z }));
}

test("a clenched fist closes at the knuckles, although the hand model bends them only half-way", () => {
  const points = person();
  const drawn = (...degrees) => {
    const hands = ["left", "right"].map((side) => ({ points: bentHand(side, ...degrees), found: true }));
    const parts = placeParts(new FixedBones().apply(points), points, hands);
    return ["left", "right"].map((side) => bends(parts, side, "middle"));
  };
  for (const [knuckle, middle, end] of drawn(41, 90, 52)) {
    near(knuckle, 80, 4, "knuckle of a fist");
    near(middle, 90, 1, "middle joint");
    near(end, 52, 1, "end joint");
  }
  for (const [knuckle] of drawn(20, 40, 25)) near(knuckle, 20, 4, "knuckle of a half-open hand");
  for (const [knuckle] of drawn(5, 5, 5)) near(knuckle, 5, 4, "knuckle of an open hand");
});

test("a lost hand keeps its last shape, turns with the arm and is drawn as a guess", () => {
  const points = person(), fixed = new FixedBones().apply(points);
  const fist = { points: bentHand("left", 80, 90, 60), found: true };
  const seen = placeParts(fixed, points, [fist, null]);
  // The arm has moved since: everything turned a quarter about the up axis.
  const turned = points.map((p) => ({ ...p, x: p.z, z: -p.x }));
  const lost = placeParts(new FixedBones().apply(turned), turned, [{ ...fist, found: false }, null]);
  bends(seen, "left", "ring").forEach((bend, n) => near(bends(lost, "left", "ring")[n], bend, 3, `joint ${n}`));
  assert.equal(lost["left-ring-2"].seen, false);
  assert.equal(seen["left-ring-2"].seen, true);
});
