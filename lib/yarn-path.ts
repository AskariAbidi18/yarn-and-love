// Geometry for the scroll-linked yarn strand. Everything here is pure (no DOM),
// so the component only has to measure rectangles and render the result.

export type XY = { x: number; y: number }
/** A waypoint. `at` is the page Y at which the leading end of the yarn should reach it. */
export type Waypoint = XY & { at: number }
export type Rect = { x: number; y: number; w: number; h: number; r: number; b: number }

export type YarnLayout = {
  W: number
  H: number
  heroArt?: Rect
  heroCopy?: Rect
  strip?: Rect
  shop?: Rect
  grid?: Rect
  storyImg?: Rect
  storyCopy?: Rect
  banner?: Rect
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y)

/** Centripetal Catmull-Rom spline through the points, expressed as cubic Bezier segments. */
export function buildCurve(points: XY[]) {
  const segments: [XY, XY, XY, XY][] = []
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]
    const p2 = points[i + 1]
    const p0 = points[i - 1] ?? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y }
    const p3 = points[i + 2] ?? { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y }
    const d1 = Math.sqrt(dist(p0, p1)) + 1e-3
    const d2 = Math.sqrt(dist(p1, p2)) + 1e-3
    const d3 = Math.sqrt(dist(p2, p3)) + 1e-3
    const b1 = {
      x: (d1 * d1 * p2.x - d2 * d2 * p0.x + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1.x) / (3 * d1 * (d1 + d2)),
      y: (d1 * d1 * p2.y - d2 * d2 * p0.y + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * p1.y) / (3 * d1 * (d1 + d2)),
    }
    const b2 = {
      x: (d3 * d3 * p1.x - d2 * d2 * p3.x + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2.x) / (3 * d3 * (d3 + d2)),
      y: (d3 * d3 * p1.y - d2 * d2 * p3.y + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * p2.y) / (3 * d3 * (d3 + d2)),
    }
    segments.push([p1, b1, b2, p2])
  }

  const f = (n: number) => Math.round(n * 10) / 10
  let d = points.length ? `M${f(points[0].x)} ${f(points[0].y)}` : ''
  const lengths = segments.map(([p0, p1, p2, p3]) => {
    d += `C${f(p1.x)} ${f(p1.y)} ${f(p2.x)} ${f(p2.y)} ${f(p3.x)} ${f(p3.y)}`
    let length = 0
    let prev = p0
    for (let s = 1; s <= 16; s++) {
      const t = s / 16
      const u = 1 - t
      const cur = {
        x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
        y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
      }
      length += dist(prev, cur)
      prev = cur
    }
    return length
  })
  return { d, lengths }
}

/**
 * Maps a page Y (the "reading line") to a 0..1 fraction of the strand's length,
 * interpolating between waypoints so loops and hearts draw smoothly as you scroll.
 */
export function makeProgress(points: Waypoint[], lengths: number[]) {
  const ats = points.map((p) => p.at)
  for (let i = 0; i < ats.length; i++) ats[i] = Math.max(ats[i], (ats[i - 1] ?? -Infinity) + 0.01)
  const cumulative = [0]
  for (const length of lengths) cumulative.push(cumulative[cumulative.length - 1] + length)
  const total = cumulative[cumulative.length - 1] || 1
  return (T: number) => {
    if (!ats.length || T <= ats[0]) return 0
    if (T >= ats[ats.length - 1]) return 1
    let k = 0
    while (k < ats.length - 2 && T >= ats[k + 1]) k++
    const f = (T - ats[k]) / (ats[k + 1] - ats[k])
    return (cumulative[k] + f * lengths[k]) / total
  }
}

/** Deterministic PRNG so stray fibres do not jump between renders. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A loose fibre that follows the strand but wanders a few pixels away from it. */
export function jitterPoints(points: XY[], amplitude: number, seed: number): XY[] {
  const rand = mulberry32(seed)
  return points.map((p) => ({ x: p.x + (rand() - 0.5) * 2 * amplitude, y: p.y + (rand() - 0.5) * 2 * amplitude }))
}

function addLoop(out: Waypoint[], cx: number, cy: number, r: number, startDeg: number, at0: number, at1: number, dir = 1) {
  const steps = 9
  for (let i = 0; i <= steps; i++) {
    const a = ((startDeg + dir * (i / steps) * 400) * Math.PI) / 180
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.92, at: at0 + (at1 - at0) * (i / steps) })
  }
}

function addHeart(out: Waypoint[], cx: number, cy: number, width: number, at0: number, at1: number) {
  const k = width / 32
  const steps = 14
  for (let i = 0; i <= steps; i++) {
    const t = Math.PI + (i / steps) * Math.PI * 2
    const yUp = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
    out.push({
      x: cx + k * 16 * Math.pow(Math.sin(t), 3),
      y: cy - k * (yUp - 2.5),
      at: at0 + (at1 - at0) * (i / steps),
    })
  }
}

function desktopPath(L: Required<Pick<YarnLayout, 'W' | 'H' | 'heroArt' | 'grid' | 'storyImg' | 'banner'>> & YarnLayout): Waypoint[] {
  const { W, heroArt: HA, grid: G, storyImg: SI, banner: B } = L
  const SS = L.shop ?? G
  const HC = L.heroCopy
  const out: Waypoint[] = []
  const p = (x: number, y: number, at = y) => out.push({ x: clamp(x, 10, W - 10), y, at })

  const gx = HC ? (HC.r + HA.x) / 2 : HA.x - 50
  const rx = Math.min(W - 14, SS.r + 30)
  const lx = Math.max(14, SS.x - 30)
  const strip = L.strip ?? { y: HA.b + 70, h: 90 }
  const copyLeft = L.storyCopy ? L.storyCopy.x : SI.r + 90
  const gapX = (SI.r + copyLeft) / 2

  // Hero: a loose end curls in the gap beside the flowers, then runs under them.
  p(gx + 44, HA.y + HA.h * 0.04, HA.y - 140)
  p(gx + 4, HA.y + HA.h * 0.17, HA.y - 40)
  addLoop(out, gx - 8, HA.y + HA.h * 0.36, 30, -125, HA.y + HA.h * 0.2, HA.y + HA.h * 0.5)
  p(gx + 12, HA.y + HA.h * 0.66)
  p(gx - 4, HA.b - 6)
  p(gx + (rx - gx) * 0.35, HA.b + 34)
  p(gx + (rx - gx) * 0.78, HA.b + 28)

  // Product section: down the right gutter, threaded between toolbar and cards, back down the left.
  p(rx, strip.y + strip.h * 0.5)
  p(rx - 8, SS.y + 70)
  p(rx + 2, G.y - 70)
  p(rx - 90, G.y - 14)
  p(W * 0.62, G.y - 10)
  p(W * 0.36, G.y - 12)
  p(lx + 40, G.y - 8)
  p(lx, G.y + 44)
  p(lx + 4, G.y + G.h * 0.5)
  p(lx - 2, G.b - 30)
  p(W * 0.3, SS.b - 52)
  addHeart(out, W * 0.5, SS.b - 52, 42, SS.b - 70, SS.b - 20)

  // Story: wraps loosely around the left and underside of the arch image, then drops through the gap.
  p(SI.x - 30, SI.y + SI.h * 0.1)
  p(SI.x - 36, SI.y + SI.h * 0.5)
  p(SI.x + SI.w * 0.2, SI.b + 24)
  p(SI.x + SI.w * 0.7, SI.b + 28)
  p(gapX, SI.b + 52)
  p(gapX + 10, B.y - 26)

  // Custom order: lands in the banner and ties off in a small heart.
  p(B.x + B.w * 0.5, B.y + B.h * 0.2)
  addHeart(out, B.x + B.w * 0.6, B.y + B.h * 0.5, 54, B.y + B.h * 0.25, B.y + B.h * 0.75)
  p(B.x + B.w * 0.6 + 36, B.y + B.h * 0.5 + 56, B.y + B.h * 0.8)
  return out
}

function mobilePath(L: Required<Pick<YarnLayout, 'W' | 'H' | 'heroArt' | 'grid' | 'storyImg' | 'banner'>> & YarnLayout): Waypoint[] {
  const { W, heroArt: HA, grid: G, storyImg: SI, banner: B } = L
  const SS = L.shop ?? G
  const out: Waypoint[] = []
  const rx = W - 10
  const lx = 10
  const p = (x: number, y: number, at = y) => out.push({ x: clamp(x, 6, W - 6), y, at })
  const strip = L.strip ?? { y: HA.b + 60, h: 78 }

  p(rx - 18, HA.y + HA.h * 0.02, HA.y - 80)
  p(rx, HA.y + HA.h * 0.3)
  p(rx - 4, HA.y + HA.h * 0.7)
  p(rx, HA.b + 8)
  p(rx, strip.y + strip.h * 0.5)
  p(rx - 8, strip.y + strip.h + 12)
  p(W * 0.5, SS.y + 28)
  p(lx + 6, SS.y + 54)
  p(lx, G.y - 8)
  p(lx + 3, G.y + G.h * 0.3)
  p(lx, G.y + G.h * 0.7)
  p(lx + 2, G.b - 10)
  p(W * 0.35, SS.b - 44)
  addHeart(out, W * 0.5, SS.b - 44, 30, SS.b - 58, SS.b - 24)
  p(W * 0.8, SI.y + 10)
  p(rx, SI.y + SI.h * 0.35)
  p(rx - 3, SI.b + 4)
  p(rx, B.y - 22)
  p(rx - 26, B.y + 40)
  addHeart(out, rx - 40, B.y + 56, 26, B.y + 44, B.y + 80)
  return out
}

/** A gentle serpentine used if the expected sections cannot be found. */
function fallbackPath({ W, H }: YarnLayout): Waypoint[] {
  const out: Waypoint[] = []
  const rows = Math.max(3, Math.round(H / 500))
  for (let i = 0; i <= rows; i++) {
    const y = 60 + ((H - 160) * i) / rows
    out.push({ x: i % 2 ? W - 14 : 14, y, at: y })
  }
  return out
}

export function buildWaypoints(layout: YarnLayout, mobile: boolean): Waypoint[] {
  const { heroArt, grid, storyImg, banner } = layout
  if (!heroArt || !grid || !storyImg || !banner) return fallbackPath(layout)
  const complete = { ...layout, heroArt, grid, storyImg, banner }
  return mobile ? mobilePath(complete) : desktopPath(complete)
}
