// The 3D head: a model, not a picture. The face is the person's own 468 tracked points, so every expression carries over as it is.
// The skin and hair colours are fixed, not the person's. The face model has no points for a tongue, so that is a shape of its own.
// The back of the head, ears and neck are not tracked: they are simple shapes that follow the face, in the same colours.
// All sizes are mm in the head's own axes, from the middle of the eyes: x to the person's left, y up, z forward.

import { FaceLandmarker } from "@mediapipe/tasks-vision";
import * as THREE from "three";

const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const FACE_POINTS = 468;
const OVAL = FaceLandmarker.FACE_LANDMARKS_FACE_OVAL.map(({ start }) => start); // from the top round by the person's left
const RINGS = 14;
const SKULL = { at: vec(0, 0, -85), size: vec(76, 108, 98), below: 75, back: vec(0, -0.1, -1).normalize() };
const NECK = vec(0, -75, -85); // the head turns about this point

// Four rings of points make the lips.
const INNER_LIPS = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
const LIPS = new Set([
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185,
  76, 77, 90, 180, 85, 16, 315, 404, 320, 307, 306, 408, 304, 303, 302, 11, 72, 73, 74, 184,
  62, 96, 89, 179, 86, 15, 316, 403, 319, 325, 292, 407, 272, 271, 268, 12, 38, 41, 42, 183,
  ...INNER_LIPS,
]);
const EYES = [
  { side: "left", corners: [362, 263], upper: [398, 384, 385, 386, 387, 388, 466], lower: [382, 381, 380, 374, 373, 390, 249] },
  { side: "right", corners: [133, 33], upper: [173, 157, 158, 159, 160, 161, 246], lower: [155, 154, 153, 145, 144, 163, 7] },
];
const BROWS = [
  { upper: [336, 296, 334, 293, 300], lower: [285, 295, 282, 283, 276] },
  { upper: [107, 66, 105, 63, 70], lower: [55, 65, 52, 53, 46] },
];
const EYEBALL = 12;

// What makes the head a woman's or a man's. `jaw` widens the lower face, `brow` thins the eyebrows, `lash` is in mm.
export const LOOKS = {
  female: { longHair: true, hair: 0x3a2318, lips: 0xc4545c, jaw: -0.06, brow: 0.14, lash: 2.4, stubble: 0, neck: 0.82 },
  male: { longHair: false, hair: 0x17120f, lips: 0xb0705f, jaw: 0.05, brow: -0.12, lash: 1.2, stubble: 0.3, neck: 1.08 },
};

// How far the skull reaches in a direction. A power above 2 makes it fuller than an ellipsoid, as a real skull is.
const skullReach = ({ x, y, z }) =>
  (Math.abs(x / SKULL.size.x) ** 2.6 + Math.abs(y / (y > 0 ? SKULL.size.y : SKULL.below)) ** 2.6 + Math.abs(z / SKULL.size.z) ** 2.6) ** (-1 / 2.6);
const smooth = (x) => THREE.MathUtils.smoothstep(x, 0, 1);

// Long hair: a shell from the crown round the sides and back, open at the face. It lies on the skull and hangs down from there.
function longHair() {
  const rows = 30, columns = 97, at = [], colours = [], dir = vec();
  for (let r = 0; r < rows; r++) {
    const down = r / (rows - 1);
    for (let c = 0; c < columns; c++) {
      const across = (2 * c) / (columns - 1) - 1, angle = across * (2.3 + 0.12 * Math.sin(6 * down - 1.5)); // 0 is the middle of the back
      const slope = Math.min(Math.PI / 2, down * 3.2), strand = Math.sin(43 * across + 2 * down) + 0.6 * Math.sin(97 * across);
      dir.set(-Math.sin(angle) * Math.sin(slope), Math.cos(slope), -Math.cos(angle) * Math.sin(slope));
      const hang = Math.max(0, down - 0.49) / 0.51; // 0 on the skull, 1 at the ends
      const edge = Math.max(1 - Math.abs(across) ** 8, smooth((down - 0.25) / 0.12)); // on top it goes under the painted hair
      dir.multiplyScalar(skullReach(dir) + 4 + 11 * edge * smooth(4 * down) + 0.9 * strand * smooth(3 * down) - 16 * hang ** 3).add(SKULL.at);
      at.push(dir.x, dir.y - 138 * hang * (1 - 0.12 * across ** 4) - 3 * hang * Math.cos(9 * across), dir.z);
      const shade = 0.9 + 0.13 * strand;
      colours.push(shade, shade, shade);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(strip(rows, columns, false));
  geometry.computeVertexNormals();
  return geometry;
}

// Short hair: a cap on the skull down to the hairline, high at the forehead and low at the neck, with strands from the crown.
function shortHair() {
  const rows = 26, columns = 181, at = [], colours = [], dir = vec();
  for (let r = 0; r < rows; r++) {
    const down = r / (rows - 1);
    for (let c = 0; c < columns; c++) {
      const angle = (2 * Math.PI * c) / (columns - 1), front = Math.cos(angle); // 1 at the forehead, -1 at the back
      const slope = down * (1.5 - 0.62 * front - 0.12 * front ** 2 + 0.3 * smooth(-front));
      const strand = Math.sin(37 * angle + 5 * down) + 0.7 * Math.sin(83 * angle - 9 * down) + 0.5 * Math.sin(29 * down + 11 * angle);
      dir.set(Math.sin(angle) * Math.sin(slope), Math.cos(slope), front * Math.sin(slope));
      dir.multiplyScalar(skullReach(dir) + 1 + (8 + 0.6 * strand * smooth(4 * down)) * smooth((1 - down) / 0.22)).add(SKULL.at);
      at.push(dir.x, dir.y, dir.z);
      const shade = 0.95 + 0.16 * strand * smooth(3 * down);
      colours.push(shade, shade, shade);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(strip(rows, columns, false));
  geometry.computeVertexNormals();
  return geometry;
}

function strip(rows, columns, closed) {
  const index = [];
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c < (closed ? columns : columns - 1); c++) {
      const a = r * columns + c, b = r * columns + ((c + 1) % columns);
      index.push(a, b, a + columns, b, b + columns, a + columns);
    }
  }
  return index;
}

// Closes the gap between two lines of points that run side by side, such as the eyelids.
const fill = (a, b) => a.slice(1).flatMap((_, i) => [a[i], b[i], a[i + 1], a[i + 1], b[i], b[i + 1]]);

export function makeHead() {
  const group = new THREE.Group(), head = new THREE.Group();
  group.add(head);

  // ---------- Face and skull, one surface so that no seam shows ----------
  const count = FACE_POINTS + RINGS * OVAL.length;
  const at = new Float32Array(3 * count), colours = new Float32Array(3 * count).fill(1);
  const edges = FaceLandmarker.FACE_LANDMARKS_TESSELATION.map(({ start }) => start), rest = [], lips = [];
  for (let i = 0; i < edges.length; i += 3) {
    const corners = edges.slice(i, i + 3); // MediaPipe lists the edges triangle by triangle
    (corners.every((v) => LIPS.has(v)) ? lips : rest).push(...corners);
  }
  const ringPoint = (ring, i) => (ring === 0 ? OVAL[i % OVAL.length] : FACE_POINTS + (ring - 1) * OVAL.length + (i % OVAL.length));
  for (let ring = 0; ring < RINGS; ring++) {
    for (let i = 0; i < OVAL.length; i++) {
      const a = ringPoint(ring, i), b = ringPoint(ring, i + 1), c = ringPoint(ring + 1, i), d = ringPoint(ring + 1, i + 1);
      rest.push(a, b, c, b, d, c);
    }
  }
  const surface = new THREE.BufferGeometry();
  surface.setAttribute("position", new THREE.BufferAttribute(at, 3));
  surface.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  surface.setIndex([...rest, ...lips]);
  surface.addGroup(0, rest.length, 0);
  surface.addGroup(rest.length, lips.length, 1);
  const skin = new THREE.Color(0xd9a98c), hairTone = new THREE.Color();
  const paint = (color, roughness, more) => new THREE.MeshStandardMaterial({ color, roughness, ...more });
  const skinPaint = paint(0xffffff, 0.62, { vertexColors: true });
  const add = (parent, geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false; // the points move, so three.js would have to measure the shape again every time
    parent.add(mesh);
    return mesh;
  };
  const lipPaint = paint(0xffffff, 0.45), hairPaint = paint(0xffffff, 0.6, { vertexColors: true, side: THREE.DoubleSide });
  add(head, surface, [skinPaint, lipPaint]);

  const mane = add(head, longHair(), hairPaint);
  add(head, shortHair(), hairPaint);

  const free = (points, index, material) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * points), 3));
    geometry.setIndex(index);
    add(head, geometry, material);
    return geometry;
  };
  const browPaint = paint(0x35261f, 0.95, { side: THREE.DoubleSide });
  const brows = BROWS.map(({ upper }) => free(2 * upper.length, strip(2, upper.length, false), browPaint));
  const lashes = EYES.map(({ upper }) => free(2 * (upper.length + 2), strip(2, upper.length + 2, false), browPaint));
  const n = INNER_LIPS.length;
  const cave = free(2 * n + 1, [...strip(2, n, true), ...INNER_LIPS.flatMap((_, i) => [n + i, n + ((i + 1) % n), 2 * n])],
    new THREE.MeshBasicMaterial({ color: 0x35100f, side: THREE.DoubleSide }));

  const enamel = paint(0xf3eee2, 0.35, { side: THREE.DoubleSide });
  const teeth = [9, 5].map((height) => add(head, new THREE.CylinderGeometry(23, 23, height, 24, 1, true, -0.95, 1.9), enamel));

  const disc = (radius, angle) => new THREE.SphereGeometry(radius, 32, 12, 0, 2 * Math.PI, 0, angle).rotateX(Math.PI / 2);
  const eyeballs = EYES.map(() => {
    const ball = new THREE.Group();
    add(ball, new THREE.SphereGeometry(EYEBALL, 32, 24), paint(0xf5f2ee, 0.25));
    add(ball, disc(EYEBALL + 0.15, 0.5), paint(0x5b4030, 0.3));
    add(ball, disc(EYEBALL + 0.3, 0.21), paint(0x080808, 0.1));
    head.add(ball);
    return ball;
  });

  const TONGUE = { rows: 18, around: 16 };
  const tongue = free(TONGUE.rows * TONGUE.around, strip(TONGUE.rows, TONGUE.around, true),
    paint(0xd8656c, 0.4, { vertexColors: true, side: THREE.DoubleSide }));
  tongue.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: TONGUE.rows * TONGUE.around }, (_, i) =>
    Array(3).fill(i % TONGUE.around === TONGUE.around / 4 ? 0.72 : 1)).flat(), 3)); // the line along the middle
  // `reach` is from tongueReach. In an open mouth the tongue lies behind the lower teeth; put out, it goes over the lip and hangs down.
  function poseTongue(p, reach) {
    const lip = p[14], x = lip.x, out = smooth(reach / 0.25), front = Math.max(...[14, 15, 16, 17].map((i) => p[i].z)) + 5;
    const tip = THREE.MathUtils.lerp(lip.y, p[152].y, reach);
    const high = lip.y + Math.max(5, 0.4 * (p[13].y - lip.y));
    const inside = [vec(x, lip.y + 1, lip.z - 28), vec(x, high, lip.z - 20), vec(x, lip.y + 5, lip.z - 14), vec(x, lip.y + 3, lip.z - 9)];
    const outside = [inside[0], vec(x, high, lip.z - 12), vec(x, lip.y + 2, front - 1), vec(x, tip, Math.max(front, p[152].z + 5))];
    const line = new THREE.CatmullRomCurve3(inside.map((q, i) => q.clone().lerp(outside[i], out)));
    const wide = THREE.MathUtils.clamp(0.25 * p[61].distanceTo(p[291]), 8, 15), up = vec();
    for (let r = 0; r < TONGUE.rows; r++) {
      const along = r / (TONGUE.rows - 1), round = Math.sqrt(Math.max(0, 1 - Math.max(0, (along - 0.7) / 0.3) ** 2)); // a round tip
      const at = line.getPoint(along), way = line.getTangent(along);
      up.set(0, way.z, -way.y).normalize();
      for (let c = 0; c < TONGUE.around; c++) {
        const angle = (2 * Math.PI * c) / TONGUE.around, groove = c === TONGUE.around / 4 ? 0.6 : 1;
        set(tongue, r * TONGUE.around + c, at.clone().addScaledVector(up, 3.2 * round * groove * Math.sin(angle)).add(vec(wide * round * Math.cos(angle), 0, 0)));
      }
    }
    done(tongue);
  }
  const ears = [454, 234].map(() => {
    const ear = add(head, new THREE.SphereGeometry(1, 20, 16), skinPaint.clone());
    ear.material.vertexColors = false;
    ear.material.color = skin;
    ear.scale.set(6, 29, 17);
    return ear;
  });
  const neck = add(group, new THREE.CylinderGeometry(48, 58, 105, 40), ears[0].material);
  neck.position.set(0, NECK.y - 38, NECK.z);

  const set = (geometry, i, { x, y, z }) => geometry.attributes.position.setXYZ(i, x, y, z);
  const done = (geometry) => {
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
  };
  const o = vec(), dir = vec(), axis = vec(), tone = new THREE.Color();
  let look;

  // `reach` is how far the tongue is out (0..1).
  // `points` come from headPoints, `matrix` is MediaPipe's, `closed` says how far each eye is shut (0..1), `eyes` is where they look in degrees.
  return {
    group,
    // `name` is a key of LOOKS. The next pose shows it.
    setLook(name) {
      look = LOOKS[name];
      lipPaint.color.set(look.lips);
      browPaint.color.set(look.hair);
      hairPaint.color.copy(hairTone.set(look.hair));
      mane.visible = look.longHair;
      for (const ear of ears) ear.visible = !look.longHair; // they are under the hair
      neck.scale.set(look.neck, 1, look.neck);
    },
    pose(points, matrix, closed, eyes, reach) {
      const p = points.slice(0, FACE_POINTS).map(({ x, y, z }) => vec(x, y, z));
      for (const q of p) q.x *= 1 + look.jaw * smooth((-15 - q.y) / 70);
      mane.scale.x = Math.max(1, (p[454].x - p[234].x) / 2 / SKULL.size.x + 0.04); // a wide face must not come through the hair
      const nose = p[2].y;
      // The beard's shadow: below the nose, and higher towards the ears.
      const stubble = ({ x, y }) => 1 - look.stubble * smooth((nose - 3 - y + 0.9 * Math.max(0, Math.abs(x) - 42)) / 14);

      EYES.forEach(({ side, corners, upper, lower }, e) => {
        const shut = smooth(closed[side]), ball = eyeballs[e];
        ball.position.copy(p[corners[0]]).add(p[corners[1]]).multiplyScalar(0.5);
        ball.position.z -= 9.5;
        // The tracked lids do not quite meet in a blink, so they are brought together. They always stay in front of the eyeball.
        upper.forEach((i, k) => p[i].lerp(p[lower[k]], shut));
        for (const i of [...upper, ...lower]) {
          const out = p[i].clone().sub(ball.position);
          if (out.length() < EYEBALL + 0.8) p[i].copy(ball.position).add(out.setLength(EYEBALL + 0.8));
        }
        // A dark edge along the upper lid. It is what makes a closed eye look closed.
        const edge = [corners[0], ...upper, corners[1]];
        edge.forEach((i, k) => {
          const thick = look.lash * Math.sin((Math.PI * (k + 0.6)) / (edge.length + 0.2));
          set(lashes[e], k, p[i].clone().add(vec(0, thick / 2, 0.7)));
          set(lashes[e], edge.length + k, p[i].clone().add(vec(0, -thick / 2, 0.7)));
        });
        done(lashes[e]);
        ball.scale.setScalar(1 - 0.12 * shut);
        ball.rotation.set(-eyes.up * THREE.MathUtils.DEG2RAD, eyes.sideways * THREE.MathUtils.DEG2RAD, 0, "YXZ");
      });

      p.forEach((q, i) => {
        set(surface, i, q);
        const shade = stubble(q);
        tone.copy(skin).multiply({ r: shade, g: shade, b: 1 - 0.8 * (1 - shade) });
        surface.attributes.color.setXYZ(i, tone.r, tone.g, tone.b);
      });
      OVAL.forEach((start, i) => {
        o.copy(p[start]).sub(SKULL.at);
        const near = o.length(), angle = o.angleTo(SKULL.back);
        o.normalize();
        axis.crossVectors(o, SKULL.back).normalize();
        for (let ring = 1; ring <= RINGS; ring++) {
          const share = ring / RINGS;
          dir.copy(o).applyAxisAngle(axis, angle * share);
          const skull = skullReach(dir);
          const height = SKULL.at.y + dir.y * skull;
          const hair = smooth((height + 5 + 60 * (share - 0.35)) / 14); // lower at the back than at the temples
          const v = ringPoint(ring, i);
          dir.multiplyScalar(THREE.MathUtils.lerp(near, skull, smooth(2.2 * share)) + 5 * hair).add(SKULL.at);
          set(surface, v, dir);
          tone.copy(skin).multiplyScalar(stubble(dir));
          tone.lerp(skin, smooth(4 * share)).lerp(hairTone, hair);
          surface.attributes.color.setXYZ(v, tone.r, tone.g, tone.b);
        }
      });
      surface.attributes.color.needsUpdate = true;
      done(surface);

      BROWS.forEach(({ upper, lower }, b) => {
        // Narrower towards the temple, and a little in front of the skin.
        upper.forEach((up, i) => {
          const low = lower[i], thin = [0.15, 0.1, 0.15, 0.25, 0.45][i] + look.brow;
          set(brows[b], i, p[up].clone().lerp(p[low], thin).add(vec(0, 0, 1.6)));
          set(brows[b], upper.length + i, p[low].clone().lerp(p[up], thin).add(vec(0, 0, 1.6)));
        });
        done(brows[b]);
      });

      const back = vec();
      INNER_LIPS.forEach((v, i) => {
        set(cave, i, p[v]);
        set(cave, n + i, p[v].clone().add(vec(0, 0, -30)));
        back.addScaledVector(p[v], 1 / n);
      });
      set(cave, 2 * n, back.add(vec(0, 0, -30)));
      done(cave);
      poseTongue(p, reach);
      // The upper teeth stay with the skull, the lower ones with the lower lip.
      const depth = Math.min(p[13].z, p[14].z) - 5 - 23;
      teeth[0].position.set(p[2].x, p[2].y - 21, depth);
      teeth[1].position.set(p[14].x, p[14].y - 1, depth - 1.5);

      ears.forEach((ear, i) => {
        ear.position.copy(p[[454, 234][i]]).add(vec(i ? -3 : 3, -4, -16));
        ear.rotation.set(-0.15, i ? -0.35 : 0.35, 0);
      });

      head.quaternion.setFromRotationMatrix(new THREE.Matrix4().extractRotation(new THREE.Matrix4().fromArray(matrix)));
      head.position.copy(NECK).sub(NECK.clone().applyQuaternion(head.quaternion));
    },
  };
}
