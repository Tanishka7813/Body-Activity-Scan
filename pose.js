// Pose maths only, no browser code, so `npm test` can check it.
// Points use MediaPipe's numbering and axes: x right, y down, z away from the camera, in metres from the hips.
// In MediaPipe's numbering a left point is odd and its right twin is the next number.

// Three centre points added after MediaPipe's 33.
export const HIPS = 33, NECK = 34, HEAD = 35;

// [parent, child], listed so that every parent is placed before its children.
export const BONES = [
  [HIPS, NECK], [NECK, HEAD], [HEAD, 0],
  [NECK, 11], [11, 13], [13, 15], [15, 19],
  [NECK, 12], [12, 14], [14, 16], [16, 20],
  [HIPS, 23], [23, 25], [25, 27], [27, 29], [29, 31],
  [HIPS, 24], [24, 26], [26, 28], [28, 30], [30, 32],
];

export function withCentres(p) {
  const middle = (a, b) => ({
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, seen: a.seen && b.seen,
  });
  return [...p, middle(p[23], p[24]), middle(p[11], p[12]), middle(p[7], p[8])];
}

// Degrees between the directions a->b and c->d. Null if a point is hidden or a direction has no length.
function between(a, b, c, d) {
  if (!(a.seen && b.seen && c.seen && d.seen)) return null;
  const u = [b.x - a.x, b.y - a.y, b.z - a.z];
  const v = [d.x - c.x, d.y - c.y, d.z - c.z];
  const size = Math.hypot(...u) * Math.hypot(...v);
  if (size < 1e-9) return null;
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / size;
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

// The direction a->b split into how much of it points to the body's left, up and forward; together they have length 1.
// low->high is the body's up and right->left its left side. Null if a point is hidden or a direction has no length.
function inBody(a, b, low, high, right, left) {
  if (![a, b, low, high, right, left].every((q) => q.seen)) return null;
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const unit = (v) => {
    const size = Math.hypot(...v);
    return v.map((c) => c / (size > 1e-9 ? size : NaN));
  };
  const to = (q, r) => [r.x - q.x, r.y - q.y, r.z - q.z];
  const along = unit(to(a, b)), up = unit(to(low, high)), across = to(right, left), rise = dot(across, up);
  const side = unit(across.map((c, i) => c - rise * up[i]));
  const front = [side[1] * up[2] - side[2] * up[1], side[2] * up[0] - side[0] * up[2], side[0] * up[1] - side[1] * up[0]];
  const parts = { left: dot(along, side), up: dot(along, up), forward: dot(along, front) };
  return Number.isNaN(parts.left + parts.up + parts.forward) ? null : parts;
}
const DEGREES = 180 / Math.PI;
// Degrees from x towards y. Null within 20 degrees of the axis it turns about, where the direction is mostly noise.
const turn = (y, x) => (Math.hypot(y, x) < Math.sin(20 / DEGREES) ? null : Math.atan2(y, x) * DEGREES);
// Degrees that a direction split by inBody leans to the body's left.
const sideways = (d) => Math.atan2(d.left, Math.hypot(d.up, d.forward)) * DEGREES;

// Straight is 0 and bending counts up. Expects the output of withCentres.
// Hip and trunk are split in the ISB standard's order: bending forward first, then sideways. The hip is measured from the trunk.
// shortcut: `up` is the camera's up unless given, so a tilted laptop lid shifts trunk lean; measure it if lean matters
export function jointAngles(p, up = { x: 0, y: -1, z: 0 }) {
  const side = (s) => {
    const [shoulder, elbow, wrist, hip, knee, ankle, heel, toe] =
      [11, 13, 15, 23, 25, 27, 29, 31].map((i) => p[i + s]);
    const foot = between(ankle, knee, heel, toe), out = s ? -1 : 1;
    const arm = inBody(shoulder, elbow, p[HIPS], p[NECK], p[12], p[11]);
    const thigh = inBody(hip, knee, p[HIPS], p[NECK], p[24], p[23]);
    return {
      shoulder: between(p[NECK], p[HIPS], shoulder, elbow),
      shoulderWay: arm && turn(arm.forward, out * arm.left), // 0 is out to the side, 90 forward, -90 backward
      elbow: between(shoulder, elbow, elbow, wrist),
      hip: thigh && turn(thigh.forward, -thigh.up), // plus is forward, minus is backward
      hipOut: thigh && out * sideways(thigh), // plus is away from the other leg
      knee: between(hip, knee, knee, ankle),
      ankle: foot === null ? null : 90 - foot, // plus is toes up, minus is toes down
    };
  };
  const lean = inBody(p[HIPS], p[NECK], { x: 0, y: 0, z: 0, seen: true }, { ...up, seen: true }, p[24], p[23]);
  return { left: side(0), right: side(1), trunkForward: lean && turn(lean.forward, lean.up), trunkLeft: lean && sideways(lean) };
}

// 1 euro filter (Casiez et al., 2012): smooths hard when slow, lightly when fast.
// `at` also makes up for delay: it moves each value on by its speed, to where the body is by now. With few pictures a second
// the speed is out of date and guessing ahead does harm (seen in a real recording), so then it only undoes the smoothing.
export class Smoother {
  constructor(minCutoff, beta, steady = 0.1) {
    this.minCutoff = minCutoff; // Hz; lower is steadier
    this.beta = beta; // higher is less lag in fast moves
    this.steady = steady; // m/s; slower than this is mostly noise and is not moved on. Infinity never moves on
  }
  step(values, t) {
    const dt = t - this.t;
    this.t = t;
    const raw = this.raw;
    this.raw = [...values];
    if (!(dt > 0 && dt < 0.5)) {
      this.speed = values.map(() => 0);
      this.behind = values.map(() => 0);
      this.gap = 1 / 30;
      return (this.last = [...values]);
    }
    this.gap += 0.1 * (dt - this.gap); // the usual time between pictures
    const weight = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.last = values.map((value, i) => {
      this.speed[i] += weight(5) * ((value - raw[i]) / dt - this.speed[i]);
      const share = weight(this.minCutoff + this.beta * Math.abs(this.speed[i]));
      this.behind[i] = (dt * (1 - share)) / share; // seconds that smoothing holds back a steady move
      return this.last[i] + share * (value - this.last[i]);
    });
    return [...this.last];
  }
  at(t) {
    const reach = 0.1 * Math.min(1, Math.max(0, (1 / 15 - this.gap) / (1 / 15 - 1 / 25))); // all from 25 a second, none below 15
    const since = Math.min(reach, Math.max(0, t - this.t));
    return this.last.map((value, i) => {
      const v = this.speed[i], trust = v ? v ** 2 / (v ** 2 + this.steady ** 2) : 0;
      return value + trust * v * (this.behind[i] + since);
    });
  }
}

// Gives each bone one length, the median of its first 60 clear frames, and keeps only its direction from the model.
export class FixedBones {
  samples = BONES.map(() => []);
  lengths = [];
  apply(p, learn = true) {
    const out = [...p];
    BONES.forEach(([parent, child], i) => {
      const [a, b] = [p[parent], p[child]];
      const d = [b.x - a.x, b.y - a.y, b.z - a.z];
      const now = Math.hypot(...d);
      const samples = this.samples[i];
      if (learn && a.seen && b.seen && samples.length < 60) {
        samples.push(now);
        this.lengths[i] = [...samples].sort((m, n) => m - n)[samples.length >> 1];
      }
      const scale = now > 1e-9 ? (this.lengths[i] ?? now) / now : 0;
      const from = out[parent];
      out[child] = { ...b, x: from.x + d[0] * scale, y: from.y + d[1] * scale, z: from.z + d[2] * scale };
    });
    return out;
  }
}

// shortcut: assumes a typical lens (about 64 degrees wide); calibrate the camera if distances must be right
const lens = (width, height) => 0.8 * Math.max(width, height);

// Places the body in the room, in metres from the camera. Null if too little is visible.
// The picture decides sideways and up-down position, and the 3D points only depth: against a figure with known
// angles this beat the 3D points alone for every joint and viewing direction.
// `world` points carry `seen`; `image` points are 0..1 across the picture.
export function placeInRoom(world, image, width, height) {
  const f = lens(width, height);
  const pixels = image.map((p) => ({ x: (p.x - 0.5) * width, y: (p.y - 0.5) * height }));
  // Least squares for the distance that best lines the 3D points up with the picture.
  let n = 0, u = 0, v = 0, ru = 0, rv = 0, uu = 0, ur = 0;
  world.forEach((p, i) => {
    if (!p.seen) return;
    const { x, y } = pixels[i];
    const rx = x * p.z - f * p.x, ry = y * p.z - f * p.y;
    n += 1; u += x; v += y; ru += rx; rv += ry;
    uu += x * x + y * y; ur += x * rx + y * ry;
  });
  const spread = uu - (u * u + v * v) / n;
  if (n < 8 || spread < 1) return null;
  const distance = ((u * ru + v * rv) / n - ur) / spread;
  const room = world.map((p, i) => {
    const z = distance + p.z;
    return { x: (pixels[i].x * z) / f, y: (pixels[i].y * z) / f, z, seen: p.seen };
  });
  const hips = { x: (room[23].x + room[24].x) / 2, y: (room[23].y + room[24].y) / 2, z: (room[23].z + room[24].z) / 2 };
  return { hips, points: room.map((p) => ({ ...p, x: p.x - hips.x, y: p.y - hips.y, z: p.z - hips.z })) };
}

// The square of the picture that holds one hand, in pixels. `placed` is from placeInRoom; `s` is 0 for left, 1 for right.
// The hand's distance sets the size, because a hand that points at the camera looks short.
export function handSquare(image, placed, s, width, height) {
  const distance = Math.max(0.2, placed.hips.z + placed.points[15 + s].z);
  const size = (0.4 * lens(width, height)) / distance; // 40 cm, so the hand still fits when the body model is a bit off
  const [little, index] = [image[17 + s], image[19 + s]]; // the knuckles, halfway between wrist and fingertips
  return { x: ((little.x + index.x) / 2) * width - size / 2, y: ((little.y + index.y) / 2) * height - size / 2, size };
}
