/*
 * Animated wireframe robots, drawn on a 2D canvas without dependencies.
 *
 * Usage: <canvas data-scene="robot|hand|crew"></canvas>
 * Hero scenes additionally connect the nodes of the sibling ".diagram" with wires and
 * send packets through them: input nodes -> hub -> the figure lights up -> output node.
 */
(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const ALPHA_LEVELS = 14;
  const BUILD_MS = 2600;
  const CYCLE_MS = 5600;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  /* ── Affine 3x4 matrices (row major) ──────────────────────── */

  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const translate = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
  const rotateX = (a) => [1, 0, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, 0, Math.sin(a), Math.cos(a), 0];
  const rotateY = (a) => [Math.cos(a), 0, Math.sin(a), 0, 0, 1, 0, 0, -Math.sin(a), 0, Math.cos(a), 0];
  const rotateZ = (a) => [Math.cos(a), -Math.sin(a), 0, 0, Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0];
  const multiply = (m, n) => {
    const out = new Array(12);
    for (let r = 0; r < 12; r += 4) {
      for (let c = 0; c < 4; c++) {
        out[r + c] = m[r] * n[c] + m[r + 1] * n[4 + c] + m[r + 2] * n[8 + c] + (c === 3 ? m[r + 3] : 0);
      }
    }
    return out;
  };
  const chain = (...matrices) => matrices.reduce(multiply);

  /* ── Geometry ─────────────────────────────────────────────── */

  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, t) => lerp(a, b, t * t * (3 - 2 * t));
  const signedPow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);

  /**
   * Collects line segments grouped into movable parts.
   * `progress` maps a rest-pose point to 0..1 and drives build-up and light waves.
   */
  class Model {
    constructor(progress) {
      this.progress = progress;
      this.segments = [];
      this.routes = [];
      this.parts = [{ parent: -1, pose: () => IDENTITY }];
      this.part = 0;
      this.boost = 0;
      this.rest = (p) => p;
    }

    /** Adds a part, makes it current and returns its index. `pose(state)` yields its local matrix. */
    addPart(parent, pose) {
      this.parts.push({ parent, pose });
      this.part = this.parts.length - 1;
      return this.part;
    }

    line(a, b, normal = [0, 0, 0]) {
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      this.segments.push({ a, b, normal, part: this.part, boost: this.boost, k: this.progress(this.rest(mid)) });
    }

    poly(points, normal, closed = false) {
      for (let i = 1; i < points.length; i++) this.line(points[i - 1], points[i], normal);
      if (closed) this.line(points[points.length - 1], points[0], normal);
    }

    /** Polyline on which light packets travel. */
    route(path) {
      const lengths = [0];
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]];
        lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
      }
      this.routes.push({ path, lengths, total: lengths[lengths.length - 1], part: this.part });
    }

    /**
     * Closed surface made of rings and meridians.
     * `surface(angle, v)` returns a point, angle 0 faces the viewer (-z).
     */
    shell(surface, { rows, columns, meridians = columns, skip = () => false }) {
      const normalAt = (angle, v) => {
        const p = surface(angle, v);
        const du = sub(surface(angle + 0.02, v), surface(angle - 0.02, v));
        const dv = sub(surface(angle, Math.min(1, v + 0.01)), surface(angle, Math.max(0, v - 0.01)));
        const n = normalize(cross(dv, du));
        const outward = Math.sin(angle) * n[0] - Math.cos(angle) * n[2] + (Math.abs(n[1]) > 0.9 ? 0.5 * n[1] * (v - 0.5) : 0);
        return { p, n: outward < 0 ? n.map((c) => -c) : n };
      };
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c < columns; c++) {
          const v = r / rows;
          const [a0, a1] = [(c / columns) * TAU, ((c + 1) / columns) * TAU];
          if (skip((a0 + a1) / 2, v)) continue;
          this.line(surface(a0, v), surface(a1, v), normalAt((a0 + a1) / 2, v).n);
        }
      }
      for (let c = 0; c < meridians; c++) {
        const angle = (c / meridians) * TAU;
        for (let r = 0; r < rows; r++) {
          const v = (r + 0.5) / rows;
          if (skip(angle, v)) continue;
          this.line(surface(angle, r / rows), surface(angle, (r + 1) / rows), normalAt(angle, v).n);
        }
      }
    }

    /** Circle around `center` spanned by the unit vectors `u` and `w`. */
    circle(center, u, w, radius, sides, normal) {
      const points = Array.from({ length: sides }, (_, i) => {
        const angle = (i / sides) * TAU;
        return center.map((c, j) => c + (u[j] * Math.cos(angle) + w[j] * Math.sin(angle)) * radius);
      });
      this.poly(points, normal, true);
      return points;
    }

    /** Tapered tube along +y. */
    tube(y0, y1, r0, r1, { rows = 4, columns = 12, x = 0, z = 0 } = {}) {
      this.shell((angle, v) => {
        const r = lerp(r0, r1, v);
        return [x + Math.sin(angle) * r, lerp(y0, y1, v), z - Math.cos(angle) * r];
      }, { rows, columns });
    }

    sphere(cx, cy, cz, radius, { rows = 6, columns = 12 } = {}) {
      this.shell((angle, v) => {
        const tilt = (v - 0.5) * Math.PI;
        const r = Math.cos(tilt) * radius;
        return [cx + Math.sin(angle) * r, cy + Math.sin(tilt) * radius, cz - Math.cos(angle) * r];
      }, { rows, columns });
    }
  }

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const normalize = (v) => {
    const length = Math.hypot(...v) || 1;
    return [v[0] / length, v[1] / length, v[2] / length];
  };

  /** Interpolates rows of [y, radiusX, radiusZ, centerZ] into a rounded, slightly boxy hull. */
  function hull(profile, squareness) {
    return (angle, v) => {
      const position = clamp(v, 0, 1) * (profile.length - 1);
      const i = Math.min(profile.length - 2, Math.floor(position));
      const t = position - i;
      const at = (j) => {
        const get = (index) => profile[clamp(index, 0, profile.length - 1)][j];
        const [p0, p1, p2, p3] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
        return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
      };
      const e = 2 / squareness;
      return [signedPow(Math.sin(angle), e) * at(1), at(0), at(3) - signedPow(Math.cos(angle), e) * at(2)];
    };
  }

  const HEAD_PROFILE = [
    [-51, 13, 10, -18], [-46, 21, 20, -13], [-37, 27, 29, -8], [-24, 32, 36, -3], [-9, 35.5, 41, -1],
    [6, 37.5, 44, 0], [20, 38, 45, 0], [32, 35.5, 42, 1], [42, 28, 34, 2], [48.5, 17, 21, 2], [51, 2, 2, 2],
  ];
  const TORSO_PROFILE = [
    [-172, 62, 32, 2], [-150, 70, 35, 2], [-130, 76, 38, 1], [-113, 76, 38, 1], [-100, 66, 34, 2], [-91, 46, 28, 3],
    [-84, 27, 23, 3], [-79, 21, 21, 3],
  ];
  const NECK_PIVOT = [0, -46, 3];

  /**
   * Robot bust. `detail` scales the mesh density, `index` lets several robots move individually.
   */
  function addRobot(m, { x = 0, scale = 1, detail = 1, index = 0, squareness = 2.5, antenna = 1 } = {}) {
    const count = (n) => Math.max(4, Math.round(n * detail));
    m.rest = (p) => [x + p[0] * scale, p[1] * scale, p[2] * scale];
    const scaling = [scale, 0, 0, x, 0, scale, 0, 0, 0, 0, scale, 0];

    // Torso with reactor, shoulders and neck.
    const body = m.addPart(0, ({ time }) => {
      const breath = Math.sin(time / 1900 + index * 1.7) * 0.9;
      return multiply(scaling, translate(0, breath, 0));
    });
    const torso = hull(TORSO_PROFILE, 2.7);
    const chest = -121;
    const chestZ = -37.5;
    m.shell(torso, {
      rows: count(17),
      columns: count(44),
      meridians: count(36),
      skip: (angle, v) => {
        const p = torso(angle, v);
        return p[2] < 0 && Math.hypot(p[0], p[1] - chest) < 17;
      },
    });
    const facing = [0, 0, -1];
    const rings = [17, 14.5, 9, 4].map((r, i) => m.circle([0, chest, chestZ - i], [1, 0, 0], [0, 1, 0], r, count(28), facing));
    for (let i = 0; i < rings[1].length; i += 2) m.line(rings[1][i], rings[2][i], facing);
    [-1, 1].forEach((side) => {
      m.sphere(side * 91, -112, 3, 22, { rows: count(9), columns: count(20) });
      m.tube(-172, -132, 13, 15, { rows: count(6), columns: count(16), x: side * 95, z: 3 });
      m.line([side * 25, -80, 12], [side * 17, -38, 14]);
      m.line([side * 27, -80, 14], [side * 19, -38, 16]);
    });
    const neckRows = count(9);
    m.shell((angle, v) => {
      const r = 15.5 + (Math.round(v * neckRows) % 2) * 2.4;
      return [Math.sin(angle) * r, lerp(-80, -40, v), 3 - Math.cos(angle) * r];
    }, { rows: neckRows, columns: count(24), meridians: count(12) });
    m.route([[0, chest, chestZ], [0, -95, -30], [0, -78, -16], [0, -44, -14]]);

    // Head follows the viewer's pointer.
    const head = m.addPart(body, ({ look, time }) => {
      const idle = Math.sin(time / 2300 + index * 2.1);
      const gaze = look(x);
      return chain(
        translate(...NECK_PIVOT),
        rotateY(-gaze.x * 0.62 + idle * 0.07),
        rotateX(-gaze.y * 0.24 + Math.sin(time / 3100 + index) * 0.03),
        rotateZ(idle * 0.025 - gaze.x * 0.05),
        translate(...NECK_PIVOT.map((c) => -c)),
      );
    });
    const skull = hull(HEAD_PROFILE, squareness);
    const heightToV = (y) => {
      let v = 0;
      while (v < 1 && skull(0, v)[1] < y) v += 0.004;
      return v;
    };
    const visor = { half: 1.02, low: 1, high: 25 };
    const inVisor = (angle, y) => {
      const wrapped = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
      return wrapped < visor.half && y > visor.low && y < visor.high;
    };
    m.shell(skull, {
      rows: count(24),
      columns: count(48),
      meridians: count(36),
      skip: (angle, v) => inVisor(angle, skull(angle, v)[1]),
    });

    const onSkull = (angle, y, lift = 0) => {
      const p = skull(angle, heightToV(y));
      return [p[0] + Math.sin(angle) * lift, p[1], p[2] - Math.cos(angle) * lift];
    };
    const outward = (angle) => [Math.sin(angle), 0, -Math.cos(angle)];
    const trace = (steps, at, closed) => {
      const points = Array.from({ length: steps + 1 }, (_, i) => at(i / steps));
      for (let i = 0; i < steps; i++) {
        m.line(onSkull(...points[i]), onSkull(...points[i + 1]), outward((points[i][0] + points[i + 1][0]) / 2));
      }
      if (closed) m.line(onSkull(...points[steps]), onSkull(...points[0]), outward(points[0][0]));
    };
    m.boost = 0.3;
    const visorCenter = (visor.low + visor.high) / 2;
    [[0, 0.6], [-1.8, 2.6]].forEach(([inset, lift]) => {
      trace(count(56), (t) => {
        const angle = t * TAU;
        return [
          signedPow(Math.cos(angle), 0.42) * (visor.half + inset * 0.03),
          visorCenter + signedPow(Math.sin(angle), 0.5) * ((visor.high - visor.low) / 2 + inset),
          lift,
        ];
      });
    });
    m.boost = 0.12;
    trace(count(20), (t) => [lerp(-0.42, 0.42, t), -27, 0.8]);
    trace(count(20), (t) => [lerp(-0.42, 0.42, t), -34, 0.8]);
    for (let i = 0; i <= 8; i++) trace(1, (t) => [lerp(-0.42, 0.42, i / 8), lerp(-34, -27, t), 0.8]);
    [-1, 1].forEach((side) => {
      trace(count(18), (t) => [side * lerp(1.45, 0.62, t), smooth(-8, -44, t), 0.8]);
      const discs = [[37, 14], [43, 13], [45, 9], [45, 4]].map(([dx, r]) => (
        m.circle([side * dx, 6, 4], [0, 0, 1], [0, 1, 0], r, count(24), [side, 0, 0])
      ));
      for (let i = 0; i < discs[0].length; i += 2) {
        m.line(discs[0][i], discs[1][i], [side * 0.5, 0, 0]);
        m.line(discs[2][i], discs[3][i], [side, 0, 0]);
      }
      if (antenna !== 2 && side !== antenna) return;
      m.line([side * 44, 16, 4], [side * 47, 66, 8]);
      m.line([side * 42, 16, 4], [side * 47, 66, 8]);
      m.sphere(side * 47, 68.5, 8, 2.6, { rows: 4, columns: 8 });
    });
    m.route(Array.from({ length: 25 }, (_, i) => {
      const t = (i / 24) * Math.PI;
      return [Math.cos(t) * 39, 6 + Math.sin(t) * 46, 4];
    }));

    // Eyes blink and wander a little further than the head.
    m.addPart(head, ({ look, time }) => {
      const gaze = look(x);
      const phase = (time + index * 1370) % 4700;
      const open = phase < 170 ? Math.abs(phase - 85) / 85 : 1;
      return [1, 0, 0, gaze.x * 2.6, 0, Math.max(0.08, open), 0, 13 * (1 - Math.max(0.08, open)) - gaze.y * 1.6, 0, 0, 1, 0];
    });
    m.boost = 0.55;
    [-1, 1].forEach((side) => {
      [7.4, 5.6, 3.4, 1.4].forEach((r) => {
        const points = Array.from({ length: count(24) }, (_, i) => {
          const a = (i / count(24)) * TAU;
          return onSkull(side * 0.4 + (Math.cos(a) * r) / 41, 13 + Math.sin(a) * r, 1.6);
        });
        m.poly(points, outward(side * 0.4), true);
      });
    });
    m.boost = 0;
  }

  /** Tilted dashed ring that circles a figure. */
  function addOrbit(m, center, radius, tilt, speed, ticks) {
    m.rest = () => [0, 0, 0];
    m.addPart(0, ({ time }) => chain(translate(...center), rotateZ(tilt), rotateX(0.16), rotateY(time * speed)));
    const ring = Array.from({ length: ticks + 1 }, (_, i) => {
      const a = (i / ticks) * TAU;
      return [Math.cos(a) * radius, 0, Math.sin(a) * radius];
    });
    for (let i = 0; i < ticks; i++) {
      if (i % 9 < 7) m.line(ring[i], ring[i + 1]);
    }
    m.route(ring);
  }

  /** Robotic hand with individually moving fingers. */
  function addHand(m) {
    m.rest = (p) => p;
    const hand = m.addPart(0, ({ time, look }) => chain(
      rotateY(-look(0).x * 0.3),
      rotateZ(Math.sin(time / 2700) * 0.03),
      rotateX(-0.1 + look(0).y * 0.08),
    ));
    const palm = hull([
      [-6, 24, 17, 0], [4, 31, 18, 0], [24, 40, 19, 0], [50, 45, 18, 0], [74, 46, 16, 0], [90, 44, 13, 0], [96, 38, 8, 0],
    ], 3.2);
    m.shell(palm, { rows: 14, columns: 44, meridians: 32 });
    m.tube(-16, -5, 21, 21, { rows: 3, columns: 24 });
    m.sphere(0, -22, 0, 16, { rows: 6, columns: 20 });
    m.tube(-120, -34, 34, 25, { rows: 12, columns: 28 });
    m.tube(-46, -36, 30, 29, { rows: 2, columns: 28 });
    [-1, 1].forEach((side) => {
      m.line([side * 14, -40, -20], [side * 12, 2, -17]);
      m.line([side * 17, -40, -19], [side * 15, 2, -17]);
    });
    m.boost = 0.2;
    [15, 11, 5].forEach((r, i) => m.circle([0, 46, -18.5 - i], [1, 0, 0], [0, 1, 0], r, 28, [0, 0, -1]));
    m.boost = 0;

    const addFinger = ({ base, lengths, radius, curl, splay, phase }) => {
      let parent = hand;
      let anchor = base;
      let restBase = base;
      lengths.forEach((length, joint) => {
        const from = anchor;
        const origin = restBase;
        const r = radius * (1 - joint * 0.12);
        m.rest = (p) => [origin[0] + p[0], origin[1] + p[1], origin[2] + p[2]];
        parent = m.addPart(parent, ({ time }) => {
          const move = Math.sin(time / 1100 - phase * 0.75 - joint * 0.35) * 0.11;
          return chain(translate(...from), rotateZ(joint ? 0 : splay), rotateX(-(curl[joint] + move)));
        });
        m.sphere(0, 0, 0, r * 1.02, { rows: 6, columns: 14 });
        m.tube(r * 0.95, length - r * 0.95, r * 0.92, r * 0.82, { rows: 4, columns: 14 });
        if (joint === lengths.length - 1) m.sphere(0, length - r * 0.7, 0, r * 0.84, { rows: 6, columns: 14 });
        m.route([[0, 0, -r], [0, length, -r]]);
        anchor = [0, length, 0];
        restBase = [origin[0], origin[1] + length, origin[2]];
      });
    };
    const curl = [0.3, 0.5, 0.42];
    [
      { base: [-34, 96, 0], size: 0.92, splay: 0.13 },
      { base: [-11.5, 101, 0], size: 1.06, splay: 0.04 },
      { base: [11.5, 100, 0], size: 1, splay: -0.05 },
      { base: [34, 94, 0], size: 0.8, splay: -0.15 },
    ].forEach(({ base, size, splay }, i) => addFinger({
      base, splay, curl, phase: i, radius: 10 * (0.5 + size / 2), lengths: [46, 32, 25].map((l) => l * size),
    }));
    addFinger({ base: [-43, 34, -4], lengths: [44, 36], radius: 11.5, curl: [0.55, 0.45], splay: 0.85, phase: 4.5 });
  }

  /** Geodesic core: subdivided icosahedron with an inner and an outer shell. */
  function addCore(m, center, radius) {
    const phi = (1 + Math.sqrt(5)) / 2;
    const vertices = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0], [0, -1, phi], [0, 1, phi],
      [0, -1, -phi], [0, 1, -phi], [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
    ].map(normalize);
    const edges = [];
    vertices.forEach((a, i) => vertices.slice(i + 1).forEach((b) => {
      if (Math.hypot(...sub(a, b)) < 1.1) edges.push([a, b]);
    }));
    const size = (v, r) => v.map((c) => c * r);
    m.rest = () => [0, 190, 0];
    m.boost = 0.25;
    const spin = (speed) => ({ time }) => chain(
      translate(center[0], center[1] + Math.sin(time / 1500) * 4, center[2]),
      rotateY(time * speed), rotateX(time * speed * 0.7),
    );
    m.addPart(0, spin(0.0005));
    edges.forEach(([a, b]) => {
      const mid = normalize(a.map((c, i) => c + b[i]));
      m.line(size(a, radius), size(mid, radius), mid);
      m.line(size(mid, radius), size(b, radius), mid);
    });
    const midpoints = edges.map(([a, b]) => normalize(a.map((c, i) => c + b[i])));
    midpoints.forEach((a, i) => midpoints.slice(i + 1).forEach((b) => {
      if (Math.hypot(...sub(a, b)) < 0.63) m.line(size(a, radius), size(b, radius), normalize(a.map((c, j) => c + b[j])));
    }));
    m.addPart(0, spin(-0.0009));
    edges.forEach(([a, b]) => m.line(size(a, radius * 0.45), size(b, radius * 0.45)));
    m.boost = 0;
  }

  /* ── Scene presets ────────────────────────────────────────── */

  const SCENES = {
    robot() {
      const model = new Model(([, y]) => clamp((y + 172) / 243, 0, 1));
      addRobot(model);
      return {
        model, target: [0, 0], yaw: -0.42, dist: 420, eye: -40, bottom: -152,
        extent: { width: 186, height: 226 }, packets: 9,
      };
    },
    hand() {
      const model = new Model(([, y]) => clamp((y + 120) / 320, 0, 1));
      addHand(model);
      addCore(model, [4, 172, -74], 27);
      addOrbit(model, [4, 172, -74], 43, -0.35, 0.0004, 54);
      return {
        model, target: [0, -20], yaw: 0.62, dist: 460, eye: 70, bottom: -78,
        extent: { width: 210, height: 312 }, packets: 14,
      };
    },
    crew() {
      const size = 7;
      const spacing = 208;
      const half = ((size - 1) / 2) * spacing;
      const model = new Model(([x, y]) => clamp(((x + half) / (half * 2)) * 0.8 + ((y + 172) / 243) * 0.2, 0, 1));
      const variants = [
        { squareness: 2.5, antenna: 1 }, { squareness: 4.2, antenna: 2 }, { squareness: 2.1, antenna: 0 },
      ];
      for (let i = 0; i < size; i++) {
        addRobot(model, {
          ...variants[i % variants.length], index: i, detail: 0.62, x: i * spacing - half, scale: i % 2 ? 0.9 : 1.02,
        });
      }
      return {
        model, target: [0, 0], yaw: 0, dist: 1500, eye: -40, bottom: -140,
        extent: { width: 1010, height: 222 }, packets: 14, minScale: 1, individualGaze: true,
      };
    },
  };

  /* ── Renderer ─────────────────────────────────────────────── */

  class Scene {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.config = SCENES[canvas.dataset.scene]();
      this.host = canvas.parentElement;
      this.stage = this.host.querySelector('.diagram');
      this.nodes = this.stage && {
        a: this.stage.querySelector('.node-a'),
        b: this.stage.querySelector('.node-b'),
        hub: this.stage.querySelector('.node-hub'),
        out: this.stage.querySelector('.node-out'),
      };
      this.rects = {};
      this.buckets = Array.from({ length: ALPHA_LEVELS }, () => []);
      this.waves = [];
      this.pointer = { x: 0, y: 0, easedX: 0, easedY: 0 };
      this.startedAt = null;
      this.lastCycle = -1;
      this.fired = {};
      this.frameId = 0;
      this.packets = Array.from({ length: this.config.packets }, (_, i) => ({
        route: this.config.model.routes[i % this.config.model.routes.length],
        offset: (i * 0.618) % 1,
        speed: 0.05 + ((i * 0.37) % 1) * 0.06,
      }));

      new ResizeObserver(() => this.resize()).observe(this.host);
      new IntersectionObserver(([entry]) => this.setVisible(entry.isIntersecting), { rootMargin: '80px' }).observe(canvas);
      reducedMotion.addEventListener('change', () => this.setVisible(this.visible));
      window.addEventListener('pointermove', (e) => {
        this.pointer.x = e.clientX;
        this.pointer.y = e.clientY;
        this.pointer.known = true;
      }, { passive: true });
      if (this.nodes) this.enableDragging();
      this.resize();
    }

    resize() {
      const { width, height } = this.canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      this.width = width;
      this.height = height;
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round(height * ratio);
      this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      this.measure();
      if (!this.frameId) this.draw(performance.now(), true);
    }

    measure() {
      const origin = this.canvas.getBoundingClientRect();
      const relative = (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
      };
      this.view = this.stage ? relative(this.stage) : { x: 0, y: 0, w: this.width, h: this.height };
      if (this.nodes) Object.entries(this.nodes).forEach(([key, el]) => { this.rects[key] = relative(el); });
    }

    setVisible(visible) {
      this.visible = visible;
      cancelAnimationFrame(this.frameId);
      this.frameId = 0;
      if (!visible) return;
      if (reducedMotion.matches) {
        this.draw(performance.now(), true);
        return;
      }
      const loop = (now) => {
        this.frameId = requestAnimationFrame(loop);
        this.draw(now, false);
      };
      this.frameId = requestAnimationFrame(loop);
    }

    /** Nodes can be moved with the mouse like on a workflow canvas; the wires follow. */
    enableDragging() {
      Object.values(this.nodes).forEach((el) => {
        let start = null;
        let offset = { x: 0, y: 0 };
        el.addEventListener('pointerdown', (e) => {
          if (e.pointerType !== 'mouse' || e.button !== 0) return;
          e.preventDefault();
          start = { x: e.clientX - offset.x, y: e.clientY - offset.y };
          el.setPointerCapture(e.pointerId);
        });
        el.addEventListener('pointermove', (e) => {
          if (!start) return;
          offset = { x: e.clientX - start.x, y: e.clientY - start.y };
          el.style.translate = `${offset.x}px ${offset.y}px`;
          this.measure();
          if (!this.frameId) this.draw(performance.now(), true);
        });
        ['pointerup', 'pointercancel'].forEach((type) => el.addEventListener(type, () => { start = null; }));
      });
    }

    updateCamera(now, still) {
      const { config, view, pointer } = this;
      const scale = Math.max(
        config.minScale || 0,
        Math.min(view.w / config.extent.width, view.h / config.extent.height),
      );
      const sway = still || config.individualGaze ? 0 : Math.sin(now / 5200) * 0.07;
      const box = this.canvas.getBoundingClientRect();
      const scrolledPast = clamp(-(box.top + view.y - 96) / 900, 0, 1);
      const scroll = this.stage && !still ? scrolledPast * 0.7 : 0;
      const yaw = config.yaw + sway + scroll;
      this.camera = {
        cos: Math.cos(yaw),
        sin: Math.sin(yaw),
        scale,
        focal: config.dist * scale,
        dist: config.dist,
        eye: config.eye,
        tx: config.target[0],
        tz: config.target[1],
        cx: view.x + view.w / 2,
        horizon: view.y + view.h + (config.bottom - config.eye) * scale,
      };

      // Pointer position relative to the figure, -1..1 on both axes.
      const tracking = pointer.known && !still;
      const goalX = tracking ? (pointer.x - box.left - this.camera.cx) / window.innerWidth : 0;
      const goalY = tracking ? (pointer.y - box.top - view.y - view.h * 0.35) / window.innerHeight : 0;
      pointer.easedX += (goalX - pointer.easedX) * 0.07;
      pointer.easedY += (goalY - pointer.easedY) * 0.07;
      const gazeY = clamp(pointer.easedY * 1.4, -1, 1);
      const look = (x) => ({
        x: clamp((pointer.easedX - (config.individualGaze && tracking ? (x * scale) / window.innerWidth : 0)) * 1.7, -1, 1),
        y: gazeY,
      });
      this.updatePose({ time: still ? 1000 : now, look });
    }

    /** Resolves the part hierarchy and folds the camera rotation into every part matrix. */
    updatePose(state) {
      const { cos, sin, tx, tz } = this.camera;
      const cameraMatrix = multiply([cos, 0, -sin, 0, 0, 1, 0, 0, sin, 0, cos, 0], translate(-tx, 0, -tz));
      const world = [];
      this.config.model.parts.forEach(({ parent, pose }, i) => {
        world[i] = parent < 0 ? pose(state) : multiply(world[parent], pose(state));
      });
      this.matrices = world.map((matrix) => multiply(cameraMatrix, matrix));
    }

    project(p, m) {
      const c = this.camera;
      const x = m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3];
      const y = m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7];
      const depth = Math.max(30, c.dist + m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]);
      const s = c.focal / depth;
      return [c.cx + x * s, c.horizon - (y - c.eye) * s, depth];
    }

    /** Back faces stay as a faint x-ray, silhouettes glow brighter than surfaces seen head-on. */
    shade(normal, m) {
      const [x, y, z] = normal;
      if (!x && !y && !z) return 0.42;
      const facing = -(m[8] * x + m[9] * y + m[10] * z);
      if (facing < 0) return 0.09;
      return 0.3 + 0.42 * Math.pow(1 - Math.min(1, facing), 1.6);
    }

    draw(now, still) {
      if (!this.width) return;
      if (!still && this.startedAt === null) this.startedAt = now;
      const elapsed = still ? Infinity : now - this.startedAt;
      const built = still ? 1.2 : easeOut(clamp(elapsed / BUILD_MS, 0, 1)) * 1.2;
      this.ctx.clearRect(0, 0, this.width, this.height);
      this.updateCamera(now, still);
      if (!still) this.runCycle(now, elapsed);
      this.drawModel(now, built, still);
      if (!still && elapsed > BUILD_MS * 0.8) this.drawPackets(now);
      if (this.nodes) this.drawWires(elapsed, still);
    }

    drawModel(now, built, still) {
      const { ctx, buckets, config } = this;
      this.waves = this.waves.filter((t) => now - t < 2600);
      buckets.forEach((b) => { b.length = 0; });

      for (const { a, b, normal, part, boost, k } of config.model.segments) {
        if (k > built) continue;
        const matrix = this.matrices[part];
        const p = this.project(a, matrix);
        const q = this.project(b, matrix);
        const base = this.shade(normal, matrix);
        let light = base < 0.1 ? base : base + boost;
        if (!still) {
          const weight = base < 0.1 ? 0.25 : 0.8;
          if (built < 1.2) light += weight * Math.exp(-Math.pow((k - built) / 0.07, 2));
          for (const t of this.waves) {
            const front = (now - t) / 1700;
            light += weight * Math.exp(-Math.pow((k - front) / 0.085, 2));
          }
        }
        const level = clamp(Math.round(light * (ALPHA_LEVELS - 1)), 1, ALPHA_LEVELS - 1);
        buckets[level].push(p[0], p[1], q[0], q[1]);
      }

      ctx.strokeStyle = '#fff';
      buckets.forEach((lines, level) => {
        if (!lines.length) return;
        ctx.globalAlpha = level / (ALPHA_LEVELS - 1);
        ctx.lineWidth = 0.7 + 0.7 * (level / ALPHA_LEVELS);
        ctx.beginPath();
        for (let i = 0; i < lines.length; i += 4) {
          ctx.moveTo(lines[i], lines[i + 1]);
          ctx.lineTo(lines[i + 2], lines[i + 3]);
        }
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }

    drawPackets(now) {
      const { ctx } = this;
      ctx.fillStyle = '#fff';
      this.packets.forEach(({ route, offset, speed }) => {
        const distance = ((offset + (now / 1000) * speed) % 1) * route.total;
        let i = 1;
        while (i < route.lengths.length - 1 && route.lengths[i] < distance) i++;
        const span = route.lengths[i] - route.lengths[i - 1] || 1;
        const t = (distance - route.lengths[i - 1]) / span;
        const [a, b] = [route.path[i - 1], route.path[i]];
        const point = [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
        const [x, y, depth] = this.project(point, this.matrices[route.part]);
        ctx.beginPath();
        ctx.arc(x, y, clamp((this.camera.dist / depth) * 2.1, 1, 4), 0, TAU);
        ctx.fill();
      });
    }

    /** Timeline of one workflow run: inputs, processing wave, output. */
    runCycle(now, elapsed) {
      const time = elapsed - BUILD_MS * 0.7;
      if (time < 0) return;
      const cycle = Math.floor(time / CYCLE_MS);
      const t = time % CYCLE_MS;
      if (cycle !== this.lastCycle) {
        this.lastCycle = cycle;
        this.fired = {};
      }
      const once = (key, at, action) => {
        if (t < at || this.fired[key]) return;
        this.fired[key] = true;
        action();
      };
      if (!this.nodes) {
        once('wave', 200, () => this.waves.push(now));
        return;
      }
      once('a', 0, () => this.flash('a'));
      once('b', 450, () => this.flash('b'));
      once('hub', 1500, () => { this.flash('hub'); this.waves.push(now); });
      once('out', 3700, () => this.flash('out'));
    }

    flash(key) {
      const el = this.nodes[key];
      el.classList.add('is-active');
      setTimeout(() => el.classList.remove('is-active'), 900);
    }

    drawWires(elapsed, still) {
      const { a, b, hub, out } = this.rects;
      const time = still ? -1 : (elapsed - BUILD_MS * 0.7) % CYCLE_MS;
      const wire = (from, to, startAt, duration) => {
        const p0 = [from.x + from.w, from.y + from.h / 2];
        const p3 = [to.x, to.y + to.h / 2];
        const pull = Math.max(46, Math.abs(p3[0] - p0[0]) * 0.55);
        const p1 = [p0[0] + pull, p0[1]];
        const p2 = [p3[0] - pull, p3[1]];
        const { ctx } = this;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(...p0);
        ctx.bezierCurveTo(...p1, ...p2, ...p3);
        ctx.stroke();
        [p0, p3].forEach(([x, y]) => {
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, TAU);
          ctx.fill();
        });
        const progress = (time - startAt) / duration;
        if (progress <= 0 || progress >= 1) return;
        const t = easeInOut(progress);
        const u = 1 - t;
        const at = (i) => u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i];
        ctx.fillStyle = '#1c1210';
        ctx.beginPath();
        ctx.arc(at(0), at(1), 7, 0, TAU);
        ctx.fill();
        ctx.stroke();
      };
      wire(a, hub, 100, 1350);
      wire(b, hub, 550, 950);
      wire(hub, out, 2700, 1000);
    }
  }

  document.querySelectorAll('canvas[data-scene]').forEach((canvas) => new Scene(canvas));
})();
