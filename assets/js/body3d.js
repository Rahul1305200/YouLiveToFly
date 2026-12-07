/* You Live to Fly — the 3D figure in the body profile (custom-order.js).
   A dress-form figure drawn with plain WebGL (no library). It takes the
   customer's numbers (cm) and reshapes itself, and for each measurement it
   draws the tape in ink exactly where it goes, turning to the best view.

   window.YLTFBody3D.create(canvas, { cut }) -> {
     setCut(cut), setMeasurements(cm), focus(key|null), resetView(), resize(), destroy()
   }   (null when WebGL is not available)

   Units are centimetres; the figure stands on y = 0 facing +z. */
(() => {
  "use strict";
  /* the same file also runs as a worker that builds the skin off the main
     thread, so typing never stutters while the figure reshapes */
  const IN_WORKER = typeof window === "undefined" && typeof self !== "undefined";
  const SCRIPT_URL = !IN_WORKER && document.currentScript ? document.currentScript.src : null;

  const supported = () => {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl") || c.getContext("experimental-webgl")));
    } catch (e) {
      return false;
    }
  };

  /* ------------------------------------------------------------------------
     Small maths
     ------------------------------------------------------------------------ */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const TAU = Math.PI * 2;
  /* Ramanujan: perimeter of an ellipse with half-axes 1 and k */
  const perimeterUnit = (k) => { const h = ((1 - k) * (1 - k)) / ((1 + k) * (1 + k)); return Math.PI * (1 + k) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))); };
  const halfWidth = (girth, k) => girth / perimeterUnit(k);

  const mat4 = {
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    },
    lookAt(e, c, u) {
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
      let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx;
      l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
        -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
    },
    rotY(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    },
  };
  const rotYPoint = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };

  /* Catmull-Rom through a list of keys, sampled at a parameter */
  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  };
  /* keys: [{y, ...fields}] sorted by y descending; returns fields at y */
  const sampleKeys = (keys, y, fields) => {
    const n = keys.length;
    if (y >= keys[0].y) return Object.fromEntries(fields.map((f) => [f, keys[0][f]]));
    if (y <= keys[n - 1].y) return Object.fromEntries(fields.map((f) => [f, keys[n - 1][f]]));
    let i = 0;
    while (i < n - 2 && keys[i + 1].y > y) i += 1;
    const a = keys[Math.max(0, i - 1)], b = keys[i], c = keys[i + 1], d = keys[Math.min(n - 1, i + 2)];
    const t = (b.y - y) / (b.y - c.y);
    const out = {};
    fields.forEach((f) => { out[f] = cr(a[f], b[f], c[f], d[f], t); });
    return out;
  };
  /* resample keys finely, by y */
  const resample = (keys, step, fields) => {
    const out = [];
    const top = keys[0].y, bottom = keys[keys.length - 1].y;
    const n = Math.max(2, Math.ceil((top - bottom) / step));
    for (let i = 0; i <= n; i += 1) {
      const y = lerp(top, bottom, i / n);
      out.push({ y, ...sampleKeys(keys, y, fields) });
    }
    return out;
  };

  /* ------------------------------------------------------------------------
     The blocks: default measurements (cm) and shape character
     ------------------------------------------------------------------------ */
  const BLOCKS = {
    women: {
      m: { height: 168, neck: 34, shoulder: 39, chest: 88, underbust: 75, waist: 70, stomach: 80, hip: 96, bicep: 27, wrist: 15.5,
        thigh: 56, knee: 36, calf: 35, ankle: 22, sleeve: 58, inseam: 78, rise: 27,
        backwidth: 34, armhole: 41, napewaist: 40, tWaist: 72, lowhip: 96, outseam: 102, fwd: 0, arch: 0, depth: 1, bustK: 1, seatK: 1, belly: 0, sq: 0 },
      kg: 60, bust: 1, seat: 1, shoulderSlope: 3.2, headH: 22.5, headW: 14.6, headD: 18.6, foot: 23,
    },
    men: {
      m: { height: 180, neck: 39, shoulder: 46, chest: 100, underbust: 92, waist: 84, stomach: 90, hip: 98, bicep: 32, wrist: 17.5,
        thigh: 58, knee: 39, calf: 38, ankle: 24, sleeve: 63, inseam: 82, rise: 28,
        backwidth: 40, armhole: 47, napewaist: 45, tWaist: 85, lowhip: 98, outseam: 110, fwd: 0, arch: 0, depth: 1, bustK: 1, seatK: 1, belly: 0, sq: 0 },
      kg: 77, bust: 0, seat: 0.55, shoulderSlope: 2.4, headH: 23.5, headW: 15.6, headD: 19.6, foot: 26.5,
    },
    unisex: {
      m: { height: 174, neck: 36.5, shoulder: 42.5, chest: 94, underbust: 84, waist: 77, stomach: 85, hip: 97, bicep: 29.5, wrist: 16.5,
        thigh: 57, knee: 37.5, calf: 36.5, ankle: 23, sleeve: 60.5, inseam: 80, rise: 27.5,
        backwidth: 37, armhole: 44, napewaist: 42.5, tWaist: 78.5, lowhip: 97, outseam: 106, fwd: 0, arch: 0, depth: 1, bustK: 1, seatK: 1, belly: 0, sq: 0 },
      kg: 68, flat: 1, bust: 0.45, seat: 0.8, shoulderSlope: 2.8, headH: 23, headW: 15.1, headD: 19.1, foot: 24.8,
    },
  };
  /* sensible ranges, so odd input never breaks the figure */
  const RANGE = {
    height: [140, 210], neck: [26, 52], shoulder: [32, 56], chest: [70, 150], underbust: [60, 140], waist: [52, 150], stomach: [58, 160],
    hip: [70, 160], bicep: [20, 50], wrist: [12, 24], thigh: [40, 85], knee: [28, 60], calf: [26, 55], ankle: [17, 34],
    sleeve: [45, 80], inseam: [60, 100], rise: [20, 40],
    backwidth: [26, 56], armhole: [30, 70], napewaist: [32, 56], tWaist: [52, 150], lowhip: [70, 160], outseam: [80, 130],
    fwd: [0, 1], arch: [0, 1],   /* posture: shoulders forward, upright / arched */
    /* build: how a girth is carried (depth, bust, seat, belly, square shoulders) */
    depth: [0.8, 1.3], bustK: [0.5, 1.8], seatK: [0.5, 2], belly: [-1, 4], sq: [0, 1],
  };
  const STYLE_KEYS = ["fwd", "arch", "depth", "bustK", "seatK", "belly", "sq"];
  const BUILD_SHAPE = {
    slim: { depth: 0.88, bustK: 0.8, seatK: 0.75, belly: -0.8, sq: 0 },
    athletic: { depth: 0.95, bustK: 0.95, seatK: 1.2, belly: -1, sq: 1 },
    average: { depth: 1, bustK: 1, seatK: 1, belly: 0, sq: 0 },
    curvy: { depth: 1.05, bustK: 1.6, seatK: 1.8, belly: 0, sq: 0 },
    full: { depth: 1.15, bustK: 1.3, seatK: 1.4, belly: 4, sq: 0 },
  };
  const SHAPE_KEYS = Object.keys(RANGE);
  /* how a girth follows body mass (weight for height): the waist most, wrists least */
  const MASS_EXP = { neck: 0.6, shoulder: 0.3, chest: 0.9, underbust: 0.9, waist: 1.45, stomach: 1.6, hip: 1.0, bicep: 1.15, wrist: 0.4,
    thigh: 1.1, knee: 0.7, calf: 0.8, ankle: 0.45, backwidth: 0.35, armhole: 0.8, tWaist: 1.45, lowhip: 1.0 };
  const LENGTHS = ["height", "sleeve", "inseam", "rise", "napewaist", "outseam"];
  /* the build the customer picks shapes every number they have not given */
  const BUILD = {
    /* narrower all over, the waist most */
    slim: { all: 0.9, waist: 0.86, tWaist: 0.86, stomach: 0.84, hip: 0.9, lowhip: 0.9, thigh: 0.87, bicep: 0.86, calf: 0.9, neck: 0.94 },
    /* broad shoulders and back, strong arms and legs, a flat stomach */
    athletic: { shoulder: 1.08, backwidth: 1.1, chest: 1.06, bicep: 1.14, wrist: 1.04, thigh: 1.08, calf: 1.08, waist: 0.9, tWaist: 0.9, stomach: 0.86, hip: 0.97, neck: 1.05 },
    average: {},
    /* a fuller bust and hips, a defined waist */
    curvy: { chest: 1.1, underbust: 1.0, waist: 0.92, tWaist: 0.94, stomach: 0.96, hip: 1.15, lowhip: 1.15, thigh: 1.12, calf: 1.04 },
    /* fuller everywhere, the middle most */
    full: { all: 1.14, waist: 1.3, tWaist: 1.3, stomach: 1.34, hip: 1.16, lowhip: 1.16, chest: 1.14, underbust: 1.18, bicep: 1.2, thigh: 1.16, neck: 1.1 },
  };


  /* ------------------------------------------------------------------------
     The figure as numbers: every part as rings along a path
     ------------------------------------------------------------------------ */
  const AROUND = 36;      /* points around the torso */
  const AROUND_LIMB = 22;

  const layout = (m, block) => {
    const H = m.height;
    const crotch = clamp(m.inseam + 2, H * 0.43, H * 0.51);
    const above = (f) => crotch + (H - crotch) * f;   /* a fraction of the body above the crotch */
    const has = (k) => !!(m._has && m._has.has(k));
    /* the waist sits a rise above the crotch, or an outseam above the floor
       (waistband ~3 cm under the waist, hem ~4 cm off the floor); both given: between */
    const byRise = crotch + m.rise, byOutseam = m.outseam + 7;
    const waist = has("outseam") && has("rise") ? (byRise + byOutseam) / 2 : has("outseam") ? byOutseam : byRise;
    const waistY = clamp(waist, above(0.27), above(0.36));
    /* nape to waist runs down the curve of the back: about 80% of it is height */
    const neckBase = has("napewaist") ? clamp(waistY + m.napewaist * 0.8, above(0.58), above(0.7)) : above(0.645);
    const chin = above(0.745);
    return {
      H, crotch, waistY, neckBase, chin,
      shoulderY: neckBase - block.shoulderSlope * (1 - 0.45 * (m.sq || 0)),
      bustY: lerp(waistY, neckBase, 0.47),
      underbustY: lerp(waistY, neckBase, 0.3),
      armpitY: lerp(waistY, neckBase, 0.63),
      stomachY: waistY - 8,
      hipY: lerp(crotch, waistY, 0.42),
      kneeY: crotch * 0.6,
      calfY: crotch * 0.44,
      ankleY: crotch * 0.1,
    };
  };

  /* the torso and neck, top to bottom: y, half-width, half-depth, forward offset,
     bust and seat fullness (cm, added on the front / back) */
  const torsoKeys = (m, L, b) => {
    const D = m.depth || 1;                     /* build: deeper or flatter for the same girth */
    const k = (g, ratio) => halfWidth(g, ratio * D);
    const chestRx = k(m.chest, 0.66);
    const ubRx = k(m.underbust, 0.72);
    const waistRx = k(m.waist, 0.74);
    const stomRx = k(m.stomach, 0.78);
    const hipRx = k(hipGirth(m), 0.72);
    const pelvisRx = halfWidth(hipGirth(m), 0.72);   /* the legs meet this, so it never changes with build */
    const neckRx = halfWidth(m.neck, 0.92);
    const tWaistRx = k(m.tWaist, 0.75);
    const fwd = m.fwd || 0, arch = m.arch || 0, belly = m.belly || 0, sq = m.sq || 0;
    const sw = m.shoulder / 2;
    const bustFull = b.bust * clamp((m.chest - m.underbust) * 0.36, 0, 7.5) * (m.bustK || 1);
    const seat = b.seat * (m.seatK || 1);
    return [
      { y: L.chin + 5, rx: neckRx * 0.92, rz: neckRx * 0.9, z: -0.6, bust: 0, seat: 0, pinch: 0 },
      { y: L.chin, rx: neckRx * 0.95, rz: neckRx * 0.93, z: -0.4, bust: 0, seat: 0 },
      { y: L.neckBase + 2, rx: neckRx * 1.02, rz: neckRx * 0.95, z: -0.6, bust: 0, seat: 0 },
      { y: L.neckBase - 0.6, rx: neckRx * 1.7, rz: neckRx * 1.2, z: -0.5, bust: 0, seat: 0 },
      { y: L.neckBase - 2.4, rx: sw * (0.72 + 0.06 * sq), rz: chestRx * 0.46 * D, z: -0.4, bust: 0, seat: 0 },
      { y: L.shoulderY - 1.8, rx: sw * (0.93 + 0.05 * sq), rz: chestRx * 0.52 * D, z: -0.2, bust: 0, seat: 0 },
      { y: L.armpitY + 2, rx: Math.max(m.backwidth / 2, chestRx * 0.95) * (1 + 0.04 * sq), rz: chestRx * 0.58 * D, z: 0, bust: 0, seat: 0 },
      { y: L.bustY, rx: chestRx * 0.96, rz: chestRx * 0.64 * D, z: 0.4, bust: 0, seat: 0 },
      { y: L.underbustY, rx: ubRx * 0.98, rz: ubRx * 0.7 * D, z: 0.2, bust: 0, seat: 0 },
      { y: L.waistY, rx: waistRx, rz: waistRx * 0.74 * D, z: belly * 0.35, bust: 0, seat: 0 },
      { y: L.waistY - 3, rx: tWaistRx, rz: tWaistRx * 0.75 * D, z: 0.1 + belly * 0.7, bust: 0, seat: 0 },
      { y: L.stomachY, rx: stomRx * 0.98, rz: stomRx * 0.76 * D, z: 0.3 + belly, bust: 0, seat: seat * 1.2 },
      { y: L.hipY, rx: hipRx * 0.98, rz: hipRx * 0.7 * D, z: -0.6, bust: 0, seat: seat * 2.1 },
      /* the pelvis divides into the two legs: the ring pinches at front and back */
      { y: L.crotch + 5, rx: lerp(hipRx, pelvisRx, 0.5) * 0.975, rz: lerp(hipRx * D, pelvisRx, 0.5) * 0.64, z: -0.7, bust: 0, seat: seat * 1.0, pinch: 0.3 },
      /* the pelvis tucks inside the tops of the thighs, so the hip line runs on into the legs */
      { y: L.crotch + 1.5, rx: pelvisRx * 0.84, rz: pelvisRx * 0.5, z: -0.6, bust: 0, seat: 0, pinch: 0.85 },
      { y: L.crotch + PELVIS.dy, rx: pelvisRx * 0.72, rz: pelvisRx * 0.42, z: PELVIS.z, bust: 0, seat: 0, pinch: 1 },
    ].map((k) => {
      const key = { pinch: 0, ...k, bust: bustFull, by: L.bustY };
      /* posture, clear from the side:
         shoulders forward: head, neck and shoulders roll forward, upper back rounds;
         upright / arched: chest lifts forward, the small of the back curves in, the seat sits out */
      if (key.y > L.neckBase) key.z += fwd * 4.6 - arch * 1.2;
      else if (key.y >= L.shoulderY - 2) key.z += fwd * 3.4 - arch * 0.6;
      else if (key.y >= L.underbustY) { key.z += fwd * 1.4 + arch * 2.4; key.rz *= 1 + fwd * 0.05; }
      else if (key.y >= L.stomachY) key.z -= arch * 2.0;
      else if (key.y >= L.crotch + 4) key.z -= arch * 1.1;
      if (key.seat) key.seat *= 1 + arch * 0.8;
      return key;
    });
  };

  const hipGirth = (m) => (m._has && m._has.has("lowhip") ? Math.max(m.hip, m.lowhip) : m.hip);

  /* where the pelvis ends and each leg begins (a share of the hip half-width) */
  const PELVIS = { dy: -0.6, rx: 0.93, rz: 0.5, z: -0.6 };

  /* one ring of the torso, with the bust and seat added where they sit */
  const torsoPoint = (r, th, inflate = 0) => {
    const c = Math.cos(th), s = Math.sin(th);
    let x = (r.rx + inflate) * c;
    let z = r.z + (r.rz + inflate) * s;
    if (r.pinch > 0.001) {   /* toward the crotch: two lobes, one per leg */
      const p = clamp(r.pinch, 0, 1);
      const lobe = Math.sqrt(Math.max(0, 1 - ((Math.abs(x) - r.rx / 2) / (r.rx / 2 + inflate)) ** 2));
      const round = Math.abs(s);
      z = r.z + (r.rz + inflate) * Math.sign(s) * lerp(round, lobe, p);
    }
    /* bust: two rounded forms at the front, a gentle slope above and a
       soft round underside below, left and right of centre */
    if (r.bust > 0.01 && s > 0 && r.y != null) {
      const dy = r.y - r.by;
      const vert = dy > 0 ? Math.exp(-((dy / 7.5) ** 2)) : Math.exp(-(Math.abs(dy / 5.6) ** 2.6));   /* abs: a negative base to 2.6 is NaN */
      if (vert > 0.002) {
        const d1 = th - (Math.PI / 2 - 0.47), d2 = th - (Math.PI / 2 + 0.47);
        const bump = r.bust * vert * (Math.exp(-(d1 * d1) / 0.075) + Math.exp(-(d2 * d2) / 0.075));
        z += bump * s;
        x += bump * c * 0.4;
      }
    }
    /* seat: two soft forms at the back */
    if (r.seat > 0.01 && s < 0) {
      const d1 = th - (-Math.PI / 2 - 0.5), d2 = th - (-Math.PI / 2 + 0.5);
      const bump = r.seat * (Math.exp(-(d1 * d1) / 0.16) + Math.exp(-(d2 * d2) / 0.16));
      z -= bump * -s;
    }
    return [x, z];
  };

  /* the legs: a path from the hip to the ankle, with rings */
  const legKeys = (m, L, side) => {
    const hipRx = halfWidth(hipGirth(m), 0.72);
    const thighR = m.thigh / TAU;
    const ankleX = side * 4.6;
    const rx0 = hipRx * PELVIS.rx, rz0 = hipRx * PELVIS.rz;
    const lobeX = side * rx0 / 2;
    const at = (y, r, k = 0.94, z = 0) => ({ y, x: lerp(ankleX, lobeX, clamp((y - L.ankleY) / (L.crotch - 4 - L.ankleY), 0, 1) ** 0.8), r, k, z });
    return [
      /* the legs begin inside the pelvis; the smooth union blends them in */
      /* the top of the thigh is deep and sits back, carrying on from the seat */
      { y: L.crotch + 9, x: lobeX * 0.95, r: rx0 / 2 * 0.9, k: 1.3, z: -1.9 },
      { y: L.crotch + 3, x: lobeX, r: rx0 / 2 * 1.0, k: 1.28, z: -1.8 },
      { y: L.crotch + PELVIS.dy, x: lobeX, r: rx0 / 2 * 1.0, k: 1.24, z: -1.6 },
      { y: L.crotch - 4, x: lobeX * 0.99, r: rx0 / 2 * 0.985, k: 1.16, z: -1.2 },
      { y: L.crotch - 11, x: lobeX * 0.9, r: lerp(rx0 / 2, thighR, 0.55) * 0.98, k: 1.02, z: -0.7 },

      at(lerp(L.kneeY, L.crotch, 0.5), lerp(m.knee / TAU, thighR, 0.62), 0.96, -0.2),
      at(L.kneeY + 3, (m.knee / TAU) * 1.02, 0.98, 0.3),
      at(L.kneeY - 2, (m.knee / TAU) * 0.96, 0.98, 0.2),
      at(L.calfY, (m.calf / TAU) * 1.0, 0.96, -0.6),
      at(lerp(L.ankleY, L.calfY, 0.45), lerp(m.ankle / TAU, m.calf / TAU, 0.55), 0.94, -0.3),
      at(L.ankleY, m.ankle / TAU, 0.92, -0.2),
      at(L.ankleY - 3.5, (m.ankle / TAU) * 0.95, 0.9, -0.4),
    ];
  };

  /* the arms: a path from the shoulder joint out and down (A-pose) */
  const ARM_ANGLE = 0.2;   /* rad from vertical */
  const armFrame = (side) => {
    const dir = [side * Math.sin(ARM_ANGLE), -Math.cos(ARM_ANGLE), 0];
    const out = [side * Math.cos(ARM_ANGLE), Math.sin(ARM_ANGLE), 0];   /* away from the body, square to the arm */
    return { dir, out, front: [0, 0, 1] };
  };
  const armRoot = (m, L, side) => [side * (m.shoulder / 2 - 3.1), L.shoulderY - 5.4, -0.4 + (m.fwd || 0) * 3.2 - (m.arch || 0) * 0.8];
  const armKeys = (m) => {
    const b = (m.bicep / TAU) * 0.93, w = (m.wrist / TAU) * 0.95;
    /* the top of the arm is a dome: the deltoid over the joint */
    const given = m._has && m._has.has("armhole");
    const R = given ? clamp((m.armhole / TAU) * 0.92, b * 1.1, b * 1.8) : b * 1.38, len = m.sleeve - 2;
    const dome = [0.08, 0.45, 0.72, 0.9, 1].map((k) => {
      const d = R * (1 - Math.sqrt(1 - k * k));   /* how far down from the top of the dome */
      return { t: (d - R) / len, rs: R * k, rf: R * 0.94 * k };
    });
    return [   /* t along the sleeve length, side radius, front radius */
      ...dome,
      { t: 0.07, rs: b * 1.36, rf: b * 1.2 },
      { t: 0.24, rs: b * 1.04, rf: b * 1.0 },
      { t: 0.42, rs: b * 0.84, rf: b * 0.86 },
      { t: 0.5, rs: b * 0.8, rf: b * 0.84 },
      { t: 0.62, rs: lerp(w, b, 0.72), rf: lerp(w, b, 0.62) },
      { t: 0.86, rs: lerp(w, b, 0.3), rf: lerp(w, b, 0.2) },
      { t: 1.0, rs: w * 1.04, rf: w * 0.82 },
      /* the hand: flat, turned to the thigh */
      { t: 1.06, rs: w * 0.62, rf: w * 1.25 },
      { t: 1.17, rs: w * 0.55, rf: w * 1.38 },
      { t: 1.26, rs: w * 0.45, rf: w * 1.12 },
      { t: 1.31, rs: w * 0.25, rf: w * 0.6 },
      { t: 1.325, rs: 0.05, rf: 0.05 },
    ];
  };
  const armPoint = (m, L, side, t) => {
    const root = armRoot(m, L, side);
    const f = armFrame(side);
    const len = m.sleeve - 2;
    /* a gentle bend at the elbow so the arm hangs, not sticks out */
    const bend = Math.max(0, t - 0.5) * 2.2;
    return [root[0] + f.dir[0] * len * t - side * bend, root[1] + f.dir[1] * len * t, root[2] + Math.max(0, t - 0.5) * 3.2];
  };

  /* ------------------------------------------------------------------------
     Meshes
     ------------------------------------------------------------------------ */
  const Mesh = () => ({ pos: [], idx: [], ao: [] });

  /* rings -> triangles; each ring is an array of [x,y,z]; closed around */
  const stitch = (mesh, rings, capTop, capBottom) => {
    const base = mesh.pos.length / 3;
    const n = rings[0].length;
    rings.forEach((ring) => ring.forEach((p) => mesh.pos.push(p[0], p[1], p[2])));
    for (let r = 0; r < rings.length - 1; r += 1) {
      for (let i = 0; i < n; i += 1) {
        const a = base + r * n + i, b = base + r * n + ((i + 1) % n);
        const c = base + (r + 1) * n + i, d = base + (r + 1) * n + ((i + 1) % n);
        mesh.idx.push(a, c, b, b, c, d);
      }
    }
    const cap = (ring, first) => {
      const cx = ring.reduce((s, p) => s + p[0], 0) / n, cy = ring.reduce((s, p) => s + p[1], 0) / n, cz = ring.reduce((s, p) => s + p[2], 0) / n;
      const ci = mesh.pos.length / 3;
      mesh.pos.push(cx, cy, cz);
      const off = first ? base : base + (rings.length - 1) * n;
      for (let i = 0; i < n; i += 1) {
        if (first) mesh.idx.push(ci, off + i, off + ((i + 1) % n));
        else mesh.idx.push(ci, off + ((i + 1) % n), off + i);
      }
    };
    if (capTop) cap(rings[0], true);
    if (capBottom) cap(rings[rings.length - 1], false);
  };

  const ellipsoid = (mesh, c, rx, ry, rz, lat = 22, lon = 32, shape) => {
    const rings = [];
    for (let i = 1; i < lat; i += 1) {
      const phi = Math.PI / 2 - (i / lat) * Math.PI;
      const ring = [];
      for (let j = 0; j < lon; j += 1) {
        const th = (j / lon) * TAU;
        let x = rx * Math.cos(phi) * Math.cos(th), y = ry * Math.sin(phi), z = rz * Math.cos(phi) * Math.sin(th);
        if (shape) [x, y, z] = shape(x, y, z, phi, th);
        ring.push([c[0] + x, c[1] + y, c[2] + z]);
      }
      rings.push(ring);
    }
    stitch(mesh, rings, true, true);
  };

  /* ------------------------------------------------------------------------
     One continuous skin. Every part (torso, legs, arms, hands, head, feet) is a
     distance field; they are joined with a smooth union, so shoulders, armpits,
     neck, hips and ankles blend the way a body does, with no seams. The field
     is meshed with surface nets. Rebuilt only when the numbers change.
     ------------------------------------------------------------------------ */
  const smin = (a, b, k) => { const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1); return lerp(b, a, h) - k * h * (1 - h); };
  const TORSO_FIELDS = ["rx", "rz", "z", "bust", "seat", "pinch", "by"];
  const LEG_FIELDS = ["x", "r", "k", "z"];
  const ANGLES = 96;

  /* the radius of an arm at t along it (smooth through the keys) */
  const armRadius = (keys, t) => {
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1].t < t) i += 1;
    const a = keys[i], b = keys[i + 1];
    const u = clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
    const kk = (j) => keys[clamp(j, 0, keys.length - 1)];
    return { rs: Math.max(0.05, cr(kk(i - 1).rs, a.rs, b.rs, kk(i + 2).rs, u)), rf: Math.max(0.05, cr(kk(i - 1).rf, a.rf, b.rf, kk(i + 2).rf, u)) };
  };

  const buildFigure = (m, block) => {
    const L = layout(m, block);
    const parts = {};
    const tk = torsoKeys(m, L, block);
    parts.torso = tk;
    parts.legs = { [-1]: legKeys(m, L, -1), [1]: legKeys(m, L, 1) };
    parts.arms = { [-1]: armKeys(m), [1]: armKeys(m) };
    const fwd = m.fwd || 0, arch = m.arch || 0;
    const hc = [0, L.H - block.headH / 2 - fwd * 2.2, 0.8 + fwd * 5.6 - arch * 1.6];
    const hw = block.headW / 2, hh = block.headH / 2, hd = block.headD / 2;
    const fl = block.foot;

    /* the grid the skin is found in */
    const cell = clamp(L.H / 132, 1.0, 1.55);
    const reach = Math.sin(ARM_ANGLE) * m.sleeve * 1.45 + m.shoulder / 2 + 10;
    const x0 = -reach, y0 = -1.5, z0 = -30;
    const nx = Math.ceil((2 * reach) / cell) + 1, ny = Math.ceil((L.H + 3) / cell) + 1, nz = Math.ceil((30 + fl + 12) / cell) + 1;
    const F = new Float32Array(nx * ny * nz).fill(1e3);
    const id = (i, j, k) => i + nx * (j + ny * k);

    /* write one part into a field over its box, joined with a smooth union */
    const apply = (b, blend, rowOf, dist, into = F) => {
      const i0 = Math.max(0, Math.floor((b[0] - x0) / cell)), i1 = Math.min(nx - 1, Math.ceil((b[1] - x0) / cell));
      const j0 = Math.max(0, Math.floor((b[2] - y0) / cell)), j1 = Math.min(ny - 1, Math.ceil((b[3] - y0) / cell));
      const k0 = Math.max(0, Math.floor((b[4] - z0) / cell)), k1 = Math.min(nz - 1, Math.ceil((b[5] - z0) / cell));
      for (let j = j0; j <= j1; j += 1) {
        const y = y0 + j * cell;
        const row = rowOf ? rowOf(y) : null;
        for (let k = k0; k <= k1; k += 1) {
          const z = z0 + k * cell;
          for (let i = i0; i <= i1; i += 1) {
            const d = dist(x0 + i * cell, y, z, row);
            const n = id(i, j, k);
            into[n] = blend ? smin(into[n], d, blend) : Math.min(into[n], d);
          }
        }
      }
    };

    /* torso and neck: a loft of rings, each with its bust, seat and pinch */
    const top = tk[0].y, bottom = tk[tk.length - 1].y;
    const torsoRow = (y) => {
      const yc = clamp(y, bottom, top);
      const r = { y: yc, ...sampleKeys(tk, yc, TORSO_FIELDS) };
      const R = new Float32Array(ANGLES + 1);
      for (let a = 0; a <= ANGLES; a += 1) {
        const [px, pz] = torsoPoint(r, (a / ANGLES) * TAU - Math.PI);
        R[a] = Math.hypot(px / r.rx, (pz - r.z) / r.rz);
      }
      return { r, R, cap: y > top ? y - top : y < bottom ? bottom - y : 0 };
    };
    let maxRx = 0, minZ = 0, maxZ = 0;
    tk.forEach((t) => { maxRx = Math.max(maxRx, t.rx + t.bust); minZ = Math.min(minZ, t.z - t.rz - t.seat * 2); maxZ = Math.max(maxZ, t.z + t.rz + t.bust * 2); });
    apply([-maxRx - 4, maxRx + 4, bottom - 4, top + 4, minZ - 4, maxZ + 4], 0, torsoRow, (x, y, z, row) => {
      const { r, R } = row;
      const qx = x / r.rx, qz = (z - r.z) / r.rz;
      const ang = Math.atan2(qz, qx);
      const f = ((ang + Math.PI) / TAU) * ANGLES;
      const a = Math.floor(f);
      const rho = lerp(R[a], R[Math.min(ANGLES, a + 1)], f - a);
      const d = (Math.hypot(qx, qz) - rho) * Math.min(r.rx, r.rz);
      return row.cap ? Math.max(d, row.cap) : d;
    });

    /* head: an egg, narrower at the jaw, joined to the neck */
    apply([-hw - 4, hw + 4, hc[1] - hh - 4, hc[1] + hh + 2, hc[2] - hd - 3, hc[2] + hd + 3], 2.2, null, (x, y, z) => {
      const ny_ = (y - hc[1]) / hh;
      const jaw = ny_ < 0 ? 1 - 0.17 * Math.min(1, -ny_) : 1;
      const q = Math.hypot(x / (hw * jaw), ny_, (z - hc[2] - (ny_ < -0.3 ? 0.5 : 0)) / (hd * (ny_ < 0 ? 1 - 0.07 * -ny_ : 1)));
      return (q - 1) * Math.min(hw, hh, hd);
    });

    /* legs, each with its foot: kept in their own field so the two legs never
       melt into each other, then blended softly into the hips as one */
    const G = new Float32Array(F.length).fill(1e3);
    let legBox = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9];
    [-1, 1].forEach((side) => {
      const keys = parts.legs[side];
      const lt = keys[0].y, lb = keys[keys.length - 1].y;
      const legRow = (y) => {
        const yc = clamp(y, lb, lt);
        return { ...sampleKeys(keys, yc, LEG_FIELDS), cap: y > lt ? y - lt : y < lb ? lb - y : 0 };
      };
      let mr = 0;
      keys.forEach((k) => { mr = Math.max(mr, k.r * Math.max(1, k.k)); });
      const xs = keys.map((k) => k.x);
      const lbx = [Math.min(...xs) - mr - 7, Math.max(...xs) + mr + 7, lb - 3, lt + 7, -mr - 8, mr + 8];
      legBox = [Math.min(legBox[0], lbx[0]), Math.max(legBox[1], lbx[1]), Math.min(legBox[2], lbx[2]), Math.max(legBox[3], lbx[3]), Math.min(legBox[4], lbx[4]), Math.max(legBox[5], lbx[5])];
      apply(lbx, 0, legRow, (x, y, z, row) => {
        const d = (Math.hypot((x - row.x) / row.r, (z - row.z) / (row.r * row.k)) - 1) * row.r * Math.min(1, row.k);
        return row.cap ? Math.max(d, row.cap) : d;
      }, G);
      /* foot: long, slim, lower at the toe */
      const ank = keys[keys.length - 2];
      const fc = [ank.x * 1.04, 2.7, fl * 0.28];
      legBox[4] = Math.min(legBox[4], fc[2] - fl / 2 - 3); legBox[5] = Math.max(legBox[5], fc[2] + fl / 2 + 3);
      apply([fc[0] - 7, fc[0] + 7, -1, 9, fc[2] - fl / 2 - 3, fc[2] + fl / 2 + 3], 1.2, null, (x, y, z) => {
        const toe = clamp((z - fc[2]) / (fl / 2), -1, 1);
        const w = 3.5 * (toe > 0 ? 1 - toe * 0.35 : 1 + toe * 0.12);
        const h = 2.8 * (y > fc[1] ? 1 - Math.max(0, toe) * 0.6 : 0.55);
        return (Math.hypot((x - fc[0]) / w, (y - fc[1]) / h, (z - fc[2]) / (fl / 2)) - 1) * Math.min(w, h);
      }, G);
    });
    /* the legs join the hips with a soft blend; elsewhere they stand apart */
    {
      const i0 = Math.max(0, Math.floor((legBox[0] - x0) / cell)), i1 = Math.min(nx - 1, Math.ceil((legBox[1] - x0) / cell));
      const j0 = Math.max(0, Math.floor((legBox[2] - y0) / cell)), j1 = Math.min(ny - 1, Math.ceil((legBox[3] - y0) / cell));
      const k0 = Math.max(0, Math.floor((legBox[4] - z0) / cell)), k1 = Math.min(nz - 1, Math.ceil((legBox[5] - z0) / cell));
      for (let k = k0; k <= k1; k += 1) for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
        const n = id(i, j, k);
        if (G[n] < 50) F[n] = smin(F[n], G[n], 6);
      }
    }

    /* arms and hands: along each arm's line, square to it */
    [-1, 1].forEach((side) => {
      const keys = parts.arms[side];
      const f = armFrame(side);
      const len = m.sleeve - 2;
      const tMin = keys[0].t, tMax = keys[keys.length - 1].t;
      const root = armRoot(m, L, side);
      const ends = [armPoint(m, L, side, tMin), armPoint(m, L, side, tMax)];
      let mr = 0;
      keys.forEach((k) => { mr = Math.max(mr, k.rs, k.rf); });
      const box = [Math.min(ends[0][0], ends[1][0]) - mr - 6, Math.max(ends[0][0], ends[1][0]) + mr + 6,
        Math.min(ends[0][1], ends[1][1]) - mr - 6, Math.max(ends[0][1], ends[1][1]) + mr + 6, -mr - 8, mr + 8];
      /* the arm's line and radii, sampled finely once */
      const N = 160;
      const T = new Float32Array((N + 1) * 5);
      for (let s2 = 0; s2 <= N; s2 += 1) {
        const t = lerp(tMin, tMax, s2 / N);
        const c = armPoint(m, L, side, t);
        const r = armRadius(keys, t);
        T.set([c[0], c[1], c[2], r.rs, r.rf], s2 * 5);
      }
      const span = (tMax - tMin) * len;
      apply(box, 2.6, null, (x, y, z) => {
        /* where along the arm this point is (straight line, then the table) */
        const t = ((x - root[0]) * f.dir[0] + (y - root[1]) * f.dir[1]) / len;
        const u = ((t - tMin) / (tMax - tMin)) * N;
        const uc = clamp(u, 0, N);
        const a = Math.min(N - 1, Math.floor(uc)), w = uc - a;
        const o = a * 5, o2 = o + 5;
        const cxp = lerp(T[o], T[o2], w), cyp = lerp(T[o + 1], T[o2 + 1], w), czp = lerp(T[o + 2], T[o2 + 2], w);
        const rs = lerp(T[o + 3], T[o2 + 3], w), rf = lerp(T[o + 4], T[o2 + 4], w);
        const lx = x - cxp, ly = y - cyp, lz = z - czp;
        const out = lx * f.out[0] + ly * f.out[1];
        const d = (Math.hypot(out / rs, lz / rf) - 1) * Math.min(rs, rf);
        const past = u < 0 ? (-u / N) * span : u > N ? ((u - N) / N) * span : 0;   /* beyond the shoulder or fingertip */
        return past > 0 ? Math.max(d, past) : d;
      });
    });

    /* surface nets: one vertex per cell the skin passes through */
    const mesh = Mesh();
    const cx = nx - 1, cy = ny - 1, cz = nz - 1;
    const vert = new Int32Array(cx * cy * cz).fill(-1);
    const cid = (i, j, k) => i + cx * (j + cy * k);
    const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const v = new Float64Array(8);
    for (let k = 0; k < cz; k += 1) {
      for (let j = 0; j < cy; j += 1) {
        for (let i = 0; i < cx; i += 1) {
          let mask = 0;
          for (let c = 0; c < 8; c += 1) {
            v[c] = F[id(i + C[c][0], j + C[c][1], k + C[c][2])];
            if (v[c] < 0) mask |= 1 << c;
          }
          if (mask === 0 || mask === 255) continue;
          let sx = 0, sy = 0, sz = 0, n = 0;
          for (const [a, b] of E) {
            if ((v[a] < 0) === (v[b] < 0)) continue;
            const t = v[a] / (v[a] - v[b]);
            sx += C[a][0] + t * (C[b][0] - C[a][0]);
            sy += C[a][1] + t * (C[b][1] - C[a][1]);
            sz += C[a][2] + t * (C[b][2] - C[a][2]);
            n += 1;
          }
          vert[cid(i, j, k)] = mesh.pos.length / 3;
          mesh.pos.push(x0 + (i + sx / n) * cell, y0 + (j + sy / n) * cell, z0 + (k + sz / n) * cell);
        }
      }
    }
    const quad = (a, b, c, d, flip) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (flip) mesh.idx.push(a, c, b, a, d, c); else mesh.idx.push(a, b, c, a, c, d);
    };
    /* one quad for every grid edge the skin crosses, from the four cells around it */
    for (let k = 0; k < nz; k += 1) {
      for (let j = 0; j < ny; j += 1) {
        for (let i = 0; i < nx; i += 1) {
          const inside = F[id(i, j, k)] < 0;
          if (i < cx && j > 0 && j < cy && k > 0 && k < cz && (F[id(i + 1, j, k)] < 0) !== inside) {
            quad(vert[cid(i, j - 1, k - 1)], vert[cid(i, j, k - 1)], vert[cid(i, j, k)], vert[cid(i, j - 1, k)], !inside);
          }
          if (j < cy && i > 0 && i < cx && k > 0 && k < cz && (F[id(i, j + 1, k)] < 0) !== inside) {
            quad(vert[cid(i - 1, j, k - 1)], vert[cid(i - 1, j, k)], vert[cid(i, j, k)], vert[cid(i, j, k - 1)], !inside);
          }
          if (k < cz && i > 0 && i < cx && j > 0 && j < cy && (F[id(i, j, k + 1)] < 0) !== inside) {
            quad(vert[cid(i - 1, j - 1, k)], vert[cid(i, j - 1, k)], vert[cid(i, j, k)], vert[cid(i - 1, j, k)], !inside);
          }
        }
      }
    }

    /* smooth the skin (Taubin: smooths without shrinking), so the grid it
       was found on leaves no ripples */
    {
      const nV = mesh.pos.length / 3;
      const nbr = Array.from({ length: nV }, () => new Set());
      for (let t = 0; t < mesh.idx.length; t += 3) {
        const a = mesh.idx[t], b = mesh.idx[t + 1], c = mesh.idx[t + 2];
        nbr[a].add(b); nbr[a].add(c); nbr[b].add(a); nbr[b].add(c); nbr[c].add(a); nbr[c].add(b);
      }
      const lists = nbr.map((n) => [...n]);
      const P = Float64Array.from(mesh.pos);
      const Q = new Float64Array(P.length);
      const pass = (f) => {
        for (let i = 0; i < nV; i += 1) {
          const l = lists[i];
          if (!l.length) { Q[i * 3] = P[i * 3]; Q[i * 3 + 1] = P[i * 3 + 1]; Q[i * 3 + 2] = P[i * 3 + 2]; continue; }
          let x = 0, y = 0, z = 0;
          for (const j of l) { x += P[j * 3]; y += P[j * 3 + 1]; z += P[j * 3 + 2]; }
          x /= l.length; y /= l.length; z /= l.length;
          Q[i * 3] = P[i * 3] + f * (x - P[i * 3]);
          Q[i * 3 + 1] = P[i * 3 + 1] + f * (y - P[i * 3 + 1]);
          Q[i * 3 + 2] = P[i * 3 + 2] + f * (z - P[i * 3 + 2]);
        }
        P.set(Q);
      };
      for (let it = 0; it < 6; it += 1) { pass(0.55); pass(-0.58); }
      mesh.pos = Array.from(P);
    }

    /* the plinth: a low stone disc the figure stands on */
    const plinthStart = mesh.pos.length / 3;
    const PR = clamp(m.hip * 0.27, 24, 34);
    const plinthRings = [[0, PR - 0.9], [-0.25, PR - 0.25], [-0.8, PR], [-2.6, PR], [-2.7, PR - 0.4]].map(([y, r]) =>
      Array.from({ length: 48 }, (_, i) => { const th = (i / 48) * TAU; return [r * Math.cos(th), y, r * 0.72 * Math.sin(th)]; }));
    stitch(mesh, plinthRings, true, true);
    parts.plinth = PR;

    /* an even matte finish; the plinth a shade deeper */
    for (let i = 0; i < mesh.pos.length / 3; i += 1) mesh.ao.push(i >= plinthStart ? 0.9 : 1);
    return { mesh, L, parts };
  };

  /* ------------------------------------------------------------------------
     The sculpted body: CC0 base meshes (Grab3D), shrunk for the web by
     tools-node/shrink-body.mjs into assets/models/body-<cut>.bin
     ------------------------------------------------------------------------ */
  const parseBase = (buf) => {
    const dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "YLTB") throw new Error("body3d: not a body file");
    const nV = dv.getUint32(8, true), nI = dv.getUint32(12, true);
    const min = [0, 1, 2].map((i) => dv.getFloat32(16 + i * 4, true));
    const size = [0, 1, 2].map((i) => dv.getFloat32(28 + i * 4, true));
    const q = new Uint16Array(buf, 40, nV * 3);
    const pos = new Float32Array(nV * 3);
    for (let i = 0; i < nV * 3; i += 1) pos[i] = min[i % 3] + (q[i] / 65535) * size[i % 3];
    let off = 40 + nV * 6;
    off += (4 - (off % 4)) % 4;
    const idx = nV > 65535 ? new Uint32Array(buf, off, nI) : new Uint16Array(buf, off, nI);
    return { pos, idx: Uint32Array.from(idx), H: size[1] };
  };

  const addPlinth = (mesh, m) => {
    const start = mesh.pos.length / 3;
    const PR = clamp(m.hip * 0.27, 24, 34);
    const rings = [[0, PR - 0.9], [-0.25, PR - 0.25], [-0.8, PR], [-2.6, PR], [-2.7, PR - 0.4]].map(([y, r]) =>
      Array.from({ length: 48 }, (_, i) => { const th = (i / 48) * TAU; return [r * Math.cos(th), y, r * 0.72 * Math.sin(th)]; }));
    stitch(mesh, rings, true, true);
    return { start, PR };
  };

  /* ------------------------------------------------------------------------
     Reading the sculpted body, once per model: which part every point belongs
     to (torso and head, each arm, each leg), where its landmarks are (crotch,
     armpit, chest, waist, hip, knee …) and its own girths there.
     ------------------------------------------------------------------------ */
  const TORSO = 0, ARM_L = 1, ARM_R = 2, LEG_L = 3, LEG_R = 4;   /* _L: the figure's right, on x < 0 */
  const hull2 = (pts) => {
    if (pts.length < 3) return { per: 0, hull: pts.slice() };
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i -= 1) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    const hull = lo.slice(0, -1).concat(up.slice(0, -1));
    let per = 0;
    for (let i = 0; i < hull.length; i += 1) { const a = hull[i], b = hull[(i + 1) % hull.length]; per += Math.hypot(a[0] - b[0], a[1] - b[1]); }
    return { per, hull };
  };
  /* a smooth curve through (y, value) keys; flat beyond the ends */
  const curve = (keys) => {
    const k = keys.slice().sort((a, b) => a[0] - b[0]);
    return (y) => {
      if (y <= k[0][0]) return k[0][1];
      if (y >= k[k.length - 1][0]) return k[k.length - 1][1];
      let i = 0;
      while (i < k.length - 2 && k[i + 1][0] < y) i += 1;
      const t = smooth(clamp((y - k[i][0]) / (k[i + 1][0] - k[i][0] || 1), 0, 1));
      return lerp(k[i][1], k[i + 1][1], t);
    };
  };
  const band = (y, a, b) => smooth(clamp((y - a) / (b - a || 1), 0, 1));
  const bump = (y, c, w) => Math.exp(-(((y - c) / w) ** 2));

  const slabsOf = (P, H, step = 1) => {
    const n = Math.ceil(H / step) + 3;
    const s = Array.from({ length: n }, () => []);
    for (let i = 0; i < P.length / 3; i += 1) s[clamp(Math.floor(P[i * 3 + 1] / step), 0, n - 1)].push(i);
    return { s, at: (y) => s[clamp(Math.floor(y / step), 0, n - 1)] || [] };
  };

  /* slice the surface at a height: the closed loops it cuts (torso, arms,
     legs, hands), each with its points, centre and size */
  const slicer = (P, idx) => {
    const nT = idx.length / 3;
    const buckets = new Map();
    for (let t = 0; t < nT; t += 1) {
      const ya = P[idx[t * 3] * 3 + 1], yb = P[idx[t * 3 + 1] * 3 + 1], yc = P[idx[t * 3 + 2] * 3 + 1];
      const lo = Math.floor(Math.min(ya, yb, yc)), hi = Math.floor(Math.max(ya, yb, yc));
      for (let s = lo; s <= hi; s += 1) { let b = buckets.get(s); if (!b) buckets.set(s, (b = [])); b.push(t); }
    }
    return (yIn) => {
      const y = yIn + 0.0137;   /* never exactly on a vertex */
      const tris = buckets.get(Math.floor(y)) || [];
      const pt = new Map(), parent = new Map();
      const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
      const edge = (a, b) => {
        const k = a < b ? a * 1e6 + b : b * 1e6 + a;
        if (!pt.has(k)) {
          const ya = P[a * 3 + 1], yb = P[b * 3 + 1], t = (y - ya) / (yb - ya);
          pt.set(k, [lerp(P[a * 3], P[b * 3], t), lerp(P[a * 3 + 2], P[b * 3 + 2], t)]);
          parent.set(k, k);
        }
        return k;
      };
      for (const t of tris) {
        const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
        const cut = [];
        for (let e = 0; e < 3; e += 1) {
          const a = v[e], b = v[(e + 1) % 3];
          if ((P[a * 3 + 1] - y) * (P[b * 3 + 1] - y) < 0) cut.push(edge(a, b));
        }
        if (cut.length === 2) { const ra = find(cut[0]), rb = find(cut[1]); if (ra !== rb) parent.set(ra, rb); }
      }
      /* heal: pieces of one loop split by small holes in the surface join up
         where their points nearly touch (closer than 1.1 cm) */
      const cell = new Map();
      for (const k of pt.keys()) {
        const [px, pz] = pt.get(k);
        const ci = Math.floor(px / 1.1), cj = Math.floor(pz / 1.1);
        for (let di = -1; di <= 1; di += 1) for (let dj = -1; dj <= 1; dj += 1) {
          const other = cell.get((ci + di) * 100003 + (cj + dj));
          if (!other) continue;
          for (const o of other) {
            const q = pt.get(o);
            if (Math.hypot(q[0] - px, q[1] - pz) < 1.1) { const ra = find(k), rb = find(o); if (ra !== rb) parent.set(ra, rb); }
          }
        }
        const id = ci * 100003 + cj;
        let c = cell.get(id);
        if (!c) cell.set(id, (c = []));
        c.push(k);
      }
      const groups = new Map();
      for (const k of pt.keys()) { const r = find(k); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(pt.get(k)); }
      return [...groups.values()].filter((g) => g.length >= 6).map((pts) => {
        let cx = 0, cz = 0, x0 = Infinity, x1 = -Infinity;
        pts.forEach((p) => { cx += p[0]; cz += p[1]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); });
        cx /= pts.length; cz /= pts.length;
        const h = hull2(pts);
        return { pts, cx, cz, x0, x1, per: h.per, hull: h.hull, r: h.per / TAU };
      });
    };
  };

  const analyzeBase = (base) => {
    const P = base.pos, H = base.H, n = P.length / 3;
    const slice = slicer(P, base.idx);
    const cache = new Map();
    const at = (y) => { const k = Math.round(y * 2) / 2; if (!cache.has(k)) cache.set(k, slice(k)); return cache.get(k); };

    /* crotch: the highest level where nothing spans the centre line (the legs have parted) */
    let crotch = 0.47 * H;
    for (let y = Math.floor(0.62 * H); y >= 0.3 * H; y -= 0.5) {
      const c = at(y);
      if (c.length && !c.some((g) => g.x0 < 0 && g.x1 > 0)) { crotch = y + 0.5; break; }
    }
    /* the loop of each part at a level */
    const classify = (y) => {
      const c = at(y);
      const out = [];
      if (y >= crotch) {
        let torso = null;
        c.forEach((g) => { if (g.x0 < 0 && g.x1 > 0 && (!torso || g.per > torso.per)) torso = g; });
        if (!torso) c.forEach((g) => { if (!torso || Math.abs(g.cx) < Math.abs(torso.cx)) torso = g; });
        const big = (g) => g.per > 10 && torso && (g.x1 < torso.x0 + 2 || g.x0 > torso.x1 - 2);
        c.forEach((g) => out.push([g, g === torso || !big(g) ? TORSO : g.cx < 0 ? ARM_L : ARM_R]));
      } else {
        for (const side of [-1, 1]) {
          const mine = c.filter((g) => side * g.cx > 0).sort((a, b) => Math.abs(a.cx) - Math.abs(b.cx));
          let leg = null;
          mine.forEach((g) => { if (!leg || (g.per > leg.per * 1.4 && Math.abs(g.cx) < Math.abs(leg.cx) + 6)) leg = leg || g; });
          leg = mine.reduce((best, g) => (!best || g.per > best.per ? g : best), null);
          mine.forEach((g) => out.push([g, g === leg ? (side < 0 ? LEG_L : LEG_R) : (side < 0 ? ARM_L : ARM_R)]));
        }
      }
      return out;
    };
    /* armpit: the highest level above the crotch where an arm loop stands apart */
    let armpit = crotch + 30;
    for (let y = Math.floor(0.86 * H); y > crotch; y -= 0.5) {
      if (classify(y).some(([, l]) => l === ARM_L) && classify(y).some(([, l]) => l === ARM_R)) { armpit = y; break; }
    }
    /* every point takes the part of the nearest loop at its level */
    const label = new Uint8Array(n);
    const levels = new Map();
    for (let i = 0; i < n; i += 1) {
      const y = P[i * 3 + 1], x = P[i * 3], z = P[i * 3 + 2];
      const k = clamp(Math.round(y * 2) / 2, 0.5, H - 0.5);
      if (!levels.has(k)) levels.set(k, classify(k));
      const parts = levels.get(k);
      let best = null, bd = Infinity, bg = null;
      for (const [g, l] of parts) {
        const d = Math.hypot(x - g.cx, z - g.cz) / Math.max(1, g.r);
        if (d < bd) { bd = d; best = l; bg = g; }
      }
      label[i] = best === null ? (y < crotch ? (x < 0 ? LEG_L : LEG_R) : TORSO) : best;
      /* a hand resting on the thigh or hip is still the hand: a point well outside
         the leg's or hips' own outline, out to the side, belongs to the arm */
      if (bg && (best === LEG_L || best === LEG_R || (best === TORSO && y < armpit - 12))) {
        if (bg.med === undefined) {
          const d = bg.pts.map((q) => Math.hypot(q[0] - bg.cx, q[1] - bg.cz)).sort((a, b) => a - b);
          bg.med = d[Math.floor(d.length / 2)];
        }
        const out = Math.hypot(x - bg.cx, z - bg.cz);
        if (out > bg.med * (best === TORSO ? 1.55 : 1.4) && Math.abs(x) > Math.abs(bg.cx) + bg.med * 0.8) label[i] = x < 0 ? ARM_L : ARM_R;
      }
      /* above the armpit the arm joins the shoulder: that is torso (the shoulder) */
      if ((label[i] === ARM_L || label[i] === ARM_R) && y > armpit) label[i] = TORSO;
    }
    /* the surface's own neighbours, for cleaning the labels and blending them */
    const nbr = Array.from({ length: n }, () => []);
    for (let t = 0; t < base.idx.length; t += 3) {
      const a = base.idx[t], b = base.idx[t + 1], c = base.idx[t + 2];
      nbr[a].push(b, c); nbr[b].push(a, c); nbr[c].push(a, b);
    }
    /* stray points (a flap of the shorts hem taken for a hand) take their neighbours' part */
    for (let pass = 0; pass < 4; pass += 1) {
      const next = label.slice();
      for (let i = 0; i < n; i += 1) {
        const cnt = [0, 0, 0, 0, 0];
        for (const j of nbr[i]) cnt[label[j]] += 1;
        let best = label[i];
        for (let k = 0; k < 5; k += 1) if (cnt[k] > cnt[best]) best = k;
        if (cnt[best] > nbr[i].length * 0.6) next[i] = best;
      }
      label.set(next);
    }
    /* islands: every part is one piece of surface. A patch cut off from its
       part (fingertips by the hip taken for torso) joins the part it touches,
       ring by ring from its edge */
    for (let round = 0; round < 40; round += 1) {
      const comp = new Int32Array(n).fill(-1);
      const sizes = [];
      for (let i = 0; i < n; i += 1) {
        if (comp[i] >= 0) continue;
        const id = sizes.length, stack = [i];
        comp[i] = id;
        let size = 0;
        while (stack.length) {
          const v = stack.pop();
          size += 1;
          for (const j of nbr[v]) if (comp[j] < 0 && label[j] === label[v]) { comp[j] = id; stack.push(j); }
        }
        sizes.push(size);
      }
      const biggest = [0, 0, 0, 0, 0], bigId = [-1, -1, -1, -1, -1];
      for (let i = 0; i < n; i += 1) { const s = sizes[comp[i]]; if (s > biggest[label[i]]) { biggest[label[i]] = s; bigId[label[i]] = comp[i]; } }
      let moved = 0;
      const next = label.slice();
      for (let i = 0; i < n; i += 1) {
        if (comp[i] === bigId[label[i]] || sizes[comp[i]] > 400) continue;   /* small patches only */
        const cnt = [0, 0, 0, 0, 0];
        for (const j of nbr[i]) if (label[j] !== label[i]) cnt[label[j]] += 1;
        let best = -1;
        for (let k = 0; k < 5; k += 1) if (cnt[k] && (best < 0 || cnt[k] > cnt[best])) best = k;
        if (best >= 0) { next[i] = best; moved += 1; }
      }
      label.set(next);
      if (!moved) break;
    }
    /* soft weights: each point belongs mostly to its part and a little to its
       neighbours' near a joint, so shoulders, hips and hands never tear */
    let W = new Float32Array(n * 5);
    for (let i = 0; i < n; i += 1) W[i * 5 + label[i]] = 1;
    for (let pass = 0; pass < 6; pass += 1) {
      const V = new Float32Array(n * 5);
      for (let i = 0; i < n; i += 1) {
        const l = nbr[i];
        for (let k = 0; k < 5; k += 1) {
          let sum = 0;
          for (const j of l) sum += W[j * 5 + k];
          V[i * 5 + k] = 0.5 * W[i * 5 + k] + (l.length ? (0.5 * sum) / l.length : 0.5 * W[i * 5 + k]);
        }
      }
      W = V;
    }
    const loopOf = (lab, y) => (classify(y).find(([, l]) => l === lab) || [null])[0];
    /* the core of a loop: points far beyond the typical radius (a hand on the hip) are left out */
    const core = (g) => {
      const d = g.pts.map((p) => Math.hypot(p[0] - g.cx, p[1] - g.cz)).sort((a, b) => a - b);
      const lim = d[Math.floor(d.length / 2)] * 1.7;
      return hull2(g.pts.filter((p) => Math.hypot(p[0] - g.cx, p[1] - g.cz) <= lim)).per;
    };
    const girth = (lab, y) => { const g = loopOf(lab, y); return g ? (lab === TORSO ? core(g) : g.per) : 0; };
    const pick = (lab, a, b, best) => {
      let by = a, bv = best === "min" ? Infinity : -Infinity;
      for (let y = Math.ceil(a); y <= b; y += 1) {
        const g = girth(lab, y);
        if (!g || g < 9) continue;   /* a stray fragment, not the part */
        if (best === "min" ? g < bv : g > bv) { bv = g; by = y; }
      }
      return by;
    };
    const neckY = pick(TORSO, armpit + 8, 0.95 * H, "min");
    /* the bust: the fullest level below where the arms join the body (so the tape never wraps an arm) */
    const chestY = pick(TORSO, armpit - 14, armpit - 2, "max");
    const waistY = pick(TORSO, crotch + 10, chestY - 10, "min");
    const hipY = pick(TORSO, crotch + 5, waistY - 5, "max");
    const kneeY = pick(LEG_L, 0.24 * H, 0.33 * H, "min");
    const calfY = pick(LEG_L, 0.14 * H, kneeY - 5, "max");
    const ankleY = pick(LEG_L, 0.04 * H, 0.11 * H, "min");
    let armLow = armpit;
    for (let y = armpit; y > 0.25 * H; y -= 1) { if (loopOf(ARM_L, y)) armLow = y; else if (y < crotch - 5) break; }
    const wristY = pick(ARM_L, armLow + 10, armLow + 0.4 * (armpit - armLow), "min");
    const bicepY = pick(ARM_L, armpit - 18, armpit - 3, "max");
    const shoulderY = armpit + (neckY - armpit) * 0.55;
    const top = loopOf(TORSO, shoulderY);
    const shoulder = top ? (top.x1 - top.x0) * 0.9 : 0.24 * H;
    /* the centre of a part at a level (nearest level that has it) */
    const centreOf = (lab) => {
      const memo = new Map();
      return (y) => {
        const k = Math.round(y);
        if (memo.has(k)) return memo.get(k);
        let v = null;
        for (let d = 0; d < 40 && !v; d += 1) { const g = loopOf(lab, k - d) || loopOf(lab, k + d); if (g) v = [g.cx, g.cz]; }
        v = v || [0, 0];
        memo.set(k, v);
        return v;
      };
    };
    const armC = { [ARM_L]: centreOf(ARM_L), [ARM_R]: centreOf(ARM_R) };
    const legC = { [LEG_L]: centreOf(LEG_L), [LEG_R]: centreOf(LEG_R) };
    const torsoZ = centreOf(TORSO);
    /* the torso's plain outline level by level: half its width, how far it
       reaches forward and back from its centre (the loop's core, so a hand or
       a hem lip barely counts), smoothed over a few centimetres */
    const rawR = new Map();
    for (let y = Math.floor(crotch) - 4; y <= Math.ceil(H); y += 1) {
      const g = loopOf(TORSO, y);
      if (!g) continue;
      const d = g.pts.map((p) => Math.hypot(p[0] - g.cx, p[1] - g.cz)).sort((u, v) => u - v);
      const lim = d[Math.floor(d.length / 2)] * 1.5;
      let rx = 0, zf = -Infinity, zb = Infinity;
      for (const p of g.pts) {
        if (Math.hypot(p[0] - g.cx, p[1] - g.cz) > lim) continue;
        rx = Math.max(rx, Math.abs(p[0])); zf = Math.max(zf, p[1]); zb = Math.min(zb, p[1]);
      }
      if (rx > 2 && zf - zb > 4) rawR.set(y, [rx, zf, zb]);
    }
    /* a level whose loop caught a hand or a hem flap stands out from the levels
       around it: it is left out and its neighbours fill in */
    const med = (arr) => { const v = arr.slice().sort((u, w) => u - w); return v[Math.floor(v.length / 2)]; };
    const odd = [];
    for (const [y, v] of rawR) {
      const near = [];
      for (let d = -7; d <= 7; d += 1) { const u = rawR.get(y + d); if (u && d) near.push(u); }
      if (near.length < 4) continue;
      const m = [0, 1, 2].map((c) => med(near.map((u) => u[c])));
      if (v[0] > m[0] * 1.18 || v[0] < m[0] * 0.82 || Math.abs(v[1] - m[1]) > 2.5 || Math.abs(v[2] - m[2]) > 2.5) odd.push(y);
    }
    odd.forEach((y) => rawR.delete(y));
    const torsoRmemo = new Map();
    const torsoR = (yIn) => {
      const k = Math.round(yIn);
      if (torsoRmemo.has(k)) return torsoRmemo.get(k);
      const s = [0, 0, 0];
      let w = 0;
      for (let reach = 4; reach <= 16 && !w; reach += 6) {
        for (let d = -reach; d <= reach; d += 1) {
          const v = rawR.get(k + d);
          if (!v) continue;
          const ww = Math.exp(-((d / (reach * 0.6)) ** 2));
          s[0] += v[0] * ww; s[1] += v[1] * ww; s[2] += v[2] * ww; w += ww;
        }
      }
      const [rx, zf, zb] = w ? s.map((v) => v / w) : [12, 10, -10];
      const cz = (zf + zb) / 2;
      const out = [rx, zf - cz, cz - zb, cz];
      torsoRmemo.set(k, out);
      return out;
    };
    const wrist = armC[ARM_L](wristY);
    const sleeve = Math.hypot(-shoulder / 2 - wrist[0], shoulderY - wristY);
    return {
      label, W, H, crotch, armpit, neckY, chestY, waistY, hipY, kneeY, calfY, ankleY, wristY, bicepY, shoulderY, shoulder, sleeve,
      armC, legC, torsoZ, torsoR,
      g: {
        neck: girth(TORSO, neckY), chest: girth(TORSO, chestY), underbust: girth(TORSO, chestY - 9), waist: girth(TORSO, waistY),
        tWaist: girth(TORSO, waistY - 3), stomach: girth(TORSO, waistY - 8), hip: girth(TORSO, hipY),
        backwidth: top ? (top.x1 - top.x0) * 0.78 : 0.2 * H,
        thigh: girth(LEG_L, crotch - 5), knee: girth(LEG_L, kneeY), calf: girth(LEG_L, calfY), ankle: girth(LEG_L, ankleY),
        bicep: girth(ARM_L, bicepY), wrist: girth(ARM_L, wristY),
      },
    };
  };

  /* ------------------------------------------------------------------------
     Fitting the sculpted body to the customer: height and leg length move the
     levels; every girth scales its own region (torso, each arm, each leg);
     shoulders widen; build and posture shape the depth. Smooth between.
     ------------------------------------------------------------------------ */
  const fromBase = (base, m, block) => {
    const A = base.a || (base.a = analyzeBase(base));
    const L = layout(m, block);
    const P = base.pos, n = P.length / 3;
    const out = new Float32Array(P.length);
    const ratio = (t, b) => clamp(b > 0 ? t / b : 1, 0.6, 1.7);

    /* levels: the floor, crotch, waist, neck and crown land where the numbers say */
    const neckBase0 = A.neckY - 2;
    const yAnch = [[0, 0], [A.crotch, L.crotch], [A.waistY, L.waistY], [neckBase0, L.neckBase], [A.H, L.H]];
    const ymap = (y) => {
      for (let i = 0; i < yAnch.length - 1; i += 1) {
        const [a0, b0] = yAnch[i], [a1, b1] = yAnch[i + 1];
        if (y <= a1 || i === yAnch.length - 2) return b0 + ((y - a0) / (a1 - a0)) * (b1 - b0);
      }
      return y;
    };

    /* torso girths: the customer's number over the model's own, level by level */
    const fNeck = ratio(m.neck, A.g.neck), fChest = ratio(m.chest, A.g.chest), fUb = ratio(m.underbust, A.g.underbust);
    const fWaist = ratio(m.waist, A.g.waist), fStom = ratio(m.stomach, A.g.stomach), fHip = ratio(hipGirth(m), A.g.hip);
    const fSh = ratio(m.shoulder, A.shoulder);
    const fBack = ratio(m.backwidth, A.g.backwidth);
    const fTw = ratio(m.tWaist, A.g.tWaist);
    const fArmhole = ratio(m.armhole, A.g.bicep * 1.42);   /* an armhole runs about 1.4 times the bicep */
    const torsoF = curve([[A.H, 1], [A.neckY + 7, 1], [A.neckY, fNeck], [A.shoulderY, lerp(fNeck, fChest, 0.6)], [A.chestY, fChest],
      [A.chestY - 9, fUb], [A.waistY, fWaist], [A.waistY - 3, fTw], [A.waistY - 8, fStom], [A.hipY, fHip], [A.crotch, fHip]]);
    /* spread: average a curve over a span of the body, so a change never steps */
    const spread = (fn, span) => (y) => {
      let s = 0;
      for (let k = -3; k <= 3; k += 1) s += fn(y + (k / 3) * span);
      return s / 7;
    };
    const torsoFs = spread(torsoF, 9);
    const D = Math.sqrt(m.depth || 1);
    const bustK = m.bustK || 1, seatK = m.seatK || 1, belly = m.belly || 0;
    /* legs */
    const fThigh = ratio(m.thigh, A.g.thigh), fKnee = ratio(m.knee, A.g.knee), fCalf = ratio(m.calf, A.g.calf), fAnkle = ratio(m.ankle, A.g.ankle);
    const legF = curve([[A.crotch, lerp(fHip, fThigh, 0.35)], [A.crotch - 12, fThigh], [A.kneeY, fKnee], [A.calfY, fCalf], [A.ankleY, fAnkle], [0, lerp(1, fAnkle, 0.5)]]);
    /* arms */
    const fBicep = ratio(m.bicep, A.g.bicep), fWrist = ratio(m.wrist, A.g.wrist);
    const armF = curve([[A.armpit + 4, lerp(fArmhole, fBicep, 0.4)], [A.bicepY, fBicep], [A.wristY, fWrist], [A.wristY - 12, lerp(1, fWrist, 0.6)]]);
    const fLen = ratio(m.sleeve, block.m.sleeve * (A.H / block.m.height));   /* the model's own arm: typical for its height */
    const armDx = (m.shoulder - A.shoulder) / 2;
    const fwd = m.fwd || 0, arch = m.arch || 0;
    const rootY = ymap(A.armpit);

    /* each part's move, for a point at x, y, z */
    /* the torso grows by the change in its plain outline: a point moves as far
       as the outline does in its direction, so a body gets bigger or smaller
       while a hem, a crease or a navel keeps its own size */
    const moveTorso = (x, y, z) => {
      const f = torsoFs(y);
      const sh = band(y, A.armpit - 4, A.shoulderY) * (1 - band(y, A.shoulderY + 1, A.neckY));
      /* across the back at the armpit: back width; up at the shoulder line: shoulder width */
      const bw = bump(y, A.armpit + 2, 4);
      const fx = lerp(lerp(f, fBack, bw * 0.7), fSh, sh) / D, fz = f * D;
      const [rx, rf, rb, cz] = A.torsoR(y);
      const oz = z - cz;
      /* where the plain outline is, in this point's direction */
      const e = Math.max(0.35, Math.hypot(x / rx, oz / (oz > 0 ? rf : rb)));
      const ex = x / e, ez = oz / e;
      let kz = fz;
      const flat = block.flat || 0;   /* unisex: no bust or seat shaping */
      if (oz > 0) {
        const fr = clamp(oz / rf, 0, 1);   /* how far forward this point sits (0 at the side, 1 at the front) */
        kz *= (1 + (bustK - 1) * 0.5 * bump(y, A.chestY, 8) * block.bust + belly * 0.035 * bump(y, A.waistY - 8, 16) * (0.5 + 0.5 * fr)) * (1 - 0.42 * flat * bump(y, A.chestY + 1, 8));
      } else {
        kz *= (1 + (seatK - 1) * 0.4 * bump(y, A.hipY, 11) * (0.45 + 0.55 * block.seat)) * (1 - 0.22 * flat * bump(y, A.hipY, 10));
      }
      return [x + (fx - 1) * ex, ymap(y), cz + oz + (kz - 1) * ez];
    };
    const moveLeg = (lab, x, y, z) => {
      const c = A.legC[lab](y);
      const f = legF(y);
      const cx = c[0] * lerp(1, fHip, band(y, A.ankleY, A.crotch));
      return [cx + (x - c[0]) * f, ymap(y), c[1] + (z - c[1]) * f];
    };
    const moveArm = (lab, x, y, z) => {
      const side = lab === ARM_L ? -1 : 1;
      const hand = y < A.wristY - 1;
      const c = A.armC[lab](hand ? A.wristY : y);   /* the hand follows the wrist, unbent */
      const r = A.armC[lab](A.armpit);
      const f = hand ? lerp(1, armF(A.wristY), 0.4) : armF(y);
      /* the arm hangs from the shoulder; its length scales from the root */
      const cx = r[0] + (c[0] - r[0]) * fLen + side * armDx;
      return [cx + (x - c[0]) * f, rootY - (A.armpit - y) * fLen, c[1] + (z - c[1]) * f];
    };

    for (let i = 0; i < n; i += 1) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      let X = 0, Y = 0, Z = 0, wsum = 0, armW = 0;
      for (let k = 0; k < 5; k += 1) {
        const w = A.W[i * 5 + k];
        if (w < 0.004) continue;
        const q = k === TORSO ? moveTorso(x, y, z) : k === LEG_L || k === LEG_R ? moveLeg(k, x, y, z) : moveArm(k, x, y, z);
        X += q[0] * w; Y += q[1] * w; Z += q[2] * w; wsum += w;
        if (k === ARM_L || k === ARM_R) armW += w;
      }
      X /= wsum; Y /= wsum; Z /= wsum;
      /* posture, from the side: forward rolls the head, neck and shoulders;
         upright lifts the chest and curves the small of the back */
      const up = band(Y, L.underbustY, L.neckBase + 6);
      Z += fwd * (1.2 * up + 3.4 * band(Y, L.shoulderY - 4, L.H - 10) + 2.2 * (armW / wsum));
      Z += arch * (2.2 * bump(Y, L.bustY, 9) - 1.8 * bump(Y, L.waistY - 2, 8) - 1.2 * band(Y, L.H - 26, L.H));
      out[i * 3] = X; out[i * 3 + 1] = Y; out[i * 3 + 2] = Z;
    }

    /* the levels the guides and views use, where they now really are */
    const LL = { ...L, bustY: ymap(A.chestY), underbustY: ymap(A.chestY - 9), stomachY: ymap(A.waistY - 8), hipY: ymap(A.hipY),
      armpitY: rootY, shoulderY: ymap(A.shoulderY), kneeY: ymap(A.kneeY), calfY: ymap(A.calfY), ankleY: ymap(A.ankleY),
      wristY: rootY - (A.armpit - A.wristY) * fLen, bicepY: rootY - (A.armpit - A.bicepY) * fLen };

    const mesh = Mesh();
    mesh.pos = Array.from(out);
    mesh.idx = Array.from(base.idx);
    const { start, PR } = addPlinth(mesh, m);
    for (let i = 0; i < mesh.pos.length / 3; i += 1) mesh.ao.push(i >= start ? 0.9 : 1);
    const parts = { torso: torsoKeys(m, LL, block), legs: { [-1]: legKeys(m, LL, -1), [1]: legKeys(m, LL, 1) }, arms: { [-1]: armKeys(m), [1]: armKeys(m) }, plinth: PR };
    return { mesh, L: LL, parts, real: { pos: out, label: A.label, n } };
  };

  /* ------------------------------------------------------------------------
     Tape on the sculpted body: every guide is read off the fitted skin
     ------------------------------------------------------------------------ */
  const realGuide = (key, fig, m) => {
    const { L } = fig;
    const R = fig.real;
    const P = R.pos;
    if (!R.slabs) R.slabs = slabsOf(P, L.H + 4);
    const near = (lab, y, w = 0.7) => {
      const ids = [];
      for (let d = -1; d <= 1; d += 1) for (const i of R.slabs.at(y + d)) if ((lab === null || R.label[i] === lab) && Math.abs(P[i * 3 + 1] - y) <= w) ids.push(i);
      return ids;
    };
    /* a closed tape round a part at a level, just off the skin */
    const ringAt = (lab, y, lift = 0.6) => {
      let ids = near(lab, y);
      if (ids.length < 3) return null;
      if (lab === TORSO) {   /* a hand resting on the hip is not part of the girth */
        let mx = 0, mz = 0;
        ids.forEach((i) => { mx += P[i * 3]; mz += P[i * 3 + 2]; });
        mx /= ids.length; mz /= ids.length;
        const d = ids.map((i) => Math.hypot(P[i * 3] - mx, P[i * 3 + 2] - mz)).sort((a, b) => a - b);
        const lim = d[Math.floor(d.length / 2)] * 1.7;
        ids = ids.filter((i) => Math.hypot(P[i * 3] - mx, P[i * 3 + 2] - mz) <= lim);
      }
      const { hull } = hull2(ids.map((i) => [P[i * 3], P[i * 3 + 2]]));
      let cx = 0, cz = 0;
      hull.forEach((h) => { cx += h[0]; cz += h[1]; });
      cx /= hull.length; cz /= hull.length;
      const pts = [];
      for (let i = 0; i < hull.length; i += 1) {
        const a = hull[i], b = hull[(i + 1) % hull.length];
        const steps = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 1.5));
        for (let s = 0; s < steps; s += 1) {
          const px = lerp(a[0], b[0], s / steps), pz = lerp(a[1], b[1], s / steps);
          const d = Math.hypot(px - cx, pz - cz) || 1;
          pts.push([px + ((px - cx) / d) * lift, y, pz + ((pz - cz) / d) * lift]);
        }
      }
      return tube(pts, true);
    };
    /* an open tape down or across the skin: at each level, the point that `best` prefers */
    const lineDown = (lab, y0, y1, best, xFilter) => {
      const pts = [];
      const steps = Math.max(4, Math.ceil(Math.abs(y0 - y1) / 1.5));
      for (let s = 0; s <= steps; s += 1) {
        const y = lerp(y0, y1, s / steps);
        const ids = near(lab, y, 0.9).filter((i) => !xFilter || xFilter(P[i * 3]));
        if (!ids.length) continue;
        let b = ids[0];
        for (const i of ids) if (best(i, b)) b = i;
        pts.push([P[b * 3], y, P[b * 3 + 2]]);
      }
      return pts;
    };
    const X = (i) => P[i * 3], Z = (i) => P[i * 3 + 2];
    const off = (pts, dx, dz) => pts.map((p) => [p[0] + dx, p[1], p[2] + dz]);
    /* a tape lies smooth along the skin: average out the jumps between surface points */
    const smoothPath = (pts) => {
      let p = pts.map((q) => q.slice());
      for (let pass = 0; pass < 4; pass += 1) {
        p = p.map((q, i) => {
          if (i === 0 || i === p.length - 1) return q;
          const a = p[i - 1], b = p[i + 1];
          return [(a[0] + 2 * q[0] + b[0]) / 4, q[1], (a[2] + 2 * q[2] + b[2]) / 4];
        });
      }
      return p;
    };
    const ends = (pts) => (pts.length > 1 ? withEnds(smoothPath(pts)) : null);
    switch (key) {
      case "neck": return ringAt(TORSO, L.neckBase + 1.5);
      case "chest": return ringAt(TORSO, L.bustY);
      case "underbust": return ringAt(TORSO, L.underbustY);
      case "waist": return ringAt(TORSO, L.waistY);
      case "tWaist": return ringAt(TORSO, L.waistY - 3);
      case "stomach": return ringAt(TORSO, L.stomachY);
      case "hip": return ringAt(TORSO, L.hipY);
      case "lowhip": return ringAt(TORSO, Math.max(L.crotch + 3, L.waistY - 23));
      case "thigh": return ringAt(LEG_L, L.crotch - 5);
      case "knee": return ringAt(LEG_L, L.kneeY);
      case "calf": return ringAt(LEG_L, L.calfY);
      case "ankle": return ringAt(LEG_L, L.ankleY);
      case "bicep": return ringAt(ARM_L, L.bicepY);
      case "wrist": return ringAt(ARM_L, L.wristY);
      case "napewaist": return ends(off(lineDown(TORSO, L.neckBase + 1, L.waistY, (i, b) => Z(i) < Z(b), (x) => Math.abs(x) < 2), 0, -0.6));
      case "length": {
        const hem = clamp(L.neckBase - clamp(m.length || 0, 0, 200), 3, L.neckBase - 20);
        const top = off(lineDown(TORSO, L.neckBase + 1, Math.max(hem, L.crotch + 2), (i, b) => Z(i) < Z(b), (x) => Math.abs(x) < 2), 0, -0.6);
        if (hem < L.crotch + 2 && top.length) { const last = top[top.length - 1]; top.push([last[0], hem, last[2]]); }
        return ends(top);
      }
      case "sleeve": return ends(off(lineDown(ARM_L, L.armpitY + 2, L.wristY, (i, b) => X(i) < X(b)), -0.6, 0));
      case "inseam": return ends(off(lineDown(LEG_L, L.crotch - 1.5, L.ankleY, (i, b) => X(i) > X(b)), 0.6, 0));
      case "outseam": {
        const top = lineDown(TORSO, L.waistY - 3, L.crotch, (i, b) => X(i) < X(b), (x) => x < 0);
        const leg = lineDown(LEG_L, L.crotch - 1, L.ankleY, (i, b) => X(i) < X(b));
        return ends(off([...top, ...leg], -0.6, 0));
      }
      case "rise": return ends(off(lineDown(TORSO, L.waistY - 3, L.crotch, (i, b) => X(i) < X(b), (x) => x < 0), -0.6, 0));
      case "shoulder":
      case "backwidth": {
        const y = key === "shoulder" ? L.shoulderY : L.armpitY + 1.5;
        const half = key === "shoulder" ? m.shoulder / 2 : m.backwidth / 2;
        const pts = [];
        for (let s = 0; s <= 30; s += 1) {
          const x = lerp(-half, half, s / 30);
          const ids = near(TORSO, y, 1.6).filter((i) => Math.abs(X(i) - x) < 1.4);
          if (!ids.length) continue;
          let b = ids[0];
          for (const i of ids) if (Z(i) < Z(b)) b = i;
          pts.push([x, y, Z(b) - 0.6]);
        }
        return ends(pts);
      }
      case "armhole": {
        const ids = near(ARM_L, L.armpitY, 1.2);
        if (!ids.length) return null;
        let cx = 0, cz = 0;
        ids.forEach((i) => { cx += X(i); cz += Z(i); });
        cx /= ids.length; cz /= ids.length;
        const r = m.armhole / TAU;
        const pts = Array.from({ length: 48 }, (_, j) => { const th = (j / 48) * TAU; return [cx + 0.8, L.armpitY + 2 + Math.sin(th) * r * 1.05, cz + Math.cos(th) * r * 0.95]; });
        return tube(pts, true);
      }
      default: return null;
    }
  };

  /* where an arm or a leg of the fitted body is, for the camera */
  const realArmAt = (fig, t) => {
    const { L } = fig, R = fig.real, P = R.pos;
    if (!R.slabs) R.slabs = slabsOf(P, L.H + 4);
    const y = lerp(L.armpitY, L.wristY, clamp(t, 0, 1.2));
    let sx = 0, sz = 0, k = 0;
    for (const i of R.slabs.at(y)) if (R.label[i] === ARM_L) { sx += P[i * 3]; sz += P[i * 3 + 2]; k += 1; }
    return k ? [sx / k, y, sz / k] : [-(L.H * 0.12), y, 0];
  };
  const realLegX = (fig, y) => {
    const R = fig.real, P = R.pos;
    if (!R.slabs) R.slabs = slabsOf(P, fig.L.H + 4);
    let sx = 0, k = 0;
    for (const i of R.slabs.at(y)) if (R.label[i] === LEG_L) { sx += P[i * 3]; k += 1; }
    return k ? sx / k : -8;
  };

  /* smooth normals from the triangles */
  const normals = (pos, idx) => {
    const n = new Float32Array(pos.length);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    return n;
  };

  /* ------------------------------------------------------------------------
     The tape guides
     ------------------------------------------------------------------------ */
  const GUIDE_R = 0.42;

  /* a tube along a polyline; s runs 0..1 along it (for the draw-on) */
  const tube = (pts, closed, radius = GUIDE_R) => {
    const out = { pos: [], nrm: [], s: [], idx: [] };
    const n = pts.length;
    const seg = 10;
    let total = 0;
    const lens = [0];
    for (let i = 1; i < n; i += 1) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]); lens.push(total); }
    if (closed) total += Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1], pts[0][2] - pts[n - 1][2]);
    let prevN = null;
    const count = closed ? n + 1 : n;
    for (let i = 0; i < count; i += 1) {
      const p = pts[i % n];
      const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const tl = Math.hypot(...t) || 1; t = t.map((v) => v / tl);
      let u;
      if (prevN) {   /* carry the last frame along: the tube never twists */
        const d = prevN[0] * t[0] + prevN[1] * t[1] + prevN[2] * t[2];
        u = [prevN[0] - t[0] * d, prevN[1] - t[1] * d, prevN[2] - t[2] * d];
      } else {
        const ref = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        u = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]];
      }
      const ul = Math.hypot(...u) || 1; u = u.map((x) => x / ul);
      const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      prevN = u;
      const sParam = (i === n ? total : lens[i % n]) / (total || 1);
      for (let j = 0; j < seg; j += 1) {
        const th = (j / seg) * TAU;
        const nx = u[0] * Math.cos(th) + v[0] * Math.sin(th), ny = u[1] * Math.cos(th) + v[1] * Math.sin(th), nz = u[2] * Math.cos(th) + v[2] * Math.sin(th);
        out.pos.push(p[0] + nx * radius, p[1] + ny * radius, p[2] + nz * radius);
        out.nrm.push(nx, ny, nz);
        out.s.push(sParam);
      }
    }
    for (let i = 0; i < count - 1; i += 1) {
      for (let j = 0; j < seg; j += 1) {
        const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = (i + 1) * seg + j, d = (i + 1) * seg + ((j + 1) % seg);
        out.idx.push(a, c, b, b, c, d);
      }
    }
    out.path = pts;
    out.closed = closed;
    return out;
  };
  /* small round ends on a length, so it reads as "from here to here" */
  const dot = (out, p, s, r = 0.8) => {
    const base = out.pos.length / 3;
    const lat = 8, lon = 12;
    for (let i = 0; i <= lat; i += 1) {
      const phi = Math.PI / 2 - (i / lat) * Math.PI;
      for (let j = 0; j < lon; j += 1) {
        const th = (j / lon) * TAU;
        const nx = Math.cos(phi) * Math.cos(th), ny = Math.sin(phi), nz = Math.cos(phi) * Math.sin(th);
        out.pos.push(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r);
        out.nrm.push(nx, ny, nz);
        out.s.push(s);
      }
    }
    for (let i = 0; i < lat; i += 1) {
      for (let j = 0; j < lon; j += 1) {
        const a = base + i * lon + j, b = base + i * lon + ((j + 1) % lon), c = base + (i + 1) * lon + j, d = base + (i + 1) * lon + ((j + 1) % lon);
        out.idx.push(a, c, b, b, c, d);
      }
    }
  };
  const merge = (list) => {
    const out = { pos: [], nrm: [], s: [], idx: [] };
    list.forEach((g) => {
      const base = out.pos.length / 3;
      out.pos.push(...g.pos); out.nrm.push(...g.nrm); out.s.push(...g.s);
      g.idx.forEach((i) => out.idx.push(i + base));
    });
    return out;
  };
  const withEnds = (pts) => {
    const g = tube(pts, false);
    dot(g, pts[0], 0);
    dot(g, pts[pts.length - 1], 1);
    return g;
  };

  /* where each measurement goes, from the figure as it is now */
  const guideFor = (key, fig, m, block) => {
    if (fig.real && key !== "height") {
      const g = realGuide(key, fig, m);
      if (g) return g;
    }
    const { L, parts } = fig;
    const tFields = ["rx", "rz", "z", "bust", "seat", "pinch", "by"];
    const torsoAt = (y) => ({ y, ...sampleKeys(parts.torso, y, tFields) });
    const ringAt = (y, inflate = 0.85) => {
      const r = torsoAt(y);
      const pts = [];
      for (let i = 0; i < 64; i += 1) {
        const th = (i / 64) * TAU;
        const [x, z] = torsoPoint(r, th, inflate);
        pts.push([x, y, z]);
      }
      return pts;
    };
    const back = (y, x = 0, inflate = 0.5) => {
      const r = torsoAt(y);
      /* the back surface: solve for the angle at this x on the back */
      const c = clamp(x / (r.rx + inflate), -0.999, 0.999);
      const th = -Math.acos(c);
      const [px, pz] = torsoPoint(r, th, inflate);
      return [px, y, pz];
    };
    const side = -1;   /* the figure's right: legs and arms are shown on this side */
    const legAt = (y, inflate = 0.8) => {
      const k = sampleKeys(parts.legs[side], y, ["x", "r", "k", "z"]);
      return Array.from({ length: 48 }, (_, i) => {
        const th = (i / 48) * TAU;
        return [k.x + (k.r + inflate) * Math.cos(th), y, k.z + (k.r + inflate) * k.k * Math.sin(th)];
      });
    };
    const legEdge = (y, dir, inflate = 0.5) => {   /* dir: +1 outer, -1 inner */
      const k = sampleKeys(parts.legs[side], y, ["x", "r", "k", "z"]);
      return [k.x + side * dir * (k.r + inflate), y, k.z];
    };
    const armKeysNow = parts.arms[side];
    const armRadiusAt = (t) => {
      let i = 0;
      while (i < armKeysNow.length - 2 && armKeysNow[i + 1].t < t) i += 1;
      const a = armKeysNow[i], b = armKeysNow[i + 1];
      const u = clamp((t - a.t) / (b.t - a.t), 0, 1);
      return { rs: lerp(a.rs, b.rs, u), rf: lerp(a.rf, b.rf, u) };
    };
    const armRing = (t, inflate = 0.8, scale = 1) => {
      const c = armPoint(m, L, side, t);
      const f = armFrame(side);
      const r = armRadiusAt(t);
      return Array.from({ length: 48 }, (_, j) => {
        const th = (j / 48) * TAU;
        const co = Math.cos(th) * (r.rs * scale + inflate), si = Math.sin(th) * (r.rf * scale + inflate);
        return [c[0] + f.out[0] * co, c[1] + f.out[1] * co, c[2] + si];
      });
    };
    const samples = (a, b, n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(lerp(a, b, i / n), i / n));

    switch (key) {
      case "neck": return tube(ringAt(L.neckBase + 1.2, 0.5), true);
      case "chest": return tube(ringAt(L.bustY), true);
      case "underbust": return tube(ringAt(L.underbustY), true);
      case "waist": return tube(ringAt(L.waistY), true);
      case "stomach": return tube(ringAt(L.stomachY), true);
      case "hip": return tube(ringAt(L.hipY), true);
      case "tWaist": return tube(ringAt(L.waistY - 3), true);
      case "lowhip": return tube(ringAt(Math.max(L.crotch + 4, L.waistY - 23)), true);
      case "thigh": return tube(legAt(L.crotch - 3), true);
      case "knee": return tube(legAt(L.kneeY), true);
      case "calf": return tube(legAt(L.calfY), true);
      case "ankle": return tube(legAt(L.ankleY + 1), true);
      case "bicep": return tube(armRing(0.25), true);
      case "wrist": return tube(armRing(0.97), true);
      case "armhole": {
        /* a tilted loop around the arm's root, through the armpit */
        const c = armPoint(m, L, side, 0.03);
        const r = armRadiusAt(0.03);
        const pts = Array.from({ length: 56 }, (_, j) => {
          const th = (j / 56) * TAU;
          const ry = (r.rs + 1.2) * 1.05, rz = r.rf + 1.1;
          return [c[0] + side * -0.6 + Math.cos(th) * 0.9, c[1] + Math.sin(th) * ry - 0.5, c[2] + Math.cos(th) * rz];
        });
        return tube(pts, true);
      }
      case "shoulder": {
        const sw = m.shoulder / 2;
        return withEnds(samples(-sw, sw, 40, (x) => {
          const y = L.shoulderY - 1.2 + Math.abs(x) / sw * -1.6 + (1 - Math.abs(x) / sw) * 1.4;
          return back(y, x * 0.96, 0.6);
        }));
      }
      case "backwidth": {
        const y = L.armpitY + 1.5;
        const r = torsoAt(y);
        const w = Math.min(r.rx * 0.86, m.shoulder / 2 - 3);
        return withEnds(samples(-w, w, 36, (x) => back(y, x, 0.55)));
      }
      case "napewaist": return withEnds(samples(L.neckBase + 1, L.waistY, 40, (y) => back(y, 0, 0.55)));
      case "length": {
        const hem = clamp(L.neckBase - clamp(m.length || 0, 0, 200), 3, L.neckBase - 20);
        const seatZ = back(L.hipY, 0, 0.55)[2];
        return withEnds(samples(L.neckBase + 1, hem, 60, (y) => {
          if (y > L.hipY) return back(y, 0, 0.55);
          return [0, y, seatZ];   /* below the seat the hem falls straight, like cloth */
        }));
      }
      case "sleeve": {
        const f = armFrame(side);
        return withEnds(samples(0.0, 1.0, 40, (t) => {
          const c = armPoint(m, L, side, t);
          const r = armRadiusAt(t);
          return [c[0] + f.out[0] * (r.rs + 0.6), c[1] + f.out[1] * (r.rs + 0.6), c[2]];
        }));
      }
      case "inseam": return withEnds(samples(L.crotch - 2.5, L.ankleY, 40, (y) => legEdge(y, -1)));
      case "outseam": {
        const top = samples(L.waistY - 3, L.crotch + 6, 12, (y) => { const r = torsoAt(y); const [x, z] = torsoPoint(r, Math.PI, 0.55); return [x, y, z]; });
        const leg = samples(L.crotch + 4, L.ankleY, 40, (y) => legEdge(y, 1));
        return withEnds([...top, ...leg]);
      }
      case "rise": {
        return withEnds(samples(L.waistY - 3, L.crotch, 24, (y) => { const r = torsoAt(y); const [x, z] = torsoPoint(r, Math.PI, 0.55); return [x, y, z]; }));
      }
      case "height": {
        const x = -(m.shoulder / 2 + 16);
        const line = tube([[x, 0, 0], [x, L.H, 0]], false, 0.28);
        const tick = (y) => tube([[x - 4, y, 0], [x + 4, y, 0]], false, 0.28);
        const t1 = tick(0.3), t2 = tick(L.H);
        t1.s = t1.s.map(() => 0); t2.s = t2.s.map(() => 1);
        const all = merge([line, t1, t2]);
        all.path = [[x, 0, 0], [x, L.H * 0.5, 0], [x, L.H, 0]];
        all.closed = false;
        return all;
      }
      default: return null;
    }
  };

  /* the best view for each measurement: yaw, the point to look at, how much to show (cm) */
  const viewFor = (key, fig, m) => {
    const { L } = fig;
    const side = -1;
    const arm = (t) => (fig.real ? realArmAt(fig, t) : armPoint(m, L, side, t));
    const leg = (y) => [fig.real ? realLegX(fig, y) : sampleKeys(fig.parts.legs[side], y, ["x"]).x, y, 0];
    const FRONT = 0, BACK = Math.PI, THREE = 0.62, SIDE = Math.PI / 2;
    const v = {
      neck: [FRONT, [0, L.neckBase + 2, 0], 34],
      chest: [FRONT, [0, L.bustY, 0], 62], underbust: [FRONT, [0, L.underbustY, 0], 62], waist: [FRONT, [0, L.waistY, 0], 62],
      stomach: [FRONT, [0, L.stomachY, 0], 62], hip: [THREE * 0.5, [0, L.hipY, 0], 66], tWaist: [FRONT, [0, L.waistY - 3, 0], 62],
      lowhip: [THREE * 0.5, [0, L.waistY - 20, 0], 66],
      shoulder: [BACK, [0, L.shoulderY, 0], 58], backwidth: [BACK, [0, L.armpitY, 0], 58],
      napewaist: [BACK, [0, (L.neckBase + L.waistY) / 2, 0], 66],
      length: [BACK + 0.35, [0, (L.neckBase + clamp(L.neckBase - (m.length || 100), 3, L.neckBase)) / 2, 0], Math.max(80, (m.length || 100) + 26)],
      armhole: [THREE, arm(0.02), 40], sleeve: [THREE, arm(0.5), Math.max(70, m.sleeve + 16)], bicep: [THREE, arm(0.25), 40], wrist: [THREE, arm(0.97), 34],
      thigh: [THREE * 0.6, leg(L.crotch - 4), 46], knee: [THREE * 0.6, leg(L.kneeY), 42], calf: [THREE * 0.6, leg(L.calfY), 42], ankle: [THREE * 0.6, leg(L.ankleY + 3), 36],
      inseam: [0.28, leg(L.crotch * 0.5), L.crotch + 20], outseam: [THREE, leg((L.waistY + L.ankleY) / 2), L.waistY + 16],
      rise: [SIDE * 0.85, [0, (L.waistY + L.crotch) / 2, 0], 52],
      height: [0.25, [-(m.shoulder / 4), L.H / 2, 0], L.H * 1.12],
      build: [0.6, [0, L.H * 0.5, 0], L.H * 1.14],
      posture: [Math.PI / 2, [0, L.H * 0.5, 0], L.H * 1.14],
    }[key];
    return v ? { yaw: v[0], at: v[1], show: v[2] } : null;
  };

  /* ------------------------------------------------------------------------
     WebGL
     ------------------------------------------------------------------------ */
  const VS_BODY = `
    attribute vec3 aPos; attribute vec3 aNrm; attribute float aAo;
    uniform mat4 uProj, uView, uModel;
    varying vec3 vN; varying vec3 vW; varying float vAo;
    void main() {
      vec4 w = uModel * vec4(aPos, 1.0);
      vW = w.xyz; vN = mat3(uModel) * aNrm; vAo = aAo;
      gl_Position = uProj * uView * w;
    }`;
  const FS_BODY = `
    precision mediump float;
    varying vec3 vN; varying vec3 vW; varying float vAo;
    uniform vec3 uEye; uniform vec3 uBase; uniform float uDim;
    void main() {
      vec3 n = normalize(vN);
      vec3 v = normalize(uEye - vW);
      if (dot(n, v) < 0.0) n = -n;
      vec3 key = normalize(vec3(-0.5, 0.8, 0.58));
      vec3 fill = normalize(vec3(0.85, 0.15, 0.45));
      vec3 back = normalize(vec3(0.55, 0.35, -0.75));
      float k = pow(max((dot(n, key) + 0.3) / 1.3, 0.0), 1.35);     /* wrapped: soft falloff, like plaster */
      float f = max(dot(n, fill), 0.0);
      float hemi = 0.5 + 0.5 * n.y;
      float edge = pow(1.0 - max(dot(n, v), 0.0), 3.0);
      float rim = edge * (0.35 + 0.65 * max(dot(n, back), 0.0));
      vec3 h = normalize(key + v);
      float sheen = pow(max(dot(n, h), 0.0), 42.0) * 0.07;
      vec3 c = uBase * (0.6 + 0.32 * k + 0.06 * f + 0.06 * hemi) * vAo;   /* soft and even: form, not shadow */
      c += vec3(1.0, 0.985, 0.96) * rim * 0.12 + vec3(sheen * 0.6);
      c = mix(c, vec3(0.92, 0.92, 0.91), uDim);
      gl_FragColor = vec4(pow(c, vec3(1.0 / 1.06)), 1.0);
    }`;
  const VS_GUIDE = `
    attribute vec3 aPos; attribute vec3 aNrm; attribute float aS;
    uniform mat4 uProj, uView, uModel;
    varying vec3 vN; varying float vS;
    void main() {
      vN = mat3(uModel) * aNrm; vS = aS;
      gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
      gl_Position.z -= 0.0006 * gl_Position.w;   /* sit just in front of the skin */
    }`;
  const FS_GUIDE = `
    precision mediump float;
    varying vec3 vN; varying float vS;
    uniform float uProgress;
    void main() {
      if (vS > uProgress + 0.0001) discard;
      vec3 n = normalize(vN);
      float l = 0.55 + 0.45 * max(dot(n, normalize(vec3(-0.4, 0.7, 0.6))), 0.0);
      gl_FragColor = vec4(vec3(0.078) * l + vec3(0.03), 1.0);
    }`;
  const VS_SHADOW = `
    attribute vec2 aXZ; uniform mat4 uProj, uView, uModel; uniform vec2 uSize; varying vec2 vUv;
    void main() { vUv = aXZ; gl_Position = uProj * uView * uModel * vec4(aXZ.x * uSize.x, 0.06, aXZ.y * uSize.y + 3.0, 1.0); }`;
  const FS_SHADOW = `
    precision mediump float; varying vec2 vUv;
    void main() { float d = length(vUv); float a = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(0.12, 0.1, 0.08, a * a * 0.3); }`;

  const create = (canvas, options = {}) => {
    if (!canvas || !supported()) return null;
    const gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: false })
      || canvas.getContext("experimental-webgl", { antialias: true, alpha: true });
    if (!gl) return null;
    const uint = gl.getExtension("OES_element_index_uint");
    const IDX = uint ? Uint32Array : Uint16Array;
    const IDX_T = uint ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const program = (vs, fs) => {
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("body3d: shader");
      const loc = (n) => gl.getUniformLocation(p, n);
      const att = (n) => gl.getAttribLocation(p, n);
      return { p, loc, att };
    };
    let P, G, S;
    try {
      P = program(VS_BODY, FS_BODY);
      G = program(VS_GUIDE, FS_GUIDE);
      S = program(VS_SHADOW, FS_SHADOW);
    } catch (e) {
      return null;
    }
    const buf = () => gl.createBuffer();
    const body = { pos: buf(), nrm: buf(), ao: buf(), idx: buf(), count: 0 };
    const guide = { pos: buf(), nrm: buf(), s: buf(), idx: buf(), count: 0 };
    const shadow = buf();
    gl.bindBuffer(gl.ARRAY_BUFFER, shadow);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    /* state ------------------------------------------------------------- */
    let cut = BLOCKS[options.cut] ? options.cut : "women";
    let block = BLOCKS[cut];
    const goal = { ...block.m };            /* the numbers we are heading to */
    const cur = { ...block.m };             /* the numbers drawn now */
    let extra = {};                         /* length (garment) and others that only move guides */
    let fig = null;
    let focusKey = null;
    let guideProgress = 1;
    let guideStart = 0;
    let dirtyGeo = true;

    const view = { yaw: 0, ty: 0, tx: 0, tz: 0, dist: 400 };
    const target = { yaw: 0, ty: 0, tx: 0, tz: 0, dist: 400 };
    let userYaw = 0;           /* where the customer turned it */
    let spin = 0;              /* inertia */
    let dragging = false;
    let lastInput = performance.now();
    let raf = 0;
    let visible = true;
    let width = 1, height = 1;
    const FOV = (24 * Math.PI) / 180;

    const fitDistance = (show) => {
      const aspect = width / height;
      const byH = (show / 2) / Math.tan(FOV / 2);
      const byW = (show * 0.5 / 2) / (Math.tan(FOV / 2) * aspect);   /* the figure is about half as wide as it is tall */
      return Math.max(byH, byW);
    };

    /* zoom: 1 = the chosen view; up to 2 = out to the whole figure; down to 0.5 = closer */
    let zoom = 1;
    const zoomed = (at, show) => {
      const H = cur.height;
      const out = clamp(zoom - 1, 0, 1);
      return { at: [lerp(at[0], 0, out), lerp(at[1], H * 0.5, out), lerp(at[2], 0, out)], show: lerp(show, H * 1.14, out) * Math.min(1, zoom) };
    };
    const aimAt = () => {
      const H = cur.height;
      let yaw = 0, at = [0, H * 0.5, 0], show = H * 1.14;
      if (focusKey && fig) {
        const v = viewFor(focusKey, fig, { ...cur, ...extra });
        if (v) { yaw = v.yaw; at = v.at; show = v.show; }
      }
      ({ at, show } = zoomed(at, show));
      target.yaw = yaw;
      const w = rotYPoint(at, yaw + userYaw);
      target.tx = w[0]; target.ty = w[1]; target.tz = w[2];
      target.dist = fitDistance(show);
    };

    const upload = (b, data, type = gl.ARRAY_BUFFER) => { gl.bindBuffer(type, b); gl.bufferData(type, data, gl.DYNAMIC_DRAW); };

    const show = (pos, idx, nrm, ao, L, parts, real) => {
      fig = { mesh: { pos }, L, parts, real: real || null };
      upload(body.pos, pos);
      upload(body.nrm, nrm);
      upload(body.ao, ao);
      upload(body.idx, idx, gl.ELEMENT_ARRAY_BUFFER);
      body.count = idx.length;
      rebuildGuide();
    };
    /* build here and now (the first figure, tests) */
    let seq = 0;
    /* the sculpted bodies load once; until then the drawn figure stands in */
    const bases = {};
    const baseName = (c) => (c === "men" ? "men" : "women");   /* unisex: the woman's body, made neutral */
    const baseOf = () => bases[baseName(cut)] || null;
    const loadBase = (c) => {
      const name = baseName(c);
      if (bases[name] !== undefined || !SCRIPT_URL) return;
      bases[name] = null;
      /* the model carries this script's version (?v=…), so a new deploy never meets an old copy */
      const url = new URL(`../models/body-${name}.bin`, SCRIPT_URL);
      url.search = new URL(SCRIPT_URL).search;
      fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((buf) => { bases[name] = parseBase(buf); dirtyGeo = true; kick(); })
        .catch(() => { delete bases[name]; });
    };
    const rebuildNow = () => {
      seq += 1;   /* an older build still on the worker must not land on top of this one */
      loadBase(cut);
      const f = baseOf() ? fromBase(baseOf(), cur, block) : buildFigure(cur, block);
      const pos = new Float32Array(f.mesh.pos);
      const idx = new IDX(f.mesh.idx);
      show(pos, idx, normals(pos, idx), new Float32Array(f.mesh.ao), f.L, f.parts, f.real);
    };
    /* later changes: built on the worker; only the latest answer is shown */
    let worker = null;
    try { worker = SCRIPT_URL && "Worker" in window ? new Worker(SCRIPT_URL) : null; } catch (e) { worker = null; }
    if (worker) {
      worker.onmessage = (e) => {
        const d = e.data;
        if (d.seq !== seq) return;
        show(d.pos, uint ? d.idx : new Uint16Array(d.idx), d.nrm, d.ao, d.L, d.parts);
        aimAt();
        kick();
      };
      worker.onerror = () => { worker = null; };
    }
    const rebuild = () => {
      if (!worker || !fig || baseOf()) return rebuildNow();   /* fitting the sculpted body is quick: no worker needed */
      loadBase(cut);
      seq += 1;
      const m = {};
      for (const k of SHAPE_KEYS) m[k] = cur[k];
      m._has = [...cur._has];
      worker.postMessage({ m, cut, seq });
    };
    const mul = (a, b) => {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    };
    const project = (m, p) => {
      const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
      const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
      const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
      if (w <= 0) return null;
      return [((x / w) * 0.5 + 0.5) * width, (1 - ((y / w) * 0.5 + 0.5)) * height];
    };
    let labelFn = null;
    let guidePath = null;
    let guideClosed = false;
    const rebuildGuide = () => {
      guide.count = 0;
      guidePath = null;
      if (!focusKey || !fig) return;
      const g = guideFor(focusKey, fig, { ...cur, ...extra }, block);
      if (!g) return;
      guidePath = g.path || null;
      guideClosed = !!g.closed;
      upload(guide.pos, new Float32Array(g.pos));
      upload(guide.nrm, new Float32Array(g.nrm));
      upload(guide.s, new Float32Array(g.s));
      upload(guide.idx, new IDX(g.idx), gl.ELEMENT_ARRAY_BUFFER);
      guide.count = g.idx.length;
    };

    /* size ---------------------------------------------------------------- */
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      width = Math.max(1, r.width); height = Math.max(1, r.height);
      const w = Math.round(width * dpr), h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      aimAt();
      Object.assign(view, { tx: target.tx, ty: target.ty, tz: target.tz, dist: target.dist, yaw: view.yaw });
      kick();
    };

    /* draw ---------------------------------------------------------------- */
    const attrib = (prog, name, b, size) => {
      const a = prog.att(name);
      if (a < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, size, gl.FLOAT, false, 0, 0);
    };
    const draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!fig) return;
      const proj = mat4.perspective(FOV, width / height, 10, 4000);
      const eye = [view.tx, view.ty, view.tz + view.dist];
      const viewM = mat4.lookAt(eye, [view.tx, view.ty, view.tz], [0, 1, 0]);
      const model = mat4.rotY(view.yaw + userYaw);

      /* the figure */
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.frontFace(gl.CW);
      gl.useProgram(P.p);
      gl.uniformMatrix4fv(P.loc("uProj"), false, proj);
      gl.uniformMatrix4fv(P.loc("uView"), false, viewM);
      gl.uniformMatrix4fv(P.loc("uModel"), false, model);
      gl.uniform3f(P.loc("uEye"), eye[0], eye[1], eye[2]);
      gl.uniform3f(P.loc("uBase"), 0.94, 0.915, 0.875);
      gl.uniform1f(P.loc("uDim"), 0);
      attrib(P, "aPos", body.pos, 3);
      attrib(P, "aNrm", body.nrm, 3);
      attrib(P, "aAo", body.ao, 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, body.idx);
      gl.disable(gl.CULL_FACE);   /* the parts overlap; both sides keep it watertight */
      gl.drawElements(gl.TRIANGLES, body.count, IDX_T, 0);

      /* the soft shadow of the feet on the plinth (turns with it) */
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(S.p);
      gl.uniformMatrix4fv(S.loc("uProj"), false, proj);
      gl.uniformMatrix4fv(S.loc("uView"), false, viewM);
      gl.uniformMatrix4fv(S.loc("uModel"), false, model);
      gl.uniform2f(S.loc("uSize"), 17, 15);
      attrib(S, "aXZ", shadow, 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.depthMask(true);
      gl.disable(gl.BLEND);

      /* the tape */
      if (guide.count) {
        gl.useProgram(G.p);
        gl.uniformMatrix4fv(G.loc("uProj"), false, proj);
        gl.uniformMatrix4fv(G.loc("uView"), false, viewM);
        gl.uniformMatrix4fv(G.loc("uModel"), false, model);
        gl.uniform1f(G.loc("uProgress"), guideProgress);
        attrib(G, "aPos", guide.pos, 3);
        attrib(G, "aNrm", guide.nrm, 3);
        attrib(G, "aS", guide.s, 1);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, guide.idx);
        gl.drawElements(gl.TRIANGLES, guide.count, IDX_T, 0);
      }
      /* where the value label sits: beside the tape, on screen */
      if (labelFn) {
        let shown = false;
        if (guide.count && guidePath && guideProgress > 0.55) {
          const mvp = mul(proj, mul(viewM, model));
          const pts = guidePath.map((p) => project(mvp, p)).filter(Boolean);
          if (pts.length) {
            const pick = guideClosed ? pts.reduce((a, b) => (b[0] > a[0] ? b : a)) : pts[Math.floor(pts.length / 2)];
            labelFn({ show: true, x: pick[0], y: pick[1], side: guideClosed ? "right" : "beside" });
            shown = true;
          }
        }
        if (!shown) labelFn({ show: false });
      }

      /* leave attributes clean for the next program */
      [P, G, S].forEach((prog) => ["aPos", "aNrm", "aAo", "aS", "aXZ"].forEach((n) => { const a = prog.att(n); if (a >= 0) gl.disableVertexAttribArray(a); }));
    };

    /* motion ---------------------------------------------------------------- */
    let last = performance.now();
    let lastBuild = 0;
    const ease = (dt, rate) => 1 - Math.exp(-dt * rate);
    const angleDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

    const tick = (now) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let moving = false;

      /* the numbers ease toward the new ones */
      const kM = 1;   /* the skin is rebuilt whole, so a change lands in one step */
      for (const k of SHAPE_KEYS) {
        const d = goal[k] - cur[k];
        if (Math.abs(d) > 0.02) { cur[k] += d * kM; moving = true; dirtyGeo = true; } else cur[k] = goal[k];
      }
      /* reshape at most ~30 times a second, so slower phones stay smooth */
      if (dirtyGeo && (now - lastBuild > 32 || !moving)) { rebuild(); dirtyGeo = false; lastBuild = now; aimAt(); }
      else if (dirtyGeo) moving = true;

      /* the customer's turn, with a little inertia */
      if (!dragging && Math.abs(spin) > 0.0005) { userYaw += spin; spin *= Math.pow(0.0025, dt); moving = true; }
      /* idle: a slow sway, only when nothing is chosen */
      const idle = false;   /* no idle motion: the figure is still until the customer acts */
      if (idle) {
        const swayYaw = Math.sin((now - lastInput - 4000) / 1300) * 0.32;
        target.yaw = swayYaw;
        moving = true;
      }
      aimTarget();

      const kV = reduce ? 1 : ease(dt, idle ? 2.2 : 5.5);
      const dy = angleDiff(view.yaw, target.yaw);
      view.yaw += dy * kV;
      ["tx", "ty", "tz", "dist"].forEach((k) => { view[k] += (target[k] - view[k]) * kV; });
      if (Math.abs(dy) > 0.001 || Math.abs(target.dist - view.dist) > 0.2 || Math.abs(target.ty - view.ty) > 0.05 || Math.abs(target.tx - view.tx) > 0.05) moving = true;

      if (guide.count && guideProgress < 1) {
        guideProgress = reduce ? 1 : clamp((now - guideStart) / 520, 0, 1);
        guideProgress = smooth(guideProgress);
        if (guideProgress < 1) moving = true;
      }
      draw();
      if ((moving || dragging) && visible) raf = requestAnimationFrame(tick);
    };
    /* the look-at point follows the turned figure */
    const aimTarget = () => {
      const H = cur.height;
      let at = [0, H * 0.5, 0];
      if (focusKey && fig) {
        const v = viewFor(focusKey, fig, { ...cur, ...extra });
        if (v) at = v.at;
      }
      at = zoomed(at, 1).at;
      const w = rotYPoint(at, view.yaw + userYaw);
      target.tx = w[0]; target.ty = w[1]; target.tz = w[2];
    };
    const kick = () => {
      if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(tick); }
    };

    /* input ---------------------------------------------------------------- */
    let startX = 0, startY = 0, lastX = 0, lastT = 0, pointerId = null, decided = false;
    const onDown = (e) => {
      pointerId = e.pointerId; startX = lastX = e.clientX; startY = e.clientY; lastT = performance.now();
      decided = e.pointerType === "mouse"; dragging = decided;
      if (decided) canvas.setPointerCapture?.(pointerId);
      spin = 0; lastInput = performance.now();
      kick();
    };
    const onMove = (e) => {
      if (e.pointerId !== pointerId) return;
      if (!decided) {
        const dx = Math.abs(e.clientX - startX), dy = Math.abs(e.clientY - startY);
        if (dx < 6 && dy < 6) return;
        decided = true;
        if (dx > dy) { dragging = true; canvas.setPointerCapture?.(pointerId); } else { pointerId = null; return; }
      }
      if (!dragging) return;
      const now = performance.now();
      const d = (e.clientX - lastX) * 0.011;
      userYaw += d;
      spin = d / Math.max(1, (now - lastT) / 16.7);
      lastX = e.clientX; lastT = now; lastInput = now;
      kick();
    };
    const onUp = (e) => {
      if (e.pointerId !== pointerId) return;
      dragging = false; pointerId = null; lastInput = performance.now();
      kick();
    };
    const onDouble = () => { userYaw = 0; spin = 0; lastInput = performance.now(); kick(); };
    const onKey = (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        userYaw += (e.key === "ArrowLeft" ? -1 : 1) * (Math.PI / 12);
        lastInput = performance.now();
        kick();
      }
    };
    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    canvas.addEventListener("dblclick", onDouble);
    const onWheel = (e) => { e.preventDefault(); zoom = clamp(zoom * Math.exp(e.deltaY * 0.0012), 0.5, 2); aimAt(); kick(); };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("keydown", onKey);

    const ro = "ResizeObserver" in window ? new ResizeObserver(() => resize()) : null;
    ro?.observe(canvas);
    const io = "IntersectionObserver" in window ? new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) kick(); }) : null;
    io?.observe(canvas);
    const onVis = () => { visible = !document.hidden; if (visible) kick(); };
    document.addEventListener("visibilitychange", onVis);
    const onLost = (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; };
    canvas.addEventListener("webglcontextlost", onLost);

    /* api ------------------------------------------------------------------ */
    const api = {
      setCut(next) {
        if (!BLOCKS[next] || next === cut) return;
        cut = next; block = BLOCKS[cut];
        recompute();   /* numbers the customer has not given follow the new block */
      },
      setMeasurements(cm = {}) {
        lastCm = { ...cm };
        recompute();
      },
      /* build (slim … full) and posture (straight, forward, upright) */
      setStyle(next = {}) {
        if (BUILD[next.build]) style.build = next.build;
        if (["straight", "forward", "upright"].includes(next.posture)) style.posture = next.posture;
        recompute();
      },
      /* jump straight to the target shape (tests, reduced motion) */
      settle() {
        for (const k of SHAPE_KEYS) cur[k] = goal[k];
        seq += 1;   /* any answer still on its way is now stale */
        rebuildNow(); dirtyGeo = false; aimAt(); draw();
      },
      /* what the sculpted body measured as (checks) */
      baseInfo() {
        const b = baseOf();
        if (!b) return null;
        const A = b.a || (b.a = analyzeBase(b));
        const count = [0, 0, 0, 0, 0];
        for (const l of A.label) count[l] += 1;
        const r = (v) => Math.round(v * 10) / 10;
        return { H: r(A.H), crotch: r(A.crotch), armpit: r(A.armpit), neckY: r(A.neckY), chestY: r(A.chestY), waistY: r(A.waistY), hipY: r(A.hipY),
          kneeY: r(A.kneeY), calfY: r(A.calfY), ankleY: r(A.ankleY), wristY: r(A.wristY), bicepY: r(A.bicepY), shoulder: r(A.shoulder), sleeve: r(A.sleeve),
          g: Object.fromEntries(Object.entries(A.g).map(([k, v]) => [k, r(v)])), count };
      },
      /* a fingerprint of the figure, for checks: size and a sum of every point */
      stats() {
        const p = fig.mesh.pos;
        let sum = 0, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, maxY = -1e9;
        for (let i = 0; i < p.length; i += 3) {
          sum += Math.abs(p[i]) * 3.7 + p[i + 1] * 1.1 + Math.abs(p[i + 2]) * 5.3;   /* absolute: a symmetric change still counts */
          minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); maxY = Math.max(maxY, p[i + 1]);
          minZ = Math.min(minZ, p[i + 2]); maxZ = Math.max(maxZ, p[i + 2]);
        }
        return { sum: Math.round(sum), width: +(maxX - minX).toFixed(1), depth: +(maxZ - minZ).toFixed(1), height: +maxY.toFixed(1) };
      },
      focus(key) {
        const next = key || null;
        if (next === focusKey) return;
        focusKey = next;
        zoom = 1;   /* a new measurement starts at its own framing */
        userYaw = Math.atan2(Math.sin(userYaw), Math.cos(userYaw)) * (focusKey ? 0 : 1);   /* a chosen measurement takes its own view */
        spin = 0;
        guideProgress = 0;
        guideStart = performance.now();
        rebuildGuide();
        lastInput = performance.now();
        aimAt();
        kick();
      },
      /* zoom in (< 1) or out (> 1, to the whole figure) */
      zoomBy(f) { zoom = clamp(zoom * f, 0.5, 2); lastInput = performance.now(); aimAt(); kick(); return zoom; },
      onLabel(fn) { labelFn = typeof fn === "function" ? fn : null; kick(); },
      resetView() { focusKey = null; userYaw = 0; spin = 0; guide.count = 0; aimAt(); kick(); },
      resize,
      destroy() {
        cancelAnimationFrame(raf);
        ro?.disconnect(); io?.disconnect();
        canvas.removeEventListener("pointerdown", onDown);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        canvas.removeEventListener("dblclick", onDouble);
        canvas.removeEventListener("keydown", onKey);
        document.removeEventListener("visibilitychange", onVis);
        canvas.removeEventListener("webglcontextlost", onLost);
        worker?.terminate();
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
    const given = new Set();
    cur._has = given;
    let lastCm = {};
    const style = { build: "average", posture: "straight" };
    function recompute() {
      given.clear();
      extra = {};
      const val = (k) => { const v = Number(lastCm[k]); return lastCm[k] != null && lastCm[k] !== "" && Number.isFinite(v) && v > 0 ? v : null; };
      const H = val("height") != null ? clamp(val("height"), RANGE.height[0], RANGE.height[1]) : block.m.height;
      const hr = H / block.m.height;
      /* weight for height, against the block's own: girths grow or slim with it */
      const kg = val("weight");
      const refBmi = block.kg / (block.m.height / 100) ** 2;
      const mass = kg != null ? clamp(Math.sqrt(clamp(kg, 35, 220) / (H / 100) ** 2 / refBmi), 0.72, 1.6) : 1;
      const B = BUILD[style.build] || {};
      for (const k of SHAPE_KEYS) {
        if (STYLE_KEYS.includes(k)) continue;
        const v = val(k);
        if (v != null) { goal[k] = clamp(v, RANGE[k][0], RANGE[k][1]); given.add(k); continue; }
        let d = block.m[k];
        if (LENGTHS.includes(k)) d *= hr;
        else if (MASS_EXP[k] != null) d *= Math.pow(hr, 0.35) * Math.pow(mass, MASS_EXP[k]) * (B[k] ?? B.all ?? 1);
        goal[k] = clamp(d, RANGE[k][0], RANGE[k][1]);
      }
      /* untyped girths follow the typed ones in proportion: big hips bring
         fuller thighs, a bigger chest fuller arms, and so on down the limb */
      const follow = (k, from, exp) => {
        if (given.has(k) || !given.has(from)) return;
        goal[k] = clamp(goal[k] * Math.pow(goal[from] / (block.m[from] * Math.pow(hr, 0.35)), exp), RANGE[k][0], RANGE[k][1]);
      };
      follow("thigh", "hip", 1.1); follow("knee", "thigh", 0.6); follow("calf", "thigh", 0.7); follow("ankle", "calf", 0.5);
      follow("bicep", "chest", 1.1); follow("wrist", "bicep", 0.45); follow("neck", "chest", 0.6);
      follow("waist", "hip", 0.8); follow("stomach", "waist", 1.1); follow("hip", "waist", 0.6); follow("chest", "waist", 0.6);
      /* keep the torso believable when only some numbers are in */
      if (!given.has("underbust")) goal.underbust = Math.min(goal.chest - (block.bust ? 11 : 6), (block.m.underbust * goal.chest) / block.m.chest);
      if (!given.has("stomach")) goal.stomach = Math.max(goal.waist + 4, (block.m.stomach * goal.waist) / block.m.waist);
      if (!given.has("tWaist")) goal.tWaist = lerp(goal.waist, goal.stomach, 0.3);
      if (!given.has("lowhip")) goal.lowhip = goal.hip;
      if (!given.has("backwidth")) goal.backwidth = goal.shoulder * 0.87;
      if (!given.has("armhole")) goal.armhole = goal.bicep * 1.55;
      goal.fwd = style.posture === "forward" ? 1 : 0;
      goal.arch = style.posture === "upright" ? 1 : 0;
      Object.assign(goal, BUILD_SHAPE[style.build] || BUILD_SHAPE.average);
      if (val("length") != null) extra.length = val("length");
      dirtyGeo = true;
      kick();
    }
    rebuild();
    resize();
    view.yaw = target.yaw;
    kick();
    return api;
  };

  if (IN_WORKER) {
    self.onmessage = (e) => {
      const { m, cut, seq } = e.data;
      m._has = new Set(m._has || []);
      const fig = buildFigure(m, BLOCKS[cut] || BLOCKS.women);
      const pos = new Float32Array(fig.mesh.pos);
      const idx = new Uint32Array(fig.mesh.idx);
      const nrm = normals(pos, idx);
      const ao = new Float32Array(fig.mesh.ao);
      self.postMessage({ seq, pos, idx, nrm, ao, L: fig.L, parts: fig.parts }, [pos.buffer, idx.buffer, nrm.buffer, ao.buffer]);
    };
    return;
  }
  window.YLTFBody3D = { supported, create };
})();
