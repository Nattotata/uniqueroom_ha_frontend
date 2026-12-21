// A small, stylised fat orange tabby head drawn entirely in code — no
// downloadable mesh. Modelled on Gus from Ricky Gervais' *Alley Cats* (2026).
// The full illustration reference — palette, proportions, every feature — is in
// `docs/cat-mascot-style.md`; read it before changing proportions.
//
// Shape notes that matter most:
//   * cats have no jaw/chin here — the lower face IS the muzzle;
//   * the muzzle is two big pale whisker pads, and the mouth is *tiny*;
//   * everything dark is charcoal-brown, never black; whiskers come from
//     follicle dots on the pads, not from the cheeks.
//
// Rig (head faces +z):
//   head ── rotates for pan (yaw, x) and tilt (pitch, y)
//     ├─ skull, ears, eyes, brows, nose, whisker pads, whiskers, markings
//     └─ mouth ── one small mouth; it opens to eat (no dropping jaw)
import * as THREE from "three";

export interface CatPose {
  // Degrees, clamped by the caller. pan = yaw (left/right), tilt = pitch
  // (up/down, positive = up). This is the intent we have sent, not the
  // camera's true position.
  pan: number;
  tilt: number;
  // 0..1. Tongue out: "about to move" (hover) or "working through the queue".
  tongue: number;
  // 0..1. Mouth open, for eating a fish.
  open: number;
  // The queue is draining: the head bobs along, a little livelier.
  busy: boolean;
}

const D2R = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

// Ease factor for a frame at `dt` seconds, towards a time constant `tau`.
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

// How far the head is allowed to turn, in degrees. The camera's real range is
// wider; these keep the intent readable and stop a long queue from spinning
// the head round and round.
const PAN_LIMIT = 70;
const TILT_LIMIT = 45;

// --- palette: sampled from the Gus stills (see docs/cat-mascot-style.md) ---
const COLORS = {
  fur: 0xb87f45,
  furLight: 0xd9b98c,
  pad: 0xcec7c2,
  nose: 0x271e21,
  markings: 0x3a2d26,
  mouth: 0x5d3638,
  pupil: 0x141011,
  iris: 0x6cbb8c,
  fang: 0xf2efe8,
  tongue: 0xe08a96,
  innerEar: 0xb07f52,
};

// A material, with the outline the show draws around every form. `outline`
// overrides OutlineEffect's defaults per material; thin or hidden for details
// that would otherwise speckle.
const mat = (
  color: number,
  roughness = 0.72,
  metalness = 0,
  outline: { thickness?: number; visible?: boolean } = {},
) => {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
  });
  m.userData.outlineParameters = outline;
  return m;
};

// Build one mesh: geometry, material, then place it on `parent`.
function part(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number] = [0, 0, 0],
  rotation: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}

const sphere = (r: number, w = 40, h = 30) =>
  new THREE.SphereGeometry(r, w, h);

// A thin, rounded slab from a 2D outline; the ear and nose are these.
const slab = (shape: THREE.Shape, depth: number, bevel = 0.03) =>
  new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 10,
  });

// A pointed cat ear: a leaf, wider at the base, with a soft tip.
function earShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.36, 0);
  s.quadraticCurveTo(-0.3, 0.36, -0.06, 0.66);
  s.quadraticCurveTo(0, 0.76, 0.06, 0.66);
  s.quadraticCurveTo(0.3, 0.36, 0.36, 0);
  s.quadraticCurveTo(0, -0.16, -0.36, 0);
  return s;
}

// A wide, fat-cat skull: one sphere with its lower-middle band widened and
// pushed forward, so the chubby cheeks are part of the head and not seamed-on.
function headGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 96, 72);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const cheek = Math.exp(-((v.y + 0.16) ** 2) / (2 * 0.3 ** 2));
    const x = v.x * (1.1 + 0.2 * cheek);
    const y = v.y * (0.98 - 0.02 * cheek);
    const z = v.z * (1.0 + 0.12 * cheek);
    // a whisper of radial noise near the sides: breaks the silhouette into a
    // slightly fuzzy, hand-drawn contour without fur strands. Zero at the front
    // so it never disturbs the features placed there.
    const side = 1 - Math.abs(v.z);
    const fuzz =
      1 +
      side *
        (Math.sin(v.x * 33.7 + v.y * 27.1 + v.z * 19.3) * 0.014 +
          Math.sin(v.x * 71.3 + v.y * 61.7 + v.z * 47.1) * 0.008);
    pos.setXYZ(i, x * fuzz, y * fuzz, z * fuzz);
  }
  g.computeVertexNormals();
  return g;
}

// The z of the head's front surface at a given (x, y), in head-local space, so
// features can be placed exactly on it rather than guessed.
function headFrontZ(x: number, y: number): number {
  const yw = y - 0.04; // the mesh sits at y = +0.04
  let y0 = yw;
  let sx = 1.1;
  let sz = 1;
  for (let i = 0; i < 8; i++) {
    const cheek = Math.exp(-((y0 + 0.16) ** 2) / (2 * 0.3 ** 2));
    sx = 1.1 + 0.2 * cheek;
    sz = 1.0 + 0.12 * cheek;
    y0 = yw / (0.98 - 0.02 * cheek);
  }
  const x0 = x / sx;
  const z0 = Math.sqrt(Math.max(0, 1 - x0 * x0 - y0 * y0));
  return z0 * sz;
}

// A head-local point mapped to the head texture's UV, by inverting the
// `headGeometry` displacement. The mesh sits at y = +0.04.
function uvOf(x: number, y: number, z: number): [number, number] {
  const yw = y - 0.04;
  let y0 = yw;
  let sx = 1.1;
  let sy: number;
  let sz = 1;
  for (let i = 0; i < 8; i++) {
    const cheek = Math.exp(-((y0 + 0.16) ** 2) / (2 * 0.3 ** 2));
    sx = 1.1 + 0.2 * cheek;
    sy = 0.98 - 0.02 * cheek;
    sz = 1.0 + 0.12 * cheek;
    y0 = yw / sy;
  }
  const x0 = x / sx;
  const z0 = z / sz;
  let u = Math.atan2(z0, -x0) / (Math.PI * 2);
  if (u < 0) u += 1;
  const v = 1 - Math.acos(Math.max(-1, Math.min(1, y0))) / Math.PI;
  return [u, v];
}

// A painted fur texture for the head: a tonal gradient (lighter cheeks, warmer
// crown), grain, soft highlights and shadows, and the tabby markings brushed on
// with blurred edges so they blend into the fur instead of sitting on top.
// Client-only.
// Tabby strokes are painted directly in texture space (u, v) — where they
// visually belong on the rendered head — rather than derived from 3D positions,
// which stretch on the wide cheeks.
interface Stroke {
  u: number;
  v: number;
  a: number;
  len: number;
  w: number;
}

// A borderless triangular field of hatching — Gus' cheek patches are one long
// triangle filled with flicks, not a set of separate stripes.
interface Patch {
  tri: [number, number][];
  count: number;
  len: number;
  w: number;
  a: number;
  jit: number;
}

function faceTexture(
  strokes: Stroke[],
  patches: Patch[],
  plain = false,
): THREE.Texture {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const px = (u: number) => u * W;
  const py = (v: number) => (1 - v) * H;
  const toPx = (x: number, y: number, z: number) => {
    const [u, v] = uvOf(x, y, z);
    return { x: px(u), y: py(v) };
  };

  // seeded randomness, so the texture is identical every time it is built
  let seed = 987654321;
  const rnd = () =>
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

  // base fur, with a soft vertical gradient: warmer/darker crown, lighter cheeks
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#c4884a");
  grad.addColorStop(0.42, "#cf9a5c");
  grad.addColorStop(0.8, "#d8a768");
  grad.addColorStop(1, "#dcac6d");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // grain + faint fur strokes
  for (let i = 0; i < 12000; i++) {
    const v = 140 + rnd() * 110;
    ctx.fillStyle = `rgba(${v},${(v * 0.72) | 0},${(v * 0.42) | 0},0.045)`;
    ctx.fillRect(rnd() * W, rnd() * H, 1.6, 1.6);
  }
  ctx.lineCap = "round";
  for (let i = 0; i < 420; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const a = (rnd() - 0.5) * 0.9;
    const l = 6 + rnd() * 26;
    ctx.strokeStyle = `rgba(150,108,58,${0.03 + rnd() * 0.05})`;
    ctx.lineWidth = 0.6 + rnd() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }

  // soft tonal islands: highlights on the upper face, a shadow under the muzzle
  const blob = (
    x: number,
    y: number,
    z: number,
    r: number,
    colour: string,
  ) => {
    const p = toPx(x, y, z);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, colour);
    g.addColorStop(1, colour.replace(/[\d.]+\)$/, "0)"));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  const S = W / (Math.PI * 2); // head units -> px
  const at = (x: number, y: number) =>
    [x, y, headFrontZ(x, y)] as const;
  blob(...at(-0.6, 0.15), S * 0.55, "rgba(255,226,186,0.18)");
  blob(...at(0.6, 0.15), S * 0.55, "rgba(255,226,186,0.18)");
  blob(...at(0, 0.55), S * 0.7, "rgba(255,232,196,0.12)");
  blob(...at(0, -0.62), S * 0.8, "rgba(120,78,40,0.16)");
  blob(...at(0, -0.15), S * 0.5, "rgba(120,78,40,0.08)");

  // Tabby marks: clusters of short, tapered, slightly curved flicks — a brush
  // or pencil drag, thinned at the tips and running along the fur.
  ctx.filter = "blur(0.5px)";
  // one flick: a leaf, pointed at both ends and slightly bowed. These are warm
  // variations of the fur, not black — a step darker, so the pattern reads as
  // tone in the coat rather than back hair.
  const INKS: [number, number, number][] = [
    [150, 96, 46],
    [173, 116, 64],
    [132, 82, 40],
    [161, 105, 54],
    [141, 89, 44],
  ];
  const flick = (
    u: number,
    v: number,
    a: number,
    len: number,
    w: number,
    alpha = 1,
  ) => {
    const ox = u * W + (rnd() - 0.5) * 4;
    const oy = (1 - v) * H + (rnd() - 0.5) * 4;
    const bow = (rnd() - 0.5) * 3.5;
    const ink = INKS[(rnd() * INKS.length) | 0];
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.quadraticCurveTo(0, -w + bow, len / 2, 0);
    ctx.quadraticCurveTo(0, w + bow, -len / 2, 0);
    const al = (0.55 + rnd() * 0.45) * alpha;
    ctx.fillStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${al})`;
    ctx.fill();
    ctx.restore();
  };
  // strokes: a line of flicks (the "M", the brows)
  if (!plain)
    for (const s of strokes) {
      const nx = -Math.sin(s.a);
      const ny = Math.cos(s.a);
      const count = Math.max(4, Math.round(s.w / 2.4));
      for (let i = 0; i < count; i++) {
        const off =
          (i / Math.max(1, count - 1) - 0.5) *
          s.w *
          (1 + rnd() * 0.6);
        flick(
          s.u + (nx * off) / W,
          s.v - (ny * off) / H,
          s.a + (rnd() - 0.5) * 0.5,
          s.len * (0.55 + rnd() * 0.7),
          1.5 + rnd() * 2,
        );
      }
    }
  // patches: a borderless triangle filled with flicks, ragged at the edges
  if (!plain)
    for (const p of patches) {
      const [a, b, c] = p.tri;
      for (let i = 0; i < p.count; i++) {
        let r1 = rnd();
        let r2 = rnd();
        if (r1 + r2 > 1) {
          r1 = 1 - r1;
          r2 = 1 - r2;
        }
        const edge = Math.min(r1, r2, 1 - r1 - r2);
        // soft, feathered edge: fade out over a wide band instead of a hard
        // cut-off (a hard-edged blob reads as a bruise)
        if (edge < 0.03) continue;
        const fade = Math.min(1, edge / 0.24);
        const u = a[0] + r1 * (b[0] - a[0]) + r2 * (c[0] - a[0]);
        const v = a[1] + r1 * (b[1] - a[1]) + r2 * (c[1] - a[1]);
        flick(
          u,
          v,
          p.a + (rnd() - 0.5) * p.jit,
          p.len * (0.5 + rnd() * 0.8),
          p.w * (0.6 + rnd() * 0.8),
          fade,
        );
      }
    }
  ctx.filter = "none";

  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A tube through the given points — used for brows, the mouth and whiskers.
function tube(points: [number, number, number][], radius: number) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
  );
  return new THREE.TubeGeometry(curve, 20, radius, 6, false);
}

// A faint paper-grain + brush-stroke texture, so the fur is not flat plastic.
// Client-only (needs a canvas); `createCatHead` is only ever called from onMount.
function grainTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const v = 212 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 12},0.55)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
  }
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = (Math.random() - 0.5) * 0.8;
    const l = 8 + Math.random() * 22;
    ctx.strokeStyle = `rgba(176,152,120,${0.04 + Math.random() * 0.05})`;
    ctx.lineWidth = 0.6 + Math.random() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface CatHead {
  group: THREE.Group;
  head: THREE.Group;
  // Drive the pose; smoothing and idle life happen inside `update`.
  setTargets(pose: CatPose): void;
  update(dt: number): void;
  dispose(): void;
}

export function createCatHead(opts: { fur?: boolean } = {}): CatHead {
  const root = new THREE.Group();
  const head = new THREE.Group();
  root.add(head);

  // the head's colour comes entirely from its painted texture, so the material
  // is white (otherwise the base colour multiplies the map and darkens it)
  const matFur = mat(0xffffff, 0.82, 0, { thickness: 0.012 });
  const matFurLight = mat(COLORS.furLight, 0.85, 0, {
    thickness: 0.01,
  });
  const matPad = mat(COLORS.pad, 0.85, 0, { thickness: 0.01 });
  const matNose = mat(COLORS.nose, 0.45, 0, { thickness: 0.008 });
  const matMarkings = mat(COLORS.markings, 0.6, 0, {
    visible: false,
  });
  const matMouth = mat(COLORS.mouth, 0.7, 0, { visible: false });
  const matPupil = mat(COLORS.pupil, 0.35, 0, { visible: false });
  const matIris = new THREE.MeshStandardMaterial({
    color: COLORS.iris,
    roughness: 0.35,
    metalness: 0.02,
  });
  matIris.userData.outlineParameters = { thickness: 0.008 };
  const matFang = mat(COLORS.fang, 0.45, 0, { visible: false });
  const matTongue = mat(COLORS.tongue, 0.5, 0, { thickness: 0.007 });
  const matPink = mat(COLORS.innerEar, 0.7, 0, { visible: false });
  const matFurPlain = mat(COLORS.fur, 0.82, 0, { thickness: 0.012 });

  // brush grain on the plain fur surfaces (the head gets a painted texture)
  const grain = grainTexture();
  matFurPlain.map = grain;
  matPad.map = grain;
  matFurLight.map = grain;
  // a fine bump so the fur catches the light like a matte coat, not plastic
  matFurPlain.bumpMap = grain;
  matFurPlain.bumpScale = 0.02;
  matFurPlain.roughness = 0.92;
  matPad.bumpMap = grain;
  matPad.bumpScale = 0.012;
  matPad.roughness = 0.9;
  matFur.bumpMap = grain;
  matFur.bumpScale = 0.02;
  matFur.roughness = 0.92;

  // --- skull ---------------------------------------------------------------
  // One smooth, wide head; the chubby cheeks come from the geometry itself.
  const headGeo = headGeometry();
  part(head, headGeo, matFur, [0, 0.04, 0]);

  // --- ears ----------------------------------------------------------------
  // Set wide on the sides of the head and splayed out to the sides (not
  // upright) — a relaxed, safe cat rather than an alert one.
  const ear = (side: 1 | -1) => {
    const g = new THREE.Group();
    g.position.set(0.62 * side, 0.5, -0.02);
    g.rotation.set(-0.12, 0.3 * side, -0.52 * side);
    g.scale.setScalar(0.82);
    head.add(g);
    part(g, slab(earShape(), 0.16), matFurPlain);
    part(
      g,
      slab(earShape(), 0.04),
      matPink,
      [0, 0.04, 0.16],
      [0, 0, 0],
      [0.62, 0.62, 1],
    );
    return g;
  };
  const earL = ear(-1);
  const earR = ear(1);

  // --- crown tuft ----------------------------------------------------------
  // The scruffy spike of hair between the ears. Irregular on purpose: even
  // spacing and equal lengths look mechanical, like comb teeth, so every
  // spike's size, angle and position differs.
  const tuft = (
    x: number,
    z: number,
    h: number,
    r: number,
    tilt: number,
    lean: number,
  ) =>
    part(
      head,
      new THREE.ConeGeometry(r, h, 7),
      matFurPlain,
      [x, 0.88, z],
      [lean, 0, tilt],
      [1, 1, 0.7],
    );
  tuft(-0.34, 0.1, 0.34, 0.07, 0.7, 0.4);
  tuft(-0.22, 0.22, 0.5, 0.055, 0.45, 0.3);
  tuft(-0.08, 0.28, 0.62, 0.08, 0.12, 0.35);
  tuft(0.04, 0.3, 0.44, 0.05, -0.08, 0.25);
  tuft(0.16, 0.27, 0.56, 0.075, -0.3, 0.32);
  tuft(0.28, 0.2, 0.4, 0.05, -0.55, 0.28);
  tuft(0.4, 0.08, 0.3, 0.06, -0.85, 0.2);
  tuft(-0.42, -0.02, 0.26, 0.05, 0.95, 0.3);

  // --- eyes ----------------------------------------------------------------
  // Gus' eyes are flat discs, not glossy balls: a dark eyeliner ring, a thick
  // dark upper lid, a mint-green iris and a small pupil sitting low. No white,
  // no specular highlight. Each is a group so it can blink (scale) and glance.
  const eyeRest = (side: 1 | -1) => {
    const x = 0.2 * side;
    const y = 0.16;
    const eye = new THREE.Group();
    eye.position.set(x, y, headFrontZ(x, y) - 0.04);
    head.add(eye);
    // eyeliner: a round dark disc, offset up so the dark is a lid crescent at
    // the top and a thin outline elsewhere
    part(
      eye,
      sphere(0.205, 40, 30),
      matMarkings,
      [0, 0.05, 0],
      [0, 0, 0],
      [1.03, 1, 0.22],
    );
    // iris — nearly round, like Gus'
    part(
      eye,
      sphere(0.19, 40, 30),
      matIris,
      [0, 0, 0.018],
      [0, 0, 0],
      [1, 0.95, 0.22],
    );
    // pupil, at the bottom of the eye
    part(
      eye,
      sphere(0.066, 24, 18),
      matPupil,
      [0, -0.055, 0.05],
      [0, 0, 0],
      [1, 1, 0.3],
    );
    return eye;
  };
  const eyeL = eyeRest(-1);
  const eyeR = eyeRest(1);

  // (brows are painted into the fur texture, hatched like the other marks)

  // --- muzzle (whisker pads) ----------------------------------------------
  // TWO wide pale lobes that overlap in the middle: the muzzle reads as a
  // butterfly — not one blob, and not two separate eggs either. Each carries a
  // cluster of whisker follicles where the whiskers attach.
  const PADS = ([-1, 1] as const).map((side) => {
    const x = 0.2 * side;
    return { x, y: -0.27, r: 0.33, z: headFrontZ(x, -0.27) - 0.14 };
  });
  const padFrontZ = (x: number, y: number) => {
    let z = -Infinity;
    for (const p of PADS) {
      const dx = (x - p.x) / (p.r * 0.95);
      const dy = (y - p.y) / (p.r * 0.9);
      const s = 1 - dx * dx - dy * dy;
      if (s > 0) z = Math.max(z, p.z + p.r * 0.82 * Math.sqrt(s));
    }
    // past the edge of the pads, fall back to the head surface (never NaN)
    return z > -Infinity ? z : headFrontZ(x, y);
  };
  for (const p of PADS)
    part(
      head,
      sphere(0.33, 48, 36),
      matPad,
      [p.x, p.y, p.z],
      [0, 0, 0],
      [0.95, 0.92, 0.8],
    );

  // nose: bold and dark, on top of the pads
  part(
    head,
    sphere(0.19, 40, 30),
    matNose,
    [0, -0.12, padFrontZ(0, -0.12) - 0.09],
    [0, 0, 0],
    [1.3, 0.92, 0.8],
  );

  // follicle dots, on each pad
  const dot = (side: 1 | -1) => {
    const dots = (
      [
        [0.31, -0.36],
        [0.42, -0.27],
        [0.37, -0.16],
        [0.27, -0.42],
      ] as [number, number][]
    ).map(
      ([x, y]) =>
        [x * side, y, padFrontZ(x * side, y) + 0.01] as [
          number,
          number,
          number,
        ],
    );
    for (const d of dots)
      part(head, sphere(0.017, 8, 6), matMarkings, d);
    return dots;
  };
  const dotsL = dot(-1);
  const dotsR = dot(1);

  // --- mouth ---------------------------------------------------------------
  // Small, centred, on the pads under the nose's point. Closed it is just the
  // philtrum and the smile; opening reveals the maroon interior and the fangs.
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.4, padFrontZ(0, -0.4) + 0.08);
  head.add(mouth);
  const opening = part(
    mouth,
    sphere(0.07, 28, 20),
    matMouth,
    [0, 0, -0.01],
    [0, 0, 0],
    [1.6, 0.05, 0.5],
  );
  // fangs: hidden closed, grown in `update` as the mouth opens
  const fang = (side: 1 | -1) =>
    part(
      mouth,
      new THREE.ConeGeometry(0.016, 0.048, 10),
      matFang,
      [0.06 * side, -0.012, 0.02],
      [Math.PI, 0, 0],
    );
  const fangL = fang(-1);
  const fangR = fang(1);
  // philtrum: the nose's point drawn down to the mouth
  part(
    head,
    tube(
      [
        [0, -0.13, padFrontZ(0, -0.13) + 0.01],
        [0, -0.36, padFrontZ(0, -0.36) + 0.05],
      ],
      0.013,
    ),
    matNose,
  );
  // wide shallow lower lip, below the mouth
  part(
    head,
    tube(
      [
        [-0.2, -0.5, padFrontZ(-0.2, -0.5) + 0.02],
        [0, -0.54, padFrontZ(0, -0.54) + 0.04],
        [0.2, -0.5, padFrontZ(0.2, -0.5) + 0.02],
      ],
      0.012,
    ),
    matMarkings,
  );

  // The tongue. It starts tucked *behind* the pads (so it is hidden at rest)
  // and, when out, slides forward and lolls down over the lower lip — always
  // from the mouth, never over the nose.
  const TONGUE_HOME = padFrontZ(0, -0.42);
  const tongue = new THREE.Group();
  tongue.position.set(0, -0.42, TONGUE_HOME - 0.12);
  head.add(tongue);
  part(
    tongue,
    sphere(0.1, 24, 18),
    matTongue,
    [0, 0, 0.1],
    [0, 0, 0],
    [1, 0.55, 0.95],
  );

  // --- whiskers ------------------------------------------------------------
  // Long, thin, dark, from the follicle dots on the pads, curving over the
  // cheeks.
  for (const side of [-1, 1] as const) {
    const dots = side < 0 ? dotsL : dotsR;
    for (let i = 0; i < dots.length; i++) {
      const [x, y, z] = dots[i];
      const droop = -0.25 - i * 0.06;
      part(
        head,
        tube(
          [
            [x, y, z],
            [x * 1.9, y + droop * 0.4, z - 0.08],
            [x * 2.7, y + droop, z - 0.16],
            [x * 3.1, y + droop * 1.6 - 0.06, z - 0.26],
          ],
          0.011,
        ),
        matMarkings,
      );
    }
  }

  // --- tabby markings ------------------------------------------------------
  // Collected as brush strokes and painted into the head texture (see
  // faceTexture), where they are blurred so they feather into the fur instead of
  // sitting on top of it. The cheek chevrons are Gus' most visible marking.
  const strokes: Stroke[] = [];
  const stroke = (
    u: number,
    v: number,
    a: number,
    len: number,
    w: number,
  ) => strokes.push({ u, v, a, len, w });
  // brows: hatched too, dense and short, above the eye with fur between
  for (const d of [-1, 1] as const) {
    stroke(0.25 + d * 0.04, 0.65, Math.PI / 2 - d * 0.5, 28, 28);
    stroke(0.25 + d * 0.075, 0.64, Math.PI / 2 - d * 0.3, 32, 30);
    stroke(0.25 + d * 0.11, 0.625, Math.PI / 2 - d * 0.18, 26, 24);
  }
  // forehead "M": short strokes, curving outward, above the brows
  stroke(0.25, 0.7, Math.PI / 2, 34, 12);
  stroke(0.225, 0.695, Math.PI / 2 - 0.16, 30, 12);
  stroke(0.275, 0.695, Math.PI / 2 + 0.16, 30, 12);
  stroke(0.202, 0.675, Math.PI / 2 - 0.32, 26, 11);
  stroke(0.298, 0.675, Math.PI / 2 + 0.32, 26, 11);
  // Tabby marks across the whole head: individual stripes, wide at the OUTER
  // edge and pointed inward, plus soft tonal fields. Spread over the cheeks,
  // temples, sides and jaw.
  const patches: Patch[] = [];
  for (const d of [-1, 1] as const) {
    const u = (o: number) => 0.25 + d * o;
    // stripes from the jaw up past the temple
    const rows = [0.72, 0.65, 0.58, 0.51, 0.44, 0.37, 0.31, 0.26];
    for (let i = 0; i < rows.length; i++) {
      const v = rows[i];
      patches.push({
        // a thin wedge: a short base at the edge, a point toward the centre
        tri: [
          [u(0.235), v + 0.03],
          [u(0.235), v - 0.03],
          [u(0.085), v - 0.02],
        ],
        count: 24,
        len: 26,
        w: 2.3,
        a: Math.PI / 2 - d * 0.35,
        jit: 0.7,
      });
    }
    // a soft field high on the side/temple, both sides
    patches.push({
      tri: [
        [u(0.12), 0.58],
        [u(0.23), 0.74],
        [u(0.1), 0.8],
      ],
      count: 70,
      len: 26,
      w: 2.8,
      a: Math.PI / 2 - d * 0.5,
      jit: 1.2,
    });
    // a soft field low on the jaw, both sides
    patches.push({
      tri: [
        [u(0.07), 0.24],
        [u(0.21), 0.34],
        [u(0.06), 0.42],
      ],
      count: 55,
      len: 24,
      w: 2.6,
      a: Math.PI / 2 - d * 0.2,
      jit: 1,
    });
    // a few marks up over the crown side, toward the ear
    patches.push({
      tri: [
        [u(0.08), 0.82],
        [u(0.2), 0.9],
        [u(0.07), 0.93],
      ],
      count: 45,
      len: 22,
      w: 2.5,
      a: Math.PI / 2 - d * 0.7,
      jit: 1.2,
    });
  }
  // ONE heavier, asymmetric field: the whole upper-left side, jaw up past the
  // ear. Big and feathered so it reads as a darker side of the coat.
  patches.push({
    tri: [
      [0.02, 0.32],
      [0.22, 0.55],
      [0.005, 0.92],
    ],
    count: 520,
    len: 24,
    w: 3.4,
    a: Math.PI / 2 + 0.25,
    jit: 1.6,
  });
  // paint the coat. In fur mode the pattern lives in the strands (see below) and
  // the base head is plain fur, so gaps between strands show fur, not hatching.
  const pattern = faceTexture(strokes, patches);
  matFur.map = opts.fur
    ? faceTexture(strokes, patches, true)
    : pattern;

  // Shell fur: copies of the head offset along the normal, each discarding
  // fragments past a per-strand "hair length", so the coat pattern is carried
  // by coloured strands instead of a flat texture.
  if (opts.fur) {
    const N = 10;
    const furHeight = 0.05;
    for (let i = 1; i <= N; i++) {
      const t = i / N;
      const m = new THREE.MeshStandardMaterial({
        map: pattern,
        roughness: 0.95,
      });
      m.userData.outlineParameters = { visible: false };
      m.onBeforeCompile = (sh) => {
        sh.vertexShader =
          "varying vec2 vFUv;\n" +
          sh.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
             vFUv = uv;
             transformed += objectNormal * ${(furHeight * t).toFixed(4)};`,
          );
        sh.fragmentShader =
          "varying vec2 vFUv;\n" +
          sh.fragmentShader.replace(
            "#include <clipping_planes_fragment>",
            `#include <clipping_planes_fragment>
             // one random length per strand column (not per pixel, so it reads
             // as hair rather than dithering)
             float n = fract(sin(floor(vFUv.x * 150.0) * 12.9898) * 43758.5453);
             // no fur over the eyes
             float de = min(
               length((vFUv - vec2(0.224, 0.54)) * vec2(1.0, 2.0)),
               length((vFUv - vec2(0.276, 0.54)) * vec2(1.0, 2.0)));
             if (de < 0.075) discard;
             // no fur over the muzzle/nose area (the pads cover it)
             if (vFUv.y > 0.2 && vFUv.y < 0.47 && vFUv.x > 0.12 && vFUv.x < 0.38)
               discard;
             if (${t.toFixed(4)} > 0.12 + 0.88 * n) discard;`,
          );
      };
      m.customProgramCacheKey = () => "fur" + t;
      const shell = new THREE.Mesh(headGeo, m);
      shell.position.set(0, 0.04, 0);
      shell.renderOrder = i;
      head.add(shell);
    }
  }

  // --- animation ----------------------------------------------------------
  const target: CatPose = {
    pan: 0,
    tilt: 0,
    tongue: 0,
    open: 0,
    busy: false,
  };
  const cur: CatPose = { ...target };
  let time = 0;
  let blink = 1; // 1 open, 0 shut
  let nextBlink = 2.5;
  let blinkT = 0;
  let glanceX = 0;
  let glanceY = 0;
  let glanceTarget = 0;
  let nextGlance = 4;
  // Ear twitch: a cat tell that keeps the idle from looking stuffed.
  const earBaseZ = 0.24;
  let twitchT = 0;
  let nextTwitch = 3;
  let twitchSide: 1 | -1 = 1;
  // Tongue rest: tucked up, hidden. Out: lolling forward and down.
  const TONGUE_REST = -1.9;
  const TONGUE_OUT = 0.18;

  const rand = (lo: number, hi: number) =>
    lo + Math.random() * (hi - lo);

  return {
    group: root,
    head,

    setTargets(pose: CatPose) {
      target.pan = clamp(pose.pan, -PAN_LIMIT, PAN_LIMIT);
      target.tilt = clamp(pose.tilt, -TILT_LIMIT, TILT_LIMIT);
      target.tongue = clamp(pose.tongue, 0, 1);
      target.open = clamp(pose.open, 0, 1);
      target.busy = pose.busy;
    },

    update(dt: number) {
      dt = Math.min(dt, 0.1);
      time += dt;

      const k = ease(dt, cur.busy ? 0.1 : 0.16);
      cur.pan += (target.pan - cur.pan) * k;
      cur.tilt += (target.tilt - cur.tilt) * k;
      cur.tongue += (target.tongue - cur.tongue) * ease(dt, 0.08);
      cur.open += (target.open - cur.open) * ease(dt, 0.05);
      cur.busy = target.busy;

      // Idle life: a slow breath and, when busy, a small working bob.
      const breath = Math.sin(time * 1.8) * 0.012;
      const bob = cur.busy ? Math.sin(time * 5) * 0.06 : 0;
      const sway = cur.busy ? Math.sin(time * 4.3) * 3 : 0;

      head.rotation.y = cur.pan * D2R + sway * D2R;
      head.rotation.x = -cur.tilt * D2R + bob * D2R + breath;
      head.rotation.z = cur.busy ? Math.sin(time * 3.4) * 0.04 : 0;

      // Blink: periodic, quick.
      blinkT -= dt;
      if (blinkT <= 0) {
        nextBlink -= dt;
        if (nextBlink <= 0) {
          blinkT = 0.14;
          nextBlink = rand(2.2, 5);
        }
      }
      blink =
        blinkT > 0 ? Math.max(0, Math.abs(blinkT - 0.07) / 0.07) : 1;
      const eyeOpen = 0.12 + 0.88 * blink;
      eyeL.scale.y = eyeOpen;
      eyeR.scale.y = eyeOpen;

      // Glance: the pupils drift now and then (busy = more alert).
      nextGlance -= dt;
      if (nextGlance <= 0) {
        glanceTarget = rand(-1, 1);
        nextGlance = rand(cur.busy ? 0.8 : 2.5, cur.busy ? 2 : 6);
      }
      glanceX += (glanceTarget - glanceX) * ease(dt, 0.25);
      glanceY += ((cur.busy ? -0.3 : 0) - glanceY) * ease(dt, 0.3);
      eyeL.rotation.y = glanceX * 0.25;
      eyeR.rotation.y = glanceX * 0.25;
      eyeL.rotation.x = glanceY * 0.2;
      eyeR.rotation.x = glanceY * 0.2;

      // Ear twitch: a single back-flick and return.
      twitchT -= dt;
      if (twitchT <= 0) {
        nextTwitch -= dt;
        if (nextTwitch <= 0) {
          twitchT = 0.22;
          twitchSide = Math.random() < 0.5 ? -1 : 1;
          nextTwitch = rand(2.5, 6);
        }
      }
      const twitch =
        twitchT > 0
          ? Math.sin(((0.22 - twitchT) / 0.22) * Math.PI)
          : 0;
      const twitchEar = twitchSide < 0 ? earL : earR;
      twitchEar.rotation.z =
        -earBaseZ * twitchSide - twitchSide * twitch * 0.28;

      // Mouth: closed it is a thin line (the philtrum + smile carry the shape).
      // Opening grows the maroon interior and the fangs together — teeth only
      // show when the mouth is open.
      opening.scale.y = 0.05 + cur.open * 0.9;
      mouth.position.y = -0.4 - cur.open * 0.03;
      fangL.scale.y = 0.02 + cur.open;
      fangR.scale.y = 0.02 + cur.open;

      // Tongue: rest tucked up; out lolling forward and down. A squared ease
      // gives the flick a snap rather than a slide.
      const out = cur.tongue;
      const flick = out * out;
      tongue.rotation.x =
        TONGUE_REST + flick * (TONGUE_OUT - TONGUE_REST);
      tongue.position.z = TONGUE_HOME - 0.12 + out * 0.3;
      tongue.position.y = -0.42 - out * 0.02;
      tongue.scale.y = 0.7 + out * 0.3;
    },

    dispose() {
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const m = mesh.material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m?.dispose();
        }
      });
    },
  };
}
