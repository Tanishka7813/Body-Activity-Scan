// Turns MediaPipe's face points into numbers. No drawing here, so `npm test` can check it.
// Left and right are always the person's own. Millimetres assume an average adult: 90 mm between the outer corners of the eyes.

const EYE_SPAN = 90; // mm
const EYEBALL = 12; // mm, radius
const DEGREES = 180 / Math.PI;

const LEFT = { score: "Left", iris: 473, corners: [362, 263], lids: [[385, 380], [386, 374], [387, 373]], brow: [336, 296, 334, 293, 300] };
const RIGHT = { score: "Right", iris: 468, corners: [133, 33], lids: [[158, 153], [159, 145], [160, 144]], brow: [107, 66, 105, 63, 70] };
const CHIN = 152, NOSE_BASE = 2, LIP_TOP = 13, LIP_BOTTOM = 14, MOUTH = [61, 291];

const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const middle = (points) => ({ x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)), z: mean(points.map((p) => p.z)) });
const angleOf = (mm) => Math.asin(Math.max(-1, Math.min(1, mm / EYEBALL))) * DEGREES;

// `matrix` is MediaPipe's, column by column: x to the picture's right, y up, z towards the camera.
// Turn is plus to the person's left, nod plus is up, tilt plus is towards the left shoulder. 0 is facing the camera.
export function headAngles(m) {
  return {
    turn: Math.atan2(m[8], m[10]) * DEGREES,
    nod: Math.asin(Math.max(-1, Math.min(1, m[9]))) * DEGREES,
    tilt: -Math.atan2(m[1], m[5]) * DEGREES,
  };
}

// How far the body model has the tip of the nose below the ears when the head is level: 10 degrees seen from the front, and from
// behind, where it guesses the nose, 7 degrees above them. Measured on a drawn figure.
const noseDrop = (facing) => (1.5 + 8.5 * facing) / DEGREES; // `facing` is 1 for the front and -1 for the back

// Which way the head faces according to the body model, which knows the head from the side and from behind too.
// First the direction from the right ear to the left one, then the one from the ears to the nose: x right, y up, z to the camera.
export function headDirections(body) {
  const [nose, left, right] = [body[0], body[7], body[8]], ears = middle([left, right]);
  return [left.x - right.x, right.y - left.y, right.z - left.z, nose.x - ears.x, ears.y - nose.y, ears.z - nose.z];
}

// The same as a matrix like MediaPipe's face matrix, so that headAngles can read it.
export function headMatrix([ax, ay, az, bx, by, bz]) {
  const unit = (v) => v.map((c) => c / (Math.hypot(...v) || 1));
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const x = unit([ax, ay, az]), up = unit(cross([bx, by, bz], x)), ahead = cross(x, up);
  const drop = noseDrop(ahead[2]), z = ahead.map((c, i) => c * Math.cos(drop) + up[i] * Math.sin(drop)), y = cross(z, x);
  return [...x, 0, ...y, 0, ...z, 0, 0, 0, 0, 1];
}

// The points in millimetres in the head's own axes, from the middle of the eyes: x to the person's left, y up, z forward.
// Head movement is taken out, so what is left is the expression. `width` and `height` are the picture's, in pixels.
export function headPoints(landmarks, m, width, height) {
  const p = landmarks.map(({ x, y, z }) => ({ x: x * width, y: -y * height, z: -z * width }));
  const from = middle([p[33], p[263]]), size = EYE_SPAN / gap(p[33], p[263]);
  const along = (d, i) => size * (d.x * m[i] + d.y * m[i + 1] + d.z * m[i + 2]);
  return p.map((q) => {
    const d = { x: q.x - from.x, y: q.y - from.y, z: q.z - from.z };
    return { x: along(d, 0), y: along(d, 4), z: along(d, 8) };
  });
}

function eye(p, scores, { score, iris, corners, lids, brow }) {
  const centre = middle(corners.map((i) => p[i]));
  return {
    blink: scores[`eyeBlink${score}`],
    opening: mean(lids.map(([up, low]) => gap(p[up], p[low]))),
    sideways: angleOf(p[iris].x - centre.x),
    up: angleOf(p[iris].y - centre.y),
    brow: mean(brow.map((i) => p[i].y)) - centre.y,
  };
}

const raw = (p, scores) => ({
  left: eye(p, scores, LEFT),
  right: eye(p, scores, RIGHT),
  jaw: { open: p[NOSE_BASE].y - p[CHIN].y, sideways: p[CHIN].x - p[NOSE_BASE].x },
});

// Every face rests differently, so brows, eyes and jaw are measured from the person's own relaxed face:
// the median of the first second in which they look roughly at the camera with open eyes.
export class Neutral {
  samples = [];
  rest = null;
  step(p, scores, head) {
    if (this.rest || Math.abs(head.turn) > 20 || Math.abs(head.nod) > 25) return;
    const now = raw(p, scores);
    if (now.left.blink > 0.5 || now.right.blink > 0.5) return;
    if (this.samples.push(now) < 25) return;
    const part = (name) =>
      Object.fromEntries(Object.keys(now[name]).map((key) => [key, median(this.samples.map((s) => s[name][key]))]));
    this.rest = { left: part("left"), right: part("right"), jaw: part("jaw") };
  }
}

// All numbers of one picture. The ones measured from the relaxed face are null until that is known.
export function faceNumbers(p, scores, head, rest) {
  const now = raw(p, scores), percent = (name) => 100 * scores[name];
  const side = (name, { score }) => {
    const e = now[name], calm = rest?.[name], other = name === "left" ? 1 : -1;
    return {
      open: 100 * Math.max(0, Math.min(1, (1 - e.blink) / (1 - (calm?.blink ?? 0)))),
      opening: e.opening,
      brow: calm ? e.brow - calm.brow : null,
      browDown: percent(`browDown${score}`),
      squint: percent(`eyeSquint${score}`),
      smile: percent(`mouthSmile${score}`),
      frown: percent(`mouthFrown${score}`),
      cornerOut: other * p[MOUTH[name === "left" ? 1 : 0]].x, // mm from the middle of the face
      sideways: calm ? e.sideways - calm.sideways : null,
      up: calm ? e.up - calm.up : null,
    };
  };
  const left = side("left", LEFT), right = side("right", RIGHT);
  const eyes = rest ? { sideways: mean([left.sideways, right.sideways]), up: mean([left.up, right.up]) } : null;
  const lips = gap(p[LIP_TOP], p[LIP_BOTTOM]), width = gap(p[MOUTH[0]], p[MOUTH[1]]);
  return {
    left, right, head, eyes,
    blink: mean([now.left.blink, now.right.blink]),
    gaze: eyes && { sideways: head.turn + eyes.sideways, up: head.nod + eyes.up },
    mouth: { lips, width, open: (100 * lips) / width, pucker: percent("mouthPucker"), press: mean([percent("mouthPressLeft"), percent("mouthPressRight")]) },
    jaw: { open: rest ? now.jaw.open - rest.jaw.open : null, sideways: rest ? now.jaw.sideways - rest.jaw.sideways : null, forward: percent("jawForward") },
    nose: mean([percent("noseSneerLeft"), percent("noseSneerRight")]),
  };
}

// Where the person looks, in words. `gaze` is in degrees from the camera.
export function lookingAt(gaze) {
  const words = [gaze.up > 10 ? "up" : gaze.up < -10 ? "down" : "", gaze.sideways > 10 ? "left" : gaze.sideways < -10 ? "right" : ""];
  return words.filter(Boolean).join(" ") || "camera";
}

const between = (a, b, share) => ({ x: a.x + share * (b.x - a.x), y: a.y + share * (b.y - a.y) });

function skinColour(colourAt, landmarks) { // of the cheeks and the forehead
  const spots = [50, 280, 205, 425, 151].map((i) => colourAt(landmarks[i].x, landmarks[i].y) ?? [0, 0, 0]);
  return [0, 1, 2].map((c) => median(spots.map((spot) => spot[c])));
}

// How far the tongue is out: 0 is in the mouth, 1 is down to the chin. The face model does not know tongues, so this looks for
// their colour, redder than the skin, first between the lips and then below them. Same arguments as photoColours.
// shortcut: only straight down. A tongue pointing sideways or up shows as a short one; a trained tongue model would know better.
export function tongueReach(colourAt, landmarks) {
  const [upper, lower, lipEdge, chin] = [LIP_TOP, LIP_BOTTOM, 17, CHIN].map((i) => landmarks[i]);
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  if (far(upper, lower) < 0.03 * far(landmarks[10], chin)) return 0; // closed lips
  const light = ([r, g, b]) => r + g + b + 1, red = (rgb) => (rgb[0] - rgb[1]) / light(rgb), skin = skinColour(colourAt, landmarks);
  const isTongue = ({ x, y }) => {
    const rgb = colourAt(x, y);
    return !!rgb && red(rgb) > red(skin) + 0.04 && light(rgb) > 0.35 * light(skin); // the open mouth itself is dark
  };
  if (![0.5, 0.65, 0.8, 0.95].every((share) => isTongue(between(upper, lower, share)))) return 0; // teeth or a dark gap: it is in
  let below = 0;
  while (below < 1 && isTongue(between(lipEdge, chin, below + 0.1))) below += 0.1;
  const lip = far(lower, lipEdge) / far(lower, chin);
  return Math.min(1, lip + below * (1 - lip));
}

// The colours for the 3D head, and whether the hair is long, read from the picture. `colourAt(x, y)` gives [r, g, b], 0 to 255,
// or null outside the picture; `landmarks` are MediaPipe's, in the same units.
// shortcut: long hair is hair-coloured picture beside the jaw. Tied-back hair counts as short; a hair segmentation model would know better.
export function photoColours(colourAt, landmarks) {
  const colour = ({ x, y }) => colourAt(x, y);
  const [top, chin] = [landmarks[10], landmarks[CHIN]];
  const skin = skinColour(colourAt, landmarks);
  const far = (a, b) => (a && b ? Math.hypot(...a.map((v, c) => v - b[c])) : Infinity), alike = (a, b) => far(a, b) < 50;
  const crown = [0.08, 0.16].map((share) => colour(between(top, chin, -share))).filter(Boolean);
  const hair = crown.sort((a, b) => far(b, skin) - far(a, skin))[0] ?? null;
  const sum = (rgb) => rgb[0] + rgb[1] + rgb[2], isHair = (rgb) => alike(rgb, hair) || (!!rgb && !!hair && sum(rgb) < sum(hair)); // or darker: hair at the jaw is in the shade

  const sides = [[454, 234], [234, 454]].map(([here, there]) => {
    const beside = (down, out) => {
      const p = between(landmarks[here], landmarks[there], -out);
      return colour({ x: p.x + down * (chin.x - top.x), y: p.y + down * (chin.y - top.y) });
    };
    const spots = [0.35, 0.6];
    if (spots.some((down) => !beside(down, 0.12) || isHair(beside(down, 0.5)))) return null; // a wall of the hair's colour tells nothing
    return spots.every((down) => isHair(beside(down, 0.12)));
  });
  const known = sides.filter((side) => side !== null);
  const longHair = !hair ? null : alike(hair, skin) ? false : known.length ? known.includes(true) : null; // null: cannot tell
  return { skin, hair: alike(hair, skin) ? skin : hair, longHair }; // a bald head has "hair" of exactly the skin's colour
}

const EDGE = 0.35; // a blink lasts from when the eyes pass this on the way down until they pass it on the way up
const CLOSED = 0.5; // and only counts if they get this far, so that looking down or squinting is not one
const LONGEST_BLINK = 1; // seconds; longer is closed eyes, not a blink

// Counts blinks and times them. `blink` is 0 for open eyes and 1 for closed ones.
export class BlinkMeter {
  count = 0;
  last = null; // seconds
  total = 0;
  startedAt = null;
  peak = 0;
  tracked = 0; // seconds with a face in view
  shut = 0; // of those, with the eyes closed
  ends = []; // when each blink of the last minute ended, in tracked seconds
  step(t, blink) {
    const dt = t - this.t, before = this.blink;
    this.t = t;
    this.blink = blink;
    if (!(dt > 0 && dt < 0.5)) return (this.startedAt = null); // the face was away, so a blink in between cannot be timed
    this.tracked += dt;
    if (before >= CLOSED) this.shut += dt;
    // The moment the value passed the edge, worked out between the two pictures.
    const crossed = () => t - (dt * (blink - EDGE)) / (blink - before);
    if (before < EDGE && blink >= EDGE) {
      this.startedAt = crossed();
      this.peak = 0;
    }
    this.peak = Math.max(this.peak, blink);
    if (this.startedAt === null || blink >= EDGE) return;
    const lasted = crossed() - this.startedAt;
    this.startedAt = null;
    if (this.peak < CLOSED || lasted > LONGEST_BLINK) return;
    this.count++;
    this.last = lasted;
    this.total += lasted;
    this.ends.push(this.tracked);
  }
  get average() {
    return this.count ? this.total / this.count : null;
  }
  // Blinks in the last minute. In the first minute it is worked out from the time so far, once that is 10 seconds.
  get perMinute() {
    this.ends = this.ends.filter((end) => end > this.tracked - 60);
    return this.tracked < 10 ? null : (60 * this.ends.length) / Math.min(60, this.tracked);
  }
  get closedShare() {
    return this.tracked ? (100 * this.shut) / this.tracked : null;
  }
}
