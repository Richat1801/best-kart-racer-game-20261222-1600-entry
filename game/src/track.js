// track.js — two original circuits as closed Catmull-Rom splines.
// The centerline is pre-sampled once; every kart asks it for position, heading,
// curvature and "how far off the racing surface am I" each tick.

export const TRACKS = [
  {
    id: "ember-coast", name: "Ember Coast Circuit", tag: "Seaside sweepers · sunset",
    sky: "#f6c177", grass: "#6fae4e", grassDark: "#5f9c40", water: "#3d8fa8",
    sand: "#ecd29a", tree: "#2e6b34", treeLight: "#3f8a45",
    points: [
      [420, 1180], [380, 760], [560, 430], [940, 300], [1330, 360], [1620, 240],
      [1960, 330], [2080, 650], [1900, 900], [1980, 1210], [1650, 1400],
      [1180, 1330], [820, 1440], [520, 1360],
    ],
  },
  {
    id: "pinewood", name: "Pinewood Loop", tag: "Forest hairpins · morning",
    sky: "#bfe3f2", grass: "#5d9c4a", grassDark: "#4d8a3c", water: "#4a90b8",
    sand: "#e3d3a4", tree: "#245c2e", treeLight: "#33793d",
    points: [
      [460, 1240], [400, 820], [650, 520], [560, 300], [950, 240], [1260, 430],
      [1560, 300], [1930, 380], [2020, 760], [1720, 960], [1900, 1280],
      [1450, 1420], [1020, 1280], [700, 1430],
    ],
  },
];

const SAMPLES = 900;
export const ROAD_HALF = 86;          // half the asphalt width, world px
export const WORLD = { w: 2400, h: 1650 };

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Circuit {
  constructor(def) {
    this.def = def; this.name = def.name;
    const pts = def.points, n = pts.length, raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      const seg = Math.max(24, Math.round(SAMPLES / n));
      for (let j = 0; j < seg; j++) raw.push(catmull(p0, p1, p2, p3, j / seg));
    }
    // Resample evenly by arc length so sample index == race progress.
    const cum = [0];
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.length = cum[cum.length - 1];
    this.samples = [];
    let cursor = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const want = (i / SAMPLES) * this.length;
      while (cursor < raw.length - 1 && cum[cursor + 1] < want) cursor++;
      const a = raw[cursor % raw.length], b = raw[(cursor + 1) % raw.length];
      const span = Math.max(0.0001, cum[cursor + 1] - cum[cursor]);
      const f = Math.min(1, Math.max(0, (want - cum[cursor]) / span));
      this.samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
    }
    for (let i = 0; i < SAMPLES; i++) {
      const prev = this.samples[(i - 1 + SAMPLES) % SAMPLES], next = this.samples[(i + 1) % SAMPLES];
      const s = this.samples[i];
      const dx = next.x - prev.x, dy = next.y - prev.y, m = Math.hypot(dx, dy) || 1;
      s.tx = dx / m; s.ty = dy / m; s.nx = -s.ty; s.ny = s.tx; s.angle = Math.atan2(s.ty, s.tx);
    }
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i].angle, b = this.samples[(i + 26) % SAMPLES].angle;
      let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      this.samples[i].curve = Math.abs(d);   // how hard the road bends just ahead
    }
    this.count = SAMPLES;
    this.decor = this.buildDecor();
  }

  // Deterministic scenery: trees, tents, flags placed clear of the asphalt.
  buildDecor() {
    let seed = this.def.id === "pinewood" ? 987654 : 123456;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const items = [];
    for (let tries = 0; tries < 2600 && items.length < 340; tries++) {
      const x = 60 + rnd() * (WORLD.w - 120), y = 60 + rnd() * (WORLD.h - 120);
      const near = this.nearest(x, y);
      if (near.dist < ROAD_HALF + 42) continue;
      const kind = rnd();
      items.push({ x, y, r: 13 + rnd() * 20, kind: kind < 0.78 ? "tree" : kind < 0.9 ? "rock" : "tent", tone: rnd() });
    }
    return items;
  }

  at(index, lateral = 0) {
    const i = ((Math.round(index) % this.count) + this.count) % this.count;
    const s = this.samples[i];
    return { x: s.x + s.nx * lateral, y: s.y + s.ny * lateral, angle: s.angle, sample: s, index: i };
  }

  nearest(x, y, hint = -1) {
    let best = 0, bestD = Infinity;
    const scan = (i) => {
      const s = this.samples[((i % this.count) + this.count) % this.count];
      const d = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d < bestD) { bestD = d; best = ((i % this.count) + this.count) % this.count; }
    };
    if (hint >= 0) { for (let k = -70; k <= 70; k++) scan(hint + k); }
    else for (let i = 0; i < this.count; i += 3) scan(i), scan(i + 1), scan(i + 2);
    const s = this.samples[best];
    const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
    return { index: best, dist: Math.sqrt(bestD), lateral, sample: s };
  }

  // Item-box rows and coin arcs sit at fixed fractions of the lap.
  itemRows() { return [0.10, 0.30, 0.52, 0.74, 0.90].map((f) => Math.floor(f * this.count)); }
  coinArcs() { return [0.19, 0.41, 0.63, 0.83].map((f) => Math.floor(f * this.count)); }
}
