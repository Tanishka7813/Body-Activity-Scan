// Jump and symmetry maths only, no browser code, so `npm test` can check it.

const G = 9.81; // m/s2
const CLEAR = 0.04; // metres both feet must rise to count as off the floor; the time below it is worked out, not lost

const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

// Finds jumps from the height of the lowest foot point and of the hips, in metres, up is plus.
// Speed comes from the time in the air, which a camera sees better than the height itself.
export class JumpMeter {
  ground = []; // the last pictures with a foot on the floor
  result = null; // the last jump: { velocity in m/s, height in m, rsi in m/s or null, rebound }
  step(t, foot, hip) {
    const last = this.last;
    this.last = { t, foot, hip };
    if (!last || !(t > last.t && t - last.t < 0.25)) {
      this.ground = [this.last];
      this.up = this.landed = null;
      return;
    }
    const floor = median(this.ground.map((g) => g.foot)) + CLEAR;
    const crossing = () => last.t + ((floor - last.foot) / (foot - last.foot)) * (t - last.t); // between two pictures
    if (!this.up) {
      if (foot <= floor || this.ground.length < 10) {
        this.ground.push(this.last);
        if (this.ground.length > 60) this.ground.shift();
      } else this.up = { t: last.foot < floor ? crossing() : last.t, hip: last.hip, top: hip, peak: foot, path: [last, this.last] };
      return;
    }
    this.up.top = Math.max(this.up.top, hip);
    this.up.peak = Math.max(this.up.peak, foot);
    this.up.path.push(this.last);
    // The feet have landed when they stop falling. That can be above or below the take-off spot in the picture,
    // because landing farther from the camera or nearer to it moves the floor there.
    const rest = Math.min(last.foot, foot), { path, peak } = this.up;
    if (Math.max(last.foot, foot) < peak - CLEAR && rest < floor + 0.2 && (foot - last.foot) / (t - last.t) > -0.3) {
      const level = rest + CLEAR, top = path.findIndex((q) => q.foot === peak);
      const i = path.findIndex((q, n) => n > top && q.foot <= level), [from, to] = [path[i - 1], path[i]];
      this.ground = this.ground.map((g) => ({ ...g, foot: g.foot + level - floor })); // the floor is here now
      this.land(this.up, from.t + ((level - from.foot) / (to.foot - from.foot)) * (to.t - from.t));
    } else {
      if (t - this.up.t > 1) { // nobody jumps this long: the person or the camera moved, so learn the floor again
        this.ground = [this.last];
        this.up = this.landed = null;
      }
      return;
    }
    this.up = null;
    this.ground.push(this.last);
  }
  land(up, down) {
    const rise = (G * (down - up.t)) / 2; // speed while passing CLEAR
    // The hips must fly too, and long enough. Otherwise it was a lifted foot or a tracking slip, as when turning on the spot.
    if (down - up.t < 0.16 || up.top - up.hip < (0.4 * rise ** 2) / (2 * G)) return;
    const velocity = Math.sqrt(rise ** 2 + 2 * G * CLEAR), height = velocity ** 2 / (2 * G);
    const early = (velocity - rise) / G, start = up.t - early;
    const contact = this.landed === null ? Infinity : start - this.landed, rebound = contact < 1;
    const time = rebound ? contact : start - this.dipStart(up.t);
    this.result = { velocity, height, rsi: time > 0.05 ? height / time : null, rebound };
    this.landed = down + early;
  }
  // When the dip before a jump from standing began. NaN if there was no dip.
  dipStart(takeoff) {
    const { ground } = this, standing = median(ground.map((g) => g.hip)) - 0.03;
    // Only the last moments before take-off: an older low point is the crouch of the jump before.
    let i = ground.reduce((low, g, n) => (g.t > takeoff - 0.8 && !(ground[low]?.hip < g.hip) ? n : low), -1);
    if (!(ground[i]?.hip < standing)) return NaN;
    while (i > 0 && ground[i].hip < standing) i -= 1;
    return ground[i].t;
  }
}

// The smallest and largest angle of each joint.
export class Range {
  recent = {};
  ends = {}; // "left.knee": { min, max }
  step(angles) {
    for (const side of ["left", "right"]) for (const joint of ["shoulder", "elbow", "hip", "knee", "ankle"]) {
      const key = `${side}.${joint}`, value = angles[side][joint];
      const recent = (this.recent[key] ??= []);
      if (value == null) { recent.length = 0; continue; }
      recent.push(value);
      if (recent.length > 5) recent.shift();
      if (recent.length < 5) continue; // as in Symmetry, an angle counts once it lasted 5 pictures
      const { min, max } = this.ends[key] ?? { min: Infinity, max: -Infinity };
      this.ends[key] = { min: Math.min(min, Math.max(...recent)), max: Math.max(max, Math.min(...recent)) };
    }
  }
}

// Compares how far the left and right joint have bent since tracking began. 100 is equal.
export class Symmetry {
  recent = {};
  most = {};
  step(angles) {
    for (const side of ["left", "right"]) for (const joint of ["shoulder", "elbow", "hip", "knee"]) {
      const key = `${side}.${joint}`, value = angles[side][joint];
      const recent = (this.recent[key] ??= []);
      if (value == null) { recent.length = 0; continue; }
      recent.push(value);
      if (recent.length > 5) recent.shift();
      // A bend counts once it lasted 5 pictures, so one slip of the tracker cannot set the record.
      if (recent.length === 5) this.most[key] = Math.max(this.most[key] ?? 0, Math.min(...recent));
    }
  }
  // { percent, left, right }; percent is null until both sides have bent 30 degrees, because less is mostly noise.
  of(joint) {
    const left = this.most[`left.${joint}`] ?? null, right = this.most[`right.${joint}`] ?? null;
    const percent = left >= 30 && right >= 30 ? (100 * Math.min(left, right)) / Math.max(left, right) : null;
    return { percent, left, right };
  }
}
