// Hangs the anatomical skeleton (models/skeleton.glb) on the tracked joints.
// Every bone runs exactly from one tracked joint to the next, so the skeleton bends by the same angles the app shows.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HEAD, HIPS, NECK } from "./pose.js";

const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const X = vec(1, 0, 0), Y = vec(0, 1, 0);
const between = (a, b) => b.clone().sub(a);

// Joint centres in the model file, measured from its bones (hip and shoulder by fitting a sphere to the ball).
// Model axes: x to the body's left, y up, z forward; 2.5 units are one metre. These are the left side's.
export const JOINTS = {
  shoulder: vec(0.411, 1.27, -0.094), elbow: vec(0.525, 0.59, -0.115), wrist: vec(0.632, 0, 0.008),
  index: vec(0.715, -0.205, 0.055), little: vec(0.576, -0.175, 0.063),
  hip: vec(0.202, 0.007, -0.042), knee: vec(0.202, -0.975, -0.105), ankle: vec(0.197, -1.9, -0.13),
  heel: vec(0.2, -2.045, -0.25), toe: vec(0.225, -2.045, 0.285),
  radiusTop: vec(0.577, 0.555, -0.105), radiusLow: vec(0.658, 0.014, 0.004), ulnaLow: vec(0.597, 0.013, 0.001),
  collarInner: vec(0.044, 1.318, 0.057), collarOuter: vec(0.36, 1.356, -0.117),
};
export const CENTRE = {
  hips: vec(0, 0.007, -0.042), neck: vec(0, 1.27, -0.094), ears: vec(0, 1.752, -0.057), nose: vec(0, 1.7, 0.25),
};
// Finger joints, from the knuckle (the thumb from its base) to the tip, measured from the ends of the bones.
export const FINGERS = {
  thumb: [vec(0.694, -0.036, 0.04), vec(0.759, -0.102, 0.084), vec(0.787, -0.167, 0.116), vec(0.806, -0.216, 0.144)],
  index: [vec(0.713, -0.205, 0.059), vec(0.745, -0.293, 0.102), vec(0.763, -0.333, 0.142), vec(0.771, -0.359, 0.182)],
  middle: [vec(0.665, -0.201, 0.058), vec(0.681, -0.297, 0.119), vec(0.688, -0.354, 0.164), vec(0.695, -0.38, 0.203)],
  ring: [vec(0.618, -0.192, 0.057), vec(0.622, -0.284, 0.114), vec(0.626, -0.337, 0.163), vec(0.625, -0.352, 0.201)],
  little: [vec(0.577, -0.175, 0.064), vec(0.566, -0.252, 0.109), vec(0.556, -0.294, 0.142), vec(0.554, -0.323, 0.169)],
};
const ELBOW_AXIS = vec(0.158, 0.014, -0.018); // from the inner to the outer bump of the left elbow
const mirrored = (v) => vec(-v.x, v.y, v.z);

// Turns model axes so that y runs along `up` and x as near to `side` as possible.
function axes(up, side) {
  const y = up.clone().normalize();
  const x = side.clone().addScaledVector(y, -side.dot(y));
  if (x.lengthSq() < 1e-8) x.copy(Math.abs(y.x) < 0.9 ? X : Y).addScaledVector(y, -(Math.abs(y.x) < 0.9 ? y.x : y.y));
  x.normalize();
  return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y));
}

// The move that takes a bone from the model's pose { at, axes } to the tracked one.
function move(from, at, turn, size) {
  const scale = typeof size === "number" ? vec(size, size, size) : size;
  return turn.clone().setPosition(at).scale(scale)
    .multiply(from.axes.clone().transpose())
    .multiply(new THREE.Matrix4().makeTranslation(-from.at.x, -from.at.y, -from.at.z));
}

const REST = (() => {
  const trunkUp = between(CENTRE.hips, CENTRE.neck);
  const rest = {
    trunkLength: trunkUp.length(),
    hipWidth: 2 * JOINTS.hip.x,
    pelvis: { at: CENTRE.hips, axes: axes(trunkUp, X) },
    thorax: { at: CENTRE.neck, axes: axes(trunkUp, X) },
    head: { at: CENTRE.ears, axes: headAxes(X, between(CENTRE.ears, CENTRE.nose)) },
  };
  for (const side of ["left", "right"]) {
    const j = Object.fromEntries(Object.entries(JOINTS).map(([k, v]) => [k, side === "left" ? v : mirrored(v)]));
    const elbowAxis = side === "left" ? ELBOW_AXIS : vec(ELBOW_AXIS.x, -ELBOW_AXIS.y, -ELBOW_AXIS.z);
    const knuckles = side === "left" ? between(j.little, j.index) : between(j.index, j.little); // points to the body's left
    rest[side] = {
      j,
      fingers: Object.entries(FINGERS).map(([name, joints]) => [name, side === "left" ? joints : joints.map(mirrored)]),
      upperArm: { at: j.shoulder, axes: axes(between(j.elbow, j.shoulder), elbowAxis), length: j.shoulder.distanceTo(j.elbow) },
      forearm: { at: j.elbow, axes: axes(between(j.wrist, j.elbow), elbowAxis), length: j.elbow.distanceTo(j.wrist) },
      ulna: { at: j.elbow, axes: axes(between(j.ulnaLow, j.elbow), elbowAxis), length: j.elbow.distanceTo(j.ulnaLow) },
      radius: { at: j.radiusTop, axes: axes(between(j.radiusLow, j.radiusTop), knuckles), length: j.radiusTop.distanceTo(j.radiusLow) },
      wrist: { at: j.wrist, axes: axes(between(j.wrist, j.elbow), knuckles) },
      hand: { at: j.wrist, axes: axes(between(j.index.clone().lerp(j.little, 0.5), j.wrist), knuckles), length: j.wrist.distanceTo(j.index) },
      collar: { at: j.collarInner, axes: axes(between(j.collarOuter, j.collarInner), Y), length: j.collarInner.distanceTo(j.collarOuter) },
      thigh: { at: j.hip, axes: axes(between(j.knee, j.hip), X), length: j.hip.distanceTo(j.knee) },
      shin: { at: j.knee, axes: axes(between(j.ankle, j.knee), X), length: j.knee.distanceTo(j.ankle) },
      foot: { at: j.ankle, axes: footAxes(Y, between(j.heel, j.toe)), length: j.heel.distanceTo(j.toe), height: j.ankle.y - j.heel.y },
    };
  }
  return rest;
})();

function headAxes(left, forward) {
  const x = left.clone().normalize();
  return axes(forward.clone().cross(x), x);
}
function footAxes(shinUp, forward) {
  return axes(forward.clone().cross(shinUp).cross(forward), shinUp.clone().cross(forward));
}

// The sideways axis of a knee or elbow. A bent joint shows it; a straight one does not, so `resting` takes over smoothly.
function hinge(bend, along, resting) {
  return bend.addScaledVector(resting.clone().addScaledVector(along, -resting.dot(along)).normalize(), 0.35);
}

// Where every part goes. `fixed` are the drawn points and `points` the smoothed ones, both as pose.js gives them.
// `hands` are the left and right hand: { points, found }, with the 21 points of MediaPipe's hand model, or nothing for a
// hand it never found. A hand that is not `found` any more keeps its last shape and turns with the arm.
// Returns { matrix, seen } by part name, in metres from the hips with x right, y up and z towards the viewer.
export function placeParts(fixed, points, hands = []) {
  const p = fixed.map((q) => vec(q.x, -q.y, -q.z)), raw = points.map((q) => vec(q.x, -q.y, -q.z));
  const seen = (...ids) => ids.every((i) => fixed[i].seen);
  const parts = {};
  const put = (name, matrix, visible) => (parts[name] = { matrix, seen: visible });

  const up = between(p[HIPS], p[NECK]).normalize();
  const size = p[HIPS].distanceTo(p[NECK]) / REST.trunkLength;
  const pelvis = axes(up, between(p[24], p[23])), thorax = axes(up, between(p[12], p[11]));
  const head = headAxes(between(raw[8], raw[7]), between(p[HEAD], p[0]));
  const hipSize = THREE.MathUtils.clamp(p[24].distanceTo(p[23]) / REST.hipWidth, 0.6 * size, 1.6 * size);
  put("pelvis", move(REST.pelvis, p[HIPS], pelvis, vec(hipSize, size, size)), seen(23) || seen(24));
  put("thorax", move(REST.thorax, p[NECK], thorax, size), seen(11) || seen(12));
  put("head", move(REST.head, p[HEAD], head, size), seen(0) || seen(HEAD));

  // Where a trunk's sideways axis points once a limb has swung to `along` by the shortest way.
  const swung = (trunk, along) => {
    const down = Y.clone().negate().transformDirection(trunk), left = X.clone().transformDirection(trunk);
    return left.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(down, along));
  };

  ["left", "right"].forEach((side, s) => {
    const rest = REST[side];
    const [shoulder, elbow, wrist, hip, knee, ankle, heel, toe] = [11, 13, 15, 23, 25, 27, 29, 31].map((i) => p[i + s]);

    // ---- Arm ----
    const upper = between(shoulder, elbow).normalize(), lower = between(elbow, wrist).normalize();
    const elbowAxis = hinge(lower.clone().cross(upper), upper, swung(thorax, upper));
    const hand = hands[s]?.points.map((q) => vec(q.x, -q.y, -q.z)), found = Boolean(hands[s]?.found);
    const palmOf = ([wrist, little, index]) => ({
      knuckles: side === "left" ? between(little, index) : between(index, little),
      wristUp: between(index.clone().lerp(little, 0.5), wrist),
    });
    const handPalm = hand && palmOf([hand[0], hand[17], hand[5]]); // better than the body model's palm
    const { knuckles, wristUp } = found ? handPalm : palmOf([15, 17, 19].map((i) => raw[i + s]));

    put(`${side}-humerus`, move(rest.upperArm, shoulder, axes(upper.clone().negate(), elbowAxis), shoulder.distanceTo(elbow) / rest.upperArm.length), seen(11 + s, 13 + s));

    const armSize = elbow.distanceTo(wrist) / rest.forearm.length, armUp = lower.clone().negate();
    const atElbow = move(rest.forearm, elbow, axes(armUp, elbowAxis), armSize);
    const atWrist = move(rest.wrist, wrist, axes(armUp, knuckles), armSize); // turns with the palm
    const ulnaLow = rest.j.ulnaLow.clone().applyMatrix4(atWrist);
    const radiusTop = rest.j.radiusTop.clone().applyMatrix4(atElbow), radiusLow = rest.j.radiusLow.clone().applyMatrix4(atWrist);
    put(`${side}-ulna`, move(rest.ulna, elbow, axes(between(ulnaLow, elbow), elbowAxis), elbow.distanceTo(ulnaLow) / rest.ulna.length), seen(13 + s, 15 + s));
    put(`${side}-radius`, move(rest.radius, radiusTop, axes(between(radiusLow, radiusTop), knuckles), radiusTop.distanceTo(radiusLow) / rest.radius.length), seen(13 + s, 15 + s));
    const handSize = THREE.MathUtils.clamp(wrist.distanceTo(p[19 + s]) / rest.hand.length, 0.8 * size, 1.25 * size);
    put(`${side}-hand`, move(rest.hand, wrist, axes(wristUp, knuckles), handSize), found || seen(15 + s, 19 + s));

    // Each finger bone starts in line with the one before it and swings the shortest way to the tracked direction.
    const palm = parts[`${side}-hand`].matrix;
    const sinceLost = hand && !found && axes(wristUp, knuckles).multiply(axes(handPalm.wristUp, handPalm.knuckles).transpose());
    rest.fingers.forEach(([finger, joints], f) => {
      const at = joints[0].clone().applyMatrix4(palm), turn = new THREE.Quaternion(), palmSize = new THREE.Vector3();
      palm.decompose(vec(0, 0, 0), turn, palmSize);
      const tracked = hand && [1, 2, 3].map((n) => between(hand[4 * f + n], hand[4 * f + n + 1]).normalize());
      if (hand && finger !== "thumb") closeKnuckle(between(hand[0], hand[1 + 4 * f]), tracked);
      if (sinceLost) tracked.forEach((direction) => direction.transformDirection(sinceLost));
      for (let n = 0; n < 3; n++) {
        const bone = between(joints[n], joints[n + 1]).multiply(palmSize).applyQuaternion(turn);
        if (hand) {
          const swing = new THREE.Quaternion().setFromUnitVectors(bone.clone().normalize(), tracked[n]);
          turn.premultiply(swing);
          bone.applyQuaternion(swing);
        }
        const from = new THREE.Matrix4().makeTranslation(-joints[n].x, -joints[n].y, -joints[n].z);
        put(`${side}-${finger}-${n + 1}`, new THREE.Matrix4().compose(at, turn, palmSize).multiply(from), found);
        at.add(bone);
      }
    });

    // The shoulder blade turns about a third as far as the arm; the collarbone links it to the breastbone.
    const restArm = between(rest.j.shoulder, rest.j.elbow).normalize().transformDirection(parts.thorax.matrix);
    const follow = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(restArm, upper), 1 / 3);
    const blade = new THREE.Matrix4().makeRotationFromQuaternion(follow).multiply(thorax);
    put(`${side}-scapula`, move({ at: rest.j.shoulder, axes: REST.thorax.axes }, shoulder, blade, size), seen(11 + s));
    const inner = rest.j.collarInner.clone().applyMatrix4(parts.thorax.matrix);
    const outer = rest.j.collarOuter.clone().applyMatrix4(parts[`${side}-scapula`].matrix);
    put(`${side}-clavicle`, move(rest.collar, inner, axes(between(outer, inner), Y.clone().transformDirection(thorax)), inner.distanceTo(outer) / rest.collar.length), seen(11 + s));

    // ---- Leg ----
    const thigh = between(hip, knee).normalize(), shin = between(knee, ankle).normalize(), shinUp = shin.clone().negate();
    const forward = between(heel, toe);
    const kneeAxis = hinge(thigh.clone().cross(shin), thigh, swung(pelvis, thigh).add(shinUp.clone().cross(forward).normalize()));
    const thighTurn = axes(thigh.clone().negate(), kneeAxis), shinTurn = axes(shinUp, kneeAxis);
    const thighSize = hip.distanceTo(knee) / rest.thigh.length, shinSize = knee.distanceTo(ankle) / rest.shin.length;
    put(`${side}-femur`, move(rest.thigh, hip, thighTurn, thighSize), seen(23 + s, 25 + s));
    put(`${side}-shin`, move(rest.shin, knee, shinTurn, shinSize), seen(25 + s, 27 + s));
    const half = (a, b) => new THREE.Matrix4().makeRotationFromQuaternion(turnOf(a).slerp(turnOf(b), 0.5));
    put(`${side}-patella`, move({ at: rest.j.knee, axes: half(rest.thigh.axes, rest.shin.axes) }, knee, half(thighTurn, shinTurn), thighSize), seen(23 + s, 25 + s));

    // The foot is stretched to fit the tracked ankle, heel and toe, so its sole lies on the heel-to-toe line.
    const footSize = forward.length() / rest.foot.length;
    const footTurn = footAxes(shinUp, forward);
    const height = between(heel, ankle).dot(Y.clone().transformDirection(footTurn)) / rest.foot.height;
    put(`${side}-foot`, move(rest.foot, ankle, footTurn, vec(footSize, THREE.MathUtils.clamp(height, 0.6 * footSize, 1.6 * footSize), footSize)), seen(27 + s, 31 + s));
  });
  return parts;
}

// In a fist the hand model bends the middle joint of a finger about right, but the knuckle only about half-way.
// So a finger whose middle joint is fully bent gets a knuckle to match. `bones` are the directions of its three bones.
function closeKnuckle(palm, bones) {
  const fist = THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(bones[0].angleTo(bones[1])), 45, 90);
  const missing = THREE.MathUtils.degToRad(80) * fist - palm.angleTo(bones[0]);
  if (missing <= 0) return;
  const axis = bones[0].clone().cross(bones[1]).normalize();
  bones.forEach((bone) => bone.applyAxisAngle(axis, missing));
}
const turnOf = (matrix) => new THREE.Quaternion().setFromRotationMatrix(matrix);

// Which part a bone of the model file belongs to. Neck and lower back bones each move on their own.
const HAND = /scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|metacarpal/;
const FOOT = /talus|calcaneus|navicular|cuboid|cuneiform|metatarsal|-toe-|sesamoid/;
const SKULL = /frontal|parietal|occipital|temporal|sphenoid|ethmoid|nasal|lacrimal|zygomatic|maxilla|palatine|vomer|mandible/;
export function partOf(name) {
  if (/cervical|atlas|axis|hyoid|disc-c/.test(name)) return "neck";
  if (/lumbar|disc-t12|disc-l/.test(name)) return "back";
  if (/thoracic|disc-t|rib|costal|sternum|xiphoid/.test(name)) return "thorax";
  if (/sacrum|hip-bone/.test(name)) return "pelvis";
  if (SKULL.test(name)) return "head";
  const [, side, bone] = name.match(/^(left|right)-(.+)$/) ?? [];
  const [, finger, joint] = bone?.match(/^(thumb|index|middle|ring|little)-(?:finger-)?(proximal|middle|distal)-phalanx$/) ?? [];
  if (finger === "thumb") return `${side}-thumb-${joint === "proximal" ? 2 : 3}`;
  if (finger) return `${side}-${finger}-${["proximal", "middle", "distal"].indexOf(joint) + 1}`;
  if (bone === "first-metacarpal-bone") return `${side}-thumb-1`;
  if (HAND.test(bone)) return `${side}-hand`;
  if (FOOT.test(bone)) return `${side}-foot`;
  if (/tibia|fibula/.test(bone)) return `${side}-shin`;
  if (/^(clavicle|scapula|humerus|radius|ulna|femur|patella)$/.test(bone)) return `${side}-${bone}`;
  throw new Error(`No place for the bone "${name}"`);
}
// Heights in the model over which the spine bends from the first part to the second.
const SPINE = { back: ["pelvis", "thorax", 0.253, 0.666], neck: ["thorax", "head", 1.416, 1.66] };

const CARTILAGE = new THREE.Color("#cfcdc2");

export async function loadSkeleton(url) {
  const { scene } = await new GLTFLoader().loadAsync(url);
  const look = { vertexColors: true, roughness: 0.6, side: THREE.DoubleSide };
  const clear = new THREE.MeshStandardMaterial(look);
  const hidden = new THREE.MeshStandardMaterial({ ...look, transparent: true, opacity: 0.12, depthWrite: false });

  const shapes = {}, group = new THREE.Group(), meshes = {}, spine = [];
  scene.traverse((bone) => {
    if (!bone.isMesh) return;
    const shape = bone.geometry;
    const { r, g, b } = /cartilage|disc-/.test(bone.name) ? CARTILAGE : bone.material.color; // the file has it blue
    const colours = new Float32Array(shape.attributes.position.count * 3).map((_, i) => [r, g, b][i % 3]);
    shape.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    (shapes[partOf(bone.name)] ??= []).push(shape);
  });
  const add = (shape, name) => {
    const mesh = new THREE.Mesh(shape, clear);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false; // the parts move every frame and are nearly always in view
    group.add(mesh);
    return mesh;
  };
  for (const [part, list] of Object.entries(shapes)) {
    if (!SPINE[part]) {
      meshes[part] = add(mergeGeometries(list), part);
      continue;
    }
    const [low, high, from, to] = SPINE[part];
    for (const shape of list) {
      shape.computeBoundingBox();
      const at = shape.boundingBox.getCenter(vec(0, 0, 0));
      spine.push({ mesh: add(shape, part), at, low, high, share: THREE.MathUtils.smoothstep(at.y, from, to) });
    }
  }

  const show = (mesh, seen) => {
    mesh.material = seen ? clear : hidden;
    mesh.castShadow = seen;
  };
  const place = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
  function pose(fixed, points, hands) {
    const parts = placeParts(fixed, points, hands);
    for (const [part, mesh] of Object.entries(meshes)) {
      mesh.matrix.copy(parts[part].matrix);
      show(mesh, parts[part].seen);
    }
    for (const part of [parts.pelvis, parts.thorax, parts.head]) {
      part.matrix.decompose(place, (part.turn = new THREE.Quaternion()), size);
      part.size = size.y;
    }
    for (const { mesh, at, low, high, share } of spine) {
      const [a, b] = [parts[low], parts[high]];
      place.copy(at).applyMatrix4(a.matrix).lerp(at.clone().applyMatrix4(b.matrix), share);
      turn.copy(a.turn).slerp(b.turn, share);
      mesh.matrix.compose(place, turn, size.setScalar(THREE.MathUtils.lerp(a.size, b.size, share)));
      mesh.matrix.multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
      show(mesh, a.seen && b.seen);
    }
  }
  return { group, pose };
}
