// The face panel: a 3D face that copies the person's, and its numbers. It only reads the page's <video>, so the skeleton
// (app.js) does not know about it and works the same without it.

import { PoseLandmarker } from "@mediapipe/tasks-vision";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { makeHead } from "./face-head.js";
import { BlinkMeter, Neutral, faceNumbers, headAngles, headDirections, headMatrix, headPoints, lookingAt, photoColours, tongueReach } from "./face-metrics.js";
import { AVERAGE_FACE } from "./face-shape.js";
import { Smoother } from "./pose.js";

const video = document.getElementById("video");

// ---------- Panel ----------

const whole = (value) => `${Math.round(value) || 0}`; // `|| 0` avoids "-0"
const percent = (value) => `${whole(value)}%`;
const mm = (value) => `${whole(value)} mm`;
const signed = (value) => `${value >= 0.5 ? "+" : ""}${whole(value)} mm`;
const ms = (seconds) => `${whole(1000 * seconds)} ms`;
const way = (value, plus, minus, unit = "°") => {
  const size = Math.abs(Math.round(value));
  return `${size}${unit}${size ? ` ${value > 0 ? plus : minus}` : ""}`;
};
const sideways = (value) => way(value, "left", "right"), upDown = (value) => way(value, "up", "down");
const guess = (format) => (value) => (heading.guessed ? "~" : "") + format(value); // "~" is an estimate, as in the body table

const PAIRS = [
  ["Eye open", (s) => s.open, percent],
  ["Eyelid gap", (s) => s.opening, (value) => `${value.toFixed(1)} mm`],
  ["Eye sideways", (s) => s.sideways, sideways],
  ["Eye up, down", (s) => s.up, upDown],
  ["Eyebrow raised", (s) => s.brow, signed],
  ["Eyebrow lowered", (s) => s.browDown, percent],
  ["Squint", (s) => s.squint, percent],
  ["Smile", (s) => s.smile, percent],
  ["Mouth corner down", (s) => s.frown, percent],
  ["Corner to middle", (s) => s.cornerOut, mm],
];
const SINGLES = [
  ["Blinks", [
    ["Count", () => blinks.count, whole],
    ["Per minute", () => blinks.perMinute, whole],
    ["Last blink", () => blinks.last, ms],
    ["Average", () => blinks.average, ms],
    ["Eyes shut", () => blinks.closedShare, percent],
  ]],
  ["Head", [
    ["Turn", () => heading?.turn, guess(sideways)],
    ["Nod", () => heading?.nod, guess(upDown)],
    ["Tilt", () => heading?.tilt, guess(sideways)],
  ]],
  ["Gaze", [
    ["Looking", (n) => n?.gaze, lookingAt],
    ["Sideways", (n) => n?.gaze?.sideways, sideways],
    ["Up, down", (n) => n?.gaze?.up, upDown],
    ["Eye speed", (n) => n?.eyeSpeed, (value) => `${whole(value)}°/s`],
  ]],
  ["Jaw and nose", [
    ["Jaw open", (n) => n?.jaw.open, (value) => mm(Math.max(0, value))],
    ["Jaw sideways", (n) => n?.jaw.sideways, (value) => way(value, "left", "right", " mm")],
    ["Jaw forward", (n) => n?.jaw.forward, percent],
    ["Nose wrinkle", (n) => n?.nose, percent],
  ]],
  ["Lips and mouth", [
    ["Lip distance", (n) => n?.mouth.lips, mm],
    ["Mouth width", (n) => n?.mouth.width, mm],
    ["Mouth opening", (n) => n?.mouth.open, percent],
    ["Pucker", (n) => n?.mouth.pucker, percent],
    ["Lips pressed", (n) => n?.mouth.press, percent],
  ]],
];

const panel = document.createElement("aside");
panel.id = "face";
panel.setAttribute("aria-label", "Face");
panel.innerHTML = `
  <section id="face-scene" aria-label="3D face. Drag to turn it.">
    <p class="hint" id="face-hint">Loading the face model…</p>
  </section>
  <div id="face-numbers">
    <table><thead><tr><th scope="col">Face</th><th scope="col">Left</th><th scope="col">Right</th></tr></thead>
    <tbody>${PAIRS.map(([name]) => `<tr><th scope="row">${name}</th><td>--</td><td>--</td></tr>`).join("")}</tbody></table>
    <div id="face-groups">${SINGLES.map(([title, rows]) =>
      `<section><h2>${title}</h2><dl>${rows.map(([name]) => `<div><dt>${name}</dt><dd>--</dd></div>`).join("")}</dl></section>`).join("")}</div>
    <p>Left and right are your own. Eyebrows, eyes and jaw are measured from your relaxed face. mm are approximate. Not medical results.</p>
  </div>`;
document.body.append(panel);
const $ = (id) => document.getElementById(id);
const pairCells = [...panel.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")]);
const singleCells = [...panel.querySelectorAll("dd")], singles = SINGLES.flatMap(([, rows]) => rows);

function write(cell, value, format) {
  const text = value == null ? "--" : format(value);
  if (cell.textContent !== text) cell.textContent = text;
}

function showNumbers(n) {
  PAIRS.forEach(([, read, format], i) => ["left", "right"].forEach((side, s) => write(pairCells[i][s], n && read(n[side]), format)));
  singles.forEach(([, read, format], i) => write(singleCells[i], read(n), format));
}

function hint(text) {
  $("face-hint").textContent = text;
  $("face-hint").hidden = !text;
}

// ---------- 3D face ----------

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 10, 5000), head = makeHead();
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$("face-scene").prepend(renderer.domElement);
const lamp = new THREE.DirectionalLight(0xfff4e2, 2.4), rim = new THREE.DirectionalLight(0xbfd4ff, 1.5);
lamp.position.set(-250, 350, 600);
rim.position.set(400, 250, -500); // from behind, so the head stands out from the dark background
scene.add(new THREE.HemisphereLight(0xffffff, 0x5a4a42, 1.5), lamp, rim, head.group);
head.group.visible = false;

const controls = new OrbitControls(camera, renderer.domElement);
controls.enablePan = false;
controls.enableZoom = false; // the whole head always fits the panel; see fitHead
const draw = () => renderer.render(scene, camera); // only when something changed, to leave the graphics card to the skeleton
controls.addEventListener("change", draw);
// Puts the camera as far away as the whole head needs, with room around it, at any angle and any panel shape.
const HEAD = { middle: new THREE.Vector3(0, -27, -85), width: 330, height: 400 }; // mm; the head turns about this middle
controls.target.copy(HEAD.middle);
camera.position.copy(HEAD.middle).z += 1; // from the front
function fitHead() {
  const seen = Math.max(HEAD.height, HEAD.width / camera.aspect), far = seen / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.sub(controls.target).setLength(far).add(controls.target);
  controls.update();
  draw();
}
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = $("face-scene");
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fitHead();
}).observe($("face-scene"));
fitHead();

// ---------- Hair and tongue from the camera picture ----------

// Female or male face goes by the hair the camera sees.
let longHair = 0, hairAt = -Infinity; // above 0 when recent pictures showed long hair, below 0 for short, -3 to 3
head.setLook("male");
const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
// Reads the colour at a place in the picture, 0 to 1 each way. The smaller `size`, the larger the spot each colour is averaged over.
function colourReader(picture, size) {
  pen.canvas.width = pen.canvas.height = size;
  pen.drawImage(picture, 0, 0, size, size);
  const { data } = pen.getImageData(0, 0, size, size);
  return (x, y) => {
    if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return null;
    const i = 4 * (size * Math.floor(size * y) + Math.floor(size * x));
    return [data[i], data[i + 1], data[i + 2]];
  };
}
function forgetPerson() {
  hairAt = -Infinity;
  FACE.tongue = longHair = 0;
  head.setLook("male"); // or the next participant gets this one's face
}
function checkHair(picture, landmarks) {
  const seen = photoColours(colourReader(picture, 64), landmarks);
  hairAt = performance.now();
  if (seen.longHair === null) return;
  longHair = THREE.MathUtils.clamp(longHair + (seen.longHair ? 1 : -1), -3, 3);
  if (longHair) head.setLook(longHair > 0 ? "female" : "male");
}

// ---------- Head from the body model ----------

// The face model only knows faces that look roughly at the camera. Turned further, or from behind, the body model still knows
// where the ears and the nose are, so then the head follows those and keeps the relaxed face.
const FACE = { points: AVERAGE_FACE, calm: AVERAGE_FACE, turn: new THREE.Quaternion(), closed: { left: 0, right: 0 }, eyes: { sideways: 0, up: 0 }, tongue: 0, at: -Infinity };
const BODY = { turn: new THREE.Quaternion(), smoother: new Smoother(1, 1, Infinity), spot: null, at: -Infinity, left: false }; // `left`: nobody was in view for a moment
const OPEN = { left: 0, right: 0 }, AHEAD = { sideways: 0, up: 0 };
const LOST = 300; // ms; shorter gaps are only missed pictures
let heading = null; // the head angles on show
let share = 0, sharedAt = 0; // how much the head follows the body model: 0 to 1, over a quarter of a second

const turnOf = (matrix, into) => into.setFromRotationMatrix(new THREE.Matrix4().extractRotation(new THREE.Matrix4().fromArray(matrix)));

function poseHead() {
  const now = performance.now(), toBody = now - FACE.at > LOST;
  share = THREE.MathUtils.clamp(share + ((toBody ? 1 : -1) * (now - sharedAt)) / 250, 0, 1);
  sharedAt = now;
  const mix = (a, b) => a + share * (b - a);
  const points = share ? FACE.points.map((p, i) => i < 468 ? { x: mix(p.x, FACE.calm[i].x), y: mix(p.y, FACE.calm[i].y), z: mix(p.z, FACE.calm[i].z) } : p) : FACE.points;
  head.group.scale.x = video.srcObject ? -1 : 1; // the webcam is shown mirrored, so the face is too
  head.pose(points, new THREE.Matrix4().makeRotationFromQuaternion(FACE.turn.clone().slerp(BODY.turn, share)).elements,
    share > 0.5 ? OPEN : FACE.closed, share > 0.5 ? AHEAD : FACE.eyes, FACE.tongue * (1 - share));
  head.group.visible = true;
}

function followBody({ landmarks: [picture], worldLandmarks: [world] }) {
  const now = performance.now();
  if (picture) {
    const { videoWidth: w, videoHeight: h } = video, xs = picture.slice(0, 11).map((p) => p.x * w), ys = picture.slice(0, 11).map((p) => p.y * h);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const size = 3.2 * Math.hypot(right - left, bottom - top);
    BODY.spot = { size, x: (left + right - size) / 2, y: (top + bottom - size) / 2 };
    const inside = left < w && right > 0 && top < h && bottom > 0;
    if (inside) {
      if (now - BODY.at > LOST) BODY.smoother = new Smoother(1, 1, Infinity);
      BODY.matrix = headMatrix(BODY.smoother.step(headDirections(world), now / 1000));
      turnOf(BODY.matrix, BODY.turn);
      BODY.at = now;
    }
  }
  if (!ready || now - FACE.at <= LOST) return; // the face model is better while it sees the face
  if (now - BODY.at > LOST) {
    BODY.left = true;
    if (!heading) return;
    heading = null;
    head.group.visible = false;
    showNumbers(null);
    hint("No face found. Stand in good light with your head in view.");
    return draw();
  }
  heading = { ...headAngles(BODY.matrix), guessed: true };
  poseHead();
  hint("");
  draw();
  if (now - writtenAt < 100) return;
  writtenAt = now;
  showNumbers(null);
}

// The skeleton already runs the body model on every picture. Its answers are read here as they pass, which costs nothing
// and leaves app.js as it is.
const detect = PoseLandmarker.prototype.detectForVideo;
PoseLandmarker.prototype.detectForVideo = function (...picture) {
  const result = detect.apply(this, picture);
  try {
    followBody(result);
  } catch (error) {
    console.error(error); // a fault in the face panel must not stop the skeleton
  }
  return result;
};

// ---------- Tracking ----------

let neutral = new Neutral(), blinks = new BlinkMeter(), look = new Smoother(1.5, 0.05);
let source = 0; // counts up with every start and stop, so that an answer about an older picture is dropped
let ready = false, area = null, tries = 0, seenAt = null, shownAt = null, writtenAt = 0;

// The square of the picture that the model gets. From 2 to 3 metres away a face is too small for it, so a face that was found
// gets a close-up. The close-up only moves when the face nears its edge, because the model follows the face from picture to picture.
function nextArea(w, h) {
  if (area) return area;
  if (tries % 2 && performance.now() - BODY.at < LOST) return tries++, BODY.spot; // where the body model has the head
  const all = { size: Math.max(w, h), x: (w - Math.max(w, h)) / 2, y: (h - Math.max(w, h)) / 2 };
  const half = Math.min(w, h) / 2;
  const parts = [0.5, 0.35, 0.65, 0.2, 0.8].flatMap((x) => [0, 0.5].map((y) => ({ size: half, x: x * w - half / 2, y: y * half })));
  return [all, ...parts][(tries++ >> 1) % (parts.length + 1)];
}

function follow(landmarks, { x, y, size }) {
  const xs = landmarks.map((p) => p.x), ys = landmarks.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(right - left, bottom - top), cx = (left + right) / 2, cy = (top + bottom) / 2;
  if (area && span > 0.3 && span < 0.6 && Math.hypot(cx - 0.5, cy - 0.5) < 0.15) return;
  const next = (span * size) / 0.45;
  area = { size: next, x: x + cx * size - next / 2, y: y + cy * size - next / 2 };
}

const failed = (why) => {
  console.error(why);
  helpers.forEach((helper) => (helper.busy = true)); // no more pictures
  hint("The face model did not load. The skeleton still works. Check that models/face_landmarker.task is there.");
};
// Two copies of the model take turns, because one needs 50 to 80 ms per picture, which is too slow to catch every blink.
const helpers = [0, 1].map(() => {
  const worker = new Worker(new URL("./face-worker.js", import.meta.url), { type: "module" });
  const helper = { worker, busy: true, area: null };
  worker.onerror = (event) => failed(event.message);
  worker.onmessage = ({ data }) => {
    if (data.problem) return failed(data.problem);
    helper.busy = false;
    if (data.ready) {
      if (!ready) hint("Your 3D face appears here as soon as the camera sees it.");
      ready = true;
    } else if (data.source === source && !(data.t <= shownAt && shownAt - data.t < 0.5)) { // drops one that was overtaken, not a video wound back
      shownAt = data.t;
      showFace(data, helper.area);
    }
    data.picture?.close();
  };
  return helper;
});

function send(now, frame) {
  video.requestVideoFrameCallback(send);
  const helper = helpers.find(({ busy }) => !busy);
  if (!helper || !video.videoWidth) return; // pictures that arrive while both are busy are skipped
  helper.busy = true;
  const used = nextArea(video.videoWidth, video.videoHeight), from = source;
  const t = video.srcObject ? (frame.captureTime ?? now) / 1000 : frame.mediaTime;
  const moved = used !== helper.area;
  helper.area = used;
  const small = Math.min(512, Math.round(used.size));
  createImageBitmap(video, Math.round(used.x), Math.round(used.y), Math.round(used.size), Math.round(used.size), { resizeWidth: small, resizeHeight: small })
    .then((picture) => helper.worker.postMessage({ picture, moved, t, source: from }, [picture]), () => (helper.busy = false)); // stopped meanwhile
}
video.requestVideoFrameCallback(send);

function showFace({ face, t, picture }, used) {
  if (!face) {
    if (used === area) area = null; // otherwise the close-up has moved since
    return; // followBody takes over
  }
  if (BODY.left && seenAt !== null && Math.abs(t - seenAt) > 2) { // maybe someone else, and not only a turned back
    neutral = new Neutral();
    FACE.calm = AVERAGE_FACE;
    forgetPerson();
  }
  BODY.left = false;
  seenAt = t;
  if (!area || used === area) follow(face.landmarks, used);

  const { scores, matrix } = face, angles = headAngles(matrix), points = headPoints(face.landmarks, matrix, 1, 1);
  neutral.step(points, scores, angles);
  const n = faceNumbers(points, scores, angles, neutral.rest);
  blinks.step(t, n.blink);
  if (n.eyes) {
    const [x, y] = look.step([n.eyes.sideways, n.eyes.up], t);
    n.eyes = { sideways: x, up: y };
    n.eyeSpeed = Math.hypot(...look.speed);
  }

  const shut = ({ open }) => THREE.MathUtils.clamp((75 - open) / 45, 0, 1);
  Object.assign(FACE, { points, closed: { left: shut(n.left), right: shut(n.right) }, eyes: n.eyes ?? AHEAD, at: performance.now() });
  turnOf(matrix, FACE.turn);
  const relaxed = Math.abs(angles.turn) < 20 && Math.abs(angles.nod) < 20 && n.blink < 0.3 && n.mouth.lips < 8;
  if (relaxed) FACE.calm = points;
  if (relaxed && performance.now() - hairAt > 1000) checkHair(picture, face.landmarks);
  FACE.tongue += 0.5 * (tongueReach(colourReader(picture, 160), face.landmarks) - FACE.tongue); // half way each time, so it does not flicker
  heading = angles;
  poseHead();
  hint("");
  draw();
  if (performance.now() - writtenAt < 100) return; // faster than this nobody can read
  writtenAt = performance.now();
  showNumbers(n);
}

// A stop keeps the blink results on screen, so they can be read at the laptop. A new start clears them.
video.addEventListener("emptied", () => {
  source++;
  area = seenAt = shownAt = heading = null;
  Object.assign(FACE, { points: AVERAGE_FACE, calm: AVERAGE_FACE, at: -Infinity });
  BODY.at = -Infinity;
  forgetPerson();
  head.group.visible = false;
  showNumbers(null);
  if (ready) hint("Your 3D face appears here as soon as the camera sees it.");
  draw();
});
video.addEventListener("loadedmetadata", () => {
  neutral = new Neutral();
  blinks = new BlinkMeter();
  look = new Smoother(1.5, 0.05);
  showNumbers(null);
});
