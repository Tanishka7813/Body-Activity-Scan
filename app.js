import { FilesetResolver, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FixedBones, Smoother, handSquare, jointAngles, placeInRoom, withCentres } from "./pose.js";
import { loadSkeleton } from "./skeleton.js";

const $ = (id) => document.getElementById(id);
const video = $("video");
const JOINTS = { shoulder: 11, elbow: 13, hip: 23, knee: 25, ankle: 27 }; // left side; the right is one more

let tracker, handTrackers, skeleton, webcam = null, fileUrl = null, body = newBody();
const frameTimes = [];
const START_HINT = $("hint").textContent;
let pace = null; // how fast the webcam really sends pictures; see watchPace

function newBody() {
  return {
    seen: null, // which of the 33 points are visible
    // Depth is the noisiest direction, so it is smoothed on its own and never moved on.
    points: new Smoother(1, 5),
    pointDepths: new Smoother(1, 5, Infinity),
    hips: new Smoother(1, 3),
    hipDepth: new Smoother(0.4, 0.5, Infinity),
    bones: new FixedBones(),
    hands: [0, 1].map(() => ({ smoother: new Smoother(1, 5, 0.3), seenAt: null })),
    lastHand: 1,
    start: { n: 0, x: 0, y: 0, z: 0, foot: 0 },
    seenAt: null,
  };
}

function say(text, problem = false) {
  if ($("status").textContent !== text) $("status").textContent = text;
  $("status").classList.toggle("problem", problem);
  if (problem) $("hint").textContent = text; // also where people are looking
}

function showSkeleton(visible) {
  skeleton.group.visible = visible;
  $("waiting").hidden = visible;
}

// ---------- 3D scene ----------

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$("scene").prepend(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x4a4038, 1.3));
const lamp = new THREE.DirectionalLight(0xfff4e2, 2.6), rim = new THREE.DirectionalLight(0xbfd4ff, 1.4);
lamp.position.set(1.8, 3.6, 3);
rim.position.set(-2, 2.5, -3); // from behind, so the bones stand out from the dark background
scene.add(lamp, rim, new THREE.GridHelper(6, 12, 0x66717b, 0x39424a));
renderer.shadowMap.enabled = true;
lamp.castShadow = true;
lamp.shadow.mapSize.set(2048, 2048);
Object.assign(lamp.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 10 });
lamp.shadow.normalBias = 0.01;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.45 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const controls = new OrbitControls(camera, renderer.domElement);
controls.maxPolarAngle = Math.PI / 2; // stay above the floor
controls.minDistance = 1;
controls.maxDistance = 9;
function frontView() {
  camera.position.set(0, 1.1, 3.4);
  controls.target.set(0, 0.95, 0);
}
frontView();
$("front").onclick = frontView;

const tags = Object.entries(JOINTS).flatMap(([name, i]) =>
  ["left", "right"].map((side, s) => {
    const el = document.createElement("span");
    el.className = `tag ${side}`;
    el.hidden = true;
    $("scene").append(el);
    return { el, side, name, i: i + s, at: new THREE.Vector3() };
  }),
);

function poseSkeleton(fixed, points, hands, hips) {
  const flip = webcam ? -1 : 1; // the webcam is shown mirrored, so the skeleton is too
  skeleton.pose(fixed, points, hands);
  skeleton.group.scale.x = flip;
  skeleton.group.position.set(flip * hips.x, hips.y, hips.z);
  // MediaPipe has y down and z away; the scene has y up and z towards the viewer.
  for (const { at, i } of tags) at.set(flip * fixed[i].x, -fixed[i].y, -fixed[i].z).add(skeleton.group.position);
}

function sizeScene() {
  const { clientWidth: w, clientHeight: h } = $("scene");
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(sizeScene).observe($("scene"));

const spot = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  controls.update();
  if (skeleton?.group.visible) drawBody();
  renderer.render(scene, camera);
  const { clientWidth: w, clientHeight: h } = $("scene");
  for (const { el, side, at } of tags) {
    if (el.hidden) continue;
    spot.copy(at).project(camera);
    // Put the number on the outer side of the joint so it does not cover the bone.
    const outward = (side === "left") === Boolean(webcam) ? "calc(-100% - 14px)" : "14px";
    el.style.transform = `translate(${((spot.x + 1) / 2) * w}px, ${((1 - spot.y) / 2) * h}px) translate(${outward}, -50%)`;
  }
});

// ---------- Numbers ----------

const cells = [...document.querySelectorAll("[data-angle]")];
function showAngles(angles) {
  const text = (value) => (value == null ? "--" : `${Math.round(value) || 0}°`); // `|| 0` avoids "-0"
  for (const cell of cells) {
    cell.textContent = text(cell.dataset.angle.split(".").reduce((value, key) => value?.[key], angles));
  }
  for (const tag of tags) {
    const value = angles?.[tag.side][tag.name];
    tag.el.hidden = value == null;
    tag.el.textContent = text(value);
  }
}

// ---------- Tracking ----------

// The browser calls this with the newest frame only, so frames that arrive while the model is busy are skipped.
function track(now, frame) {
  video.requestVideoFrameCallback(track);
  if (!webcam && !fileUrl) return;
  const { landmarks: [picture], worldLandmarks: [world] } = tracker.detectForVideo(video, performance.now());
  const t = webcam ? (frame.captureTime ?? now) / 1000 : frame.mediaTime;
  if (webcam) watchPace(t, frame.presentedFrames);

  if (!picture) {
    showAngles(null);
    showSkeleton(false);
    if (pace?.short && !pace.works && t - pace.short > 3) setExposure(null); // too dark to see anyone
    if (body.seenAt !== null && Math.abs(t - body.seenAt) > 2) body = newBody(); // maybe someone else next
    say("No person found. Stand 2 to 3 metres back, in good light.");
    return;
  }
  body.seenAt = t;
  if (pace?.short && t - pace.short > 1) pace.works = true;

  const seen = picture.map((p) => p.visibility >= 0.5 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
  const model = world.map((p, i) => ({ ...p, seen: seen[i] }));
  const placed = placeInRoom(model, picture, video.videoWidth, video.videoHeight), found = placed?.points ?? model;
  body.seen = seen;
  body.points.step(found.flatMap((p) => [p.x, p.y]), t);
  body.pointDepths.step(found.map((p) => p.z), t);
  const fixed = body.bones.apply(pointsAt(t));
  if (placed) trackHips(placed.hips, fixed, t);
  trackHands(picture, seen, placed, t);
  showAngles(jointAngles(pointsAt(clock())));
  showSkeleton(true);

  frameTimes.push(performance.now());
  while (frameTimes[0] < performance.now() - 1000) frameTimes.shift();
  const slow = pace?.rate < 20 ? ` Slow camera (${Math.round(pace.rate)} pictures a second): add more light.` : "";
  say((seen[27] || seen[28] ? `Tracking at ${frameTimes.length} frames per second.` : "Step back until your feet are in view.") + slow);
}

// In a dim room a webcam holds each picture open longer to gather light. The pictures then come late, smeared and few:
// 12 a second instead of 30 in the first real test. So a slow camera is asked, once, for a shorter exposure.
function watchPace(t, count) {
  pace ??= { t, count, rate: Infinity, asked: false, short: null, works: false };
  if (t - pace.t < 2) return;
  pace.rate = (count - pace.count) / (t - pace.t);
  [pace.t, pace.count] = [t, count];
  if (pace.rate >= 20 || pace.asked) return;
  pace.asked = true;
  pace.rate = Infinity; // judge it again after this
  setExposure(312); // 1/32 second, in the browser's units of 0.1 milliseconds
}

// Null gives the exposure back to the camera. Not every camera lets the browser set it.
async function setExposure(longest) {
  const [camera] = webcam.getVideoTracks(), { exposureMode, exposureTime } = camera.getCapabilities?.() ?? {};
  if (!exposureMode?.includes("manual") || !exposureTime) return;
  if (pace) pace.short = longest && pace.t;
  const wanted = longest
    ? { exposureMode: "manual", exposureTime: Math.min(exposureTime.max, Math.max(exposureTime.min, longest)) }
    : { exposureMode: "continuous" };
  await camera.applyConstraints({ advanced: [wanted] }).catch((error) => console.warn("The camera kept its own exposure.", error));
}

// The time that `track` stamps on pictures, as it is now.
const clock = () => (webcam ? performance.now() / 1000 : video.currentTime);

// Places the skeleton where the body is by now. The screen calls this more often than the camera sends pictures.
function drawBody() {
  const now = clock(), points = pointsAt(now);
  poseSkeleton(body.bones.apply(points, false), points, handsAt(now), hipsAt(now));
}

function pointsAt(t) {
  const flat = body.points.at(t), depths = body.pointDepths.at(t);
  return withCentres(body.seen.map((seen, i) => ({ x: flat[2 * i], y: flat[2 * i + 1], z: depths[i], seen })));
}

// Looks for the hands. From 2 to 3 metres away a hand is too small for the hand model, so it gets a close-up of one hand at a time.
// Two visible hands take turns, because looking at both in every frame would slow the whole skeleton down.
const CLOSE_UP = 256; // pixels, about what the hand model works with
const closeUp = new OffscreenCanvas(CLOSE_UP, CLOSE_UP), pen = closeUp.getContext("2d");
function trackHands(picture, seen, placed, t) {
  const { hands } = body, inView = [0, 1].filter((s) => placed && seen[15 + s]);
  const s = inView.length === 2 ? 1 - body.lastHand : inView[0];
  if (s !== undefined) {
    body.lastHand = s;
    const { videoWidth: w, videoHeight: h } = video, wrist = picture[15 + s];
    const { x, y, size } = handSquare(picture, placed, s, w, h);
    pen.fillRect(0, 0, CLOSE_UP, CLOSE_UP);
    pen.drawImage(video, x, y, size, size, 0, 0, CLOSE_UP, CLOSE_UP);
    const { landmarks: [found], worldLandmarks: [world] } = handTrackers[s].detectForVideo(closeUp, performance.now());
    // The other hand can be in the close-up too, so the wrist must be where the body model has it.
    if (found && Math.hypot(found[0].x - (wrist.x * w - x) / size, found[0].y - (wrist.y * h - y) / size) < 0.3) {
      hands[s].smoother.step(world.flatMap((p) => [p.x, p.y, p.z]), t);
      hands[s].seenAt = t;
    }
  }
}

// The left and right hand's 21 points and whether the hand is still found, or null for a hand not seen yet.
function handsAt(t) {
  return body.hands.map(({ smoother, seenAt }) => {
    if (seenAt === null) return null;
    const found = Math.abs(body.seenAt - seenAt) < 0.3; // bridges a few missed frames
    const flat = smoother.at(found ? t : seenAt);
    return { found, points: Array.from({ length: 21 }, (_, i) => ({ x: flat[3 * i], y: flat[3 * i + 1], z: flat[3 * i + 2] })) };
  });
}

// The first 15 frames set the starting spot and the height of the floor.
function trackHips(found, fixed, t) {
  const { start } = body, [x, y] = body.hips.step([found.x, found.y], t), [z] = body.hipDepth.step([found.z], t);
  if (start.n >= 15) return;
  start.n += 1;
  const foot = Math.max(...fixed.slice(29, 33).map((p) => p.y));
  for (const [key, value] of Object.entries({ x, y, z, foot })) start[key] += (value - start[key]) / start.n;
}

// Hip position in the scene.
function hipsAt(t) {
  const { start } = body;
  if (!start.n) return { x: 0, y: 0.9, z: 0 };
  const [x, y] = body.hips.at(t), [z] = body.hipDepth.at(t);
  return { x: x - start.x, y: start.foot - (y - start.y), z: start.z - z };
}

// ---------- Webcam and video file ----------

function closeSource() {
  const tracks = webcam?.getTracks() ?? [], stop = () => tracks.forEach((track) => track.stop());
  if (pace?.short) setExposure(null).finally(stop); // other apps should find the camera as it was
  else stop();
  pace = null;
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  webcam = fileUrl = null;
  video.pause();
  video.srcObject = null;
  video.removeAttribute("src");
  video.load();
  body = newBody();
  frameTimes.length = 0;
  showSkeleton(false);
  showAngles(null);
  $("webcam").textContent = "Start webcam";
  $("hint").textContent = START_HINT;
  $("hint").hidden = false;
}

const CAMERA_PROBLEMS = {
  NotAllowedError: `This browser is blocking the camera. Open ${location.origin} in Chrome or Edge, press Start webcam and choose Allow.`,
  NotFoundError: "No camera was found. Connect one and try again.",
  NotReadableError: "The camera is in use by another app. Close that app and try again.",
};

$("webcam").onclick = async () => {
  const stopping = Boolean(webcam);
  closeSource();
  if (stopping) return say("Webcam stopped.");
  $("webcam").disabled = $("open").disabled = true;
  say("Starting the webcam…");
  try {
    webcam = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    webcam.getVideoTracks()[0].onended = () => {
      closeSource();
      say("The camera was disconnected. Connect it and start again.", true);
    };
    $("picture").classList.add("mirrored");
    video.controls = false;
    video.srcObject = webcam;
    $("webcam").textContent = "Stop webcam";
    $("hint").hidden = true;
    await video.play();
  } catch (error) {
    closeSource();
    say(CAMERA_PROBLEMS[error.name] ?? `The webcam did not start: ${error.message}`, true);
  } finally {
    $("webcam").disabled = $("open").disabled = false;
  }
};

addEventListener("pagehide", () => pace?.short && setExposure(null));

$("open").onclick = () => $("file").click();
$("file").onchange = () => {
  const [file] = $("file").files;
  $("file").value = ""; // so the same file can be opened again
  if (!file) return;
  closeSource();
  $("picture").classList.remove("mirrored");
  $("hint").hidden = true;
  video.controls = true;
  video.src = fileUrl = URL.createObjectURL(file);
  say("Opening the video…");
  video.play().catch(() => {}); // a file that cannot play is reported by onerror
};
video.onerror = () => {
  if (!fileUrl) return;
  closeSource();
  say("This video cannot be played. Try an MP4 file.", true);
};

// ---------- Start ----------

async function loadTracker(Task, model, limit) {
  const files = await FilesetResolver.forVisionTasks("./node_modules/@mediapipe/tasks-vision/wasm");
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: `./models/${model}.task`, delegate },
    runningMode: "VIDEO",
    ...limit,
  });
  return Task.createFromOptions(files, options("GPU")).catch((error) => {
    console.warn("The graphics card could not run the model, using the processor instead.", error);
    return Task.createFromOptions(files, options("CPU"));
  });
}

try {
  const loadHand = () => loadTracker(HandLandmarker, "hand_landmarker", {
    numHands: 1,
    // Below the usual 0.5, because a fist looks less like a hand. trackHands checks that the wrist fits.
    minHandDetectionConfidence: 0.3,
    minHandPresenceConfidence: 0.3,
  });
  [tracker, handTrackers, skeleton] = await Promise.all([
    loadTracker(PoseLandmarker, "pose_landmarker_full", { numPoses: 1 }),
    Promise.all([loadHand(), loadHand()]), // one each, because the model follows a hand from frame to frame
    loadSkeleton("./models/skeleton.glb"),
  ]);
  skeleton.group.visible = false;
  scene.add(skeleton.group);
  video.requestVideoFrameCallback(track);
  $("webcam").disabled = $("open").disabled = false;
  say("Ready.");
} catch (error) {
  console.error(error);
  say("The body model or the skeleton did not load. See “Set up again” in README.md.", true);
}
