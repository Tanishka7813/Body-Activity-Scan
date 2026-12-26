import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { BlinkMeter, Neutral, faceNumbers, headAngles, headDirections, headMatrix, headPoints, lookingAt, photoColours, tongueReach } from "./face-metrics.js";
import { AVERAGE_FACE } from "./face-shape.js";

const near = (actual, expected, tolerance = 0.5) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

// A plain face in mm: x to the person's left, y up, z forward, from the middle of the eyes.
function face({ jaw = 0, lips = 0, browLeft = 0, eyes = 0 } = {}) {
  const p = Array.from({ length: 478 }, () => ({ x: 0, y: 0, z: 0 }));
  const put = (i, x, y, z = 0) => (p[i] = { x, y, z });
  for (const [s, out, inner, iris, lids, brow] of [
    [1, 263, 362, 473, [[385, 380], [386, 374], [387, 373]], [336, 296, 334, 293, 300]],
    [-1, 33, 133, 468, [[158, 153], [159, 145], [160, 144]], [107, 66, 105, 63, 70]],
  ]) {
    put(out, 45 * s, 0);
    put(inner, 17 * s, 0);
    put(iris, 31 * s + eyes, 0);
    for (const [up, low] of lids) put(up, 31 * s, 5), put(low, 31 * s, -5);
    for (const i of brow) put(i, 31 * s, 20 + (s === 1 ? browLeft : 0), 5);
  }
  put(2, 0, -45, 15);
  put(13, 0, -62, 12);
  put(14, 0, -62 - lips, 12);
  put(61, -25, -63);
  put(291, 25, -63);
  put(152, 0, -110 - jaw);
  return p;
}

const SCORES = new Proxy({}, { get: () => 0 });

// The face as the camera sees it, in a 1280 x 720 picture.
function seen(points, { turn = 0, nod = 0, tilt = 0 } = {}, pixels = 2) {
  const r = Math.PI / 180;
  const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-nod * r, turn * r, -tilt * r, "YXZ"));
  const landmarks = points.map((q) => {
    const v = new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(matrix).multiplyScalar(pixels);
    return { x: (640 + v.x) / 1280, y: (300 - v.y) / 720, z: -v.z / 1280 };
  });
  return { landmarks, matrix: matrix.elements };
}

function measure(points, pose, scores = SCORES) {
  const neutral = new Neutral();
  const read = (from, turned) => {
    const { landmarks, matrix } = seen(from, turned);
    return { p: headPoints(landmarks, matrix, 1280, 720), head: headAngles(matrix) };
  };
  const calm = read(face());
  for (let i = 0; i < 25; i++) neutral.step(calm.p, SCORES, calm.head);
  const { p, head } = read(points, pose);
  return faceNumbers(p, scores, head, neutral.rest);
}

test("head angles come back for turn, nod and tilt together", () => {
  for (const pose of [{ turn: 30 }, { nod: 20 }, { tilt: 15 }, { turn: -25, nod: -10, tilt: 12 }]) {
    const { matrix } = seen(face(), pose), found = headAngles(matrix);
    for (const name of ["turn", "nod", "tilt"]) near(found[name], pose[name] ?? 0, 0.01);
  }
});

test("the body model's ears and nose give the head's turn all the way round", () => {
  for (const turn of [0, 45, 90, 135, 179, -135, -90, -45]) {
    const r = (turn * Math.PI) / 180, body = [];
    const put = (i, x, y, z) => (body[i] = { x: x * Math.cos(r) + z * Math.sin(r), y: -y, z: x * Math.sin(r) - z * Math.cos(r) }); // y down, z away
    const drop = Math.tan(((1.5 + 8.5 * Math.cos(r)) * Math.PI) / 180);
    put(0, 0, -0.1 * drop, 0.1);
    put(7, 0.08, 0, 0);
    put(8, -0.08, 0, 0);
    const found = headAngles(headMatrix(headDirections(body)));
    near(found.turn, turn, 0.01);
    near(found.nod, 0, 0.5);
    near(found.tilt, 0, 0.01);
  }
});

test("mouth, jaw and brow are in mm and do not change when the head turns", () => {
  for (const pose of [{}, { turn: 30, nod: -15, tilt: 10 }]) {
    const n = measure(face({ jaw: 18, lips: 20, browLeft: 6 }), pose);
    near(n.mouth.lips, 20);
    near(n.mouth.width, 50);
    near(n.mouth.open, 40);
    near(n.jaw.open, 18);
    near(n.left.brow, 6);
    near(n.right.brow, 0);
    near(n.left.opening, 10);
  }
});

test("gaze adds the eyes to the head", () => {
  const n = measure(face({ eyes: 12 * Math.sin(Math.PI / 9) }), { turn: 10 });
  near(n.eyes.sideways, 20);
  near(n.gaze.sideways, 30);
  assert.equal(lookingAt(n.gaze), "left");
  assert.equal(lookingAt({ sideways: -15, up: -20 }), "down right");
  assert.equal(lookingAt({ sideways: 3, up: -4 }), "camera");
});

test("nothing is measured from a relaxed face before there is one", () => {
  const { landmarks, matrix } = seen(face());
  const n = faceNumbers(headPoints(landmarks, matrix, 1280, 720), SCORES, headAngles(matrix), null);
  assert.equal(n.left.brow, null);
  assert.equal(n.gaze, null);
  assert.equal(n.jaw.open, null);
});

// Eyes that close and open again over 40 ms each way, half closed for `length` seconds.
const blinks = (starts, length) => (t) =>
  Math.max(0, ...starts.map((s) => Math.min(1, Math.max(0, Math.min((t - s) / 0.04 + 0.5, (s + length - t) / 0.04 + 0.5)))));

test("blinks are counted and timed at 30 and at 15 pictures a second", () => {
  for (const rate of [30, 15]) {
    const meter = new BlinkMeter(), eyes = blinks([2, 6, 11], 0.2);
    for (let t = 0; t < 20; t += 1 / rate) meter.step(t, eyes(t));
    assert.equal(meter.count, 3);
    near(meter.average, 0.2, 0.5 / rate + 0.02);
    near(meter.perMinute, 9, 0.2);
  }
});

test("closed eyes are not a blink, and a lost face does not make one", () => {
  const meter = new BlinkMeter(), eyes = blinks([2], 3);
  for (let t = 0; t < 8; t += 1 / 30) meter.step(t, eyes(t));
  assert.equal(meter.count, 0);
  near(meter.closedShare, 37.5, 1);
  for (let t = 8; t < 8.5; t += 1 / 30) meter.step(t, 0.45); // looking down
  meter.step(8.52, 0);
  assert.equal(meter.count, 0);
  meter.step(8.6, 0.9);
  meter.step(12, 0);
  meter.step(12.03, 0);
  assert.equal(meter.count, 0);
});

const SKIN = [200, 150, 125], HAIR = [40, 28, 20], WALL = [120, 140, 160];
// The average face in a picture: 146 mm from forehead to chin, hair down to `hairTo` mm, on a wall.
const portrait = ({ hairTo = 20, hair = HAIR, shaded = hair, wall = WALL }) => photoColours((x, y) => {
  if (Math.abs(x) > 180 || Math.abs(y) > 180) return null;
  if (Math.hypot(x / 76, (y - 16) / 76) < 1) return SKIN;
  return Math.hypot(x / 105, (y + 10) / 110) < 1 && y < 0 || (Math.abs(x) < 105 && y >= 0 && y < hairTo) ? (y < 0 ? hair : shaded) : wall;
}, AVERAGE_FACE.map(({ x, y }) => ({ x, y: -y })));

test("the picture gives the skin and hair colours", () => {
  const { skin, hair } = portrait({});
  assert.deepEqual([skin, hair], [SKIN, HAIR]);
});

test("long hair is seen beside the jaw, short hair and a bald head are not long", () => {
  assert.equal(portrait({ hairTo: 150 }).longHair, true);
  assert.equal(portrait({ hairTo: 20 }).longHair, false);
  assert.equal(portrait({ hairTo: 150, hair: SKIN }).longHair, false);
});

test("long hair counts when it is darker beside the jaw than on top", () => {
  assert.equal(portrait({ hairTo: 150, hair: [71, 52, 44], shaded: [22, 11, 6] }).longHair, true);
});

test("a wall of the hair's colour does not count as long hair", () => {
  assert.equal(portrait({ wall: HAIR }).longHair, null);
});

// A mouth 20 mm open. `tip` is how far below the lower inner lip the tongue ends, in mm; null is a tongue that stays in.
function mouth({ tip = null, open = 20, skin = SKIN }) {
  const landmarks = AVERAGE_FACE.map(({ x, y }) => ({ x, y: -y })), lip = landmarks[13].y, low = lip + open;
  for (const [i, y] of [[14, low], [17, low + 10], [152, low + 45]]) landmarks[i] = { x: 0, y };
  return tongueReach((x, y) => {
    if (Math.abs(x) < 20 && tip !== null && y > lip + 0.3 * open && y < low + tip) return [205, 100, 105];
    if (Math.abs(x) < 20 && y > lip && y < low) return y > low - 5 ? [225, 215, 195] : [50, 20, 20]; // lower teeth, dark mouth
    return y >= low && y < low + 10 ? [180, 100, 95] : skin;
  }, landmarks);
}

test("a tongue that is out is found, and how far", () => {
  near(mouth({ tip: 30 }), 30 / 45, 0.1);
  near(mouth({ tip: 45 }), 1, 0.1);
  near(mouth({ tip: 30, skin: [95, 62, 48] }), 30 / 45, 0.1);
  assert.ok(mouth({ tip: 30 }) > mouth({ tip: 15 }));
});

test("an open mouth, lips and closed lips are not a tongue", () => {
  assert.equal(mouth({}), 0);
  assert.equal(mouth({ open: 1 }), 0);
  assert.equal(mouth({ open: 1, tip: 30 }), 0);
});
