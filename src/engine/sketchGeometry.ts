import type { Point2D, SketchDataV2, SketchHole, SketchNode } from '../types/scene';

export interface SketchBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface SketchValidation {
  valid: boolean;
  areaMm2: number;
  selfIntersecting: boolean;
  bounds: SketchBounds;
}

const EPS = 1e-4;

/** Signed area of a 2D polygon (>0 = CCW) */
export function signedAreaPts(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/** Ensure polygon is oriented counter-clockwise (positive area) */
export function ensureCCW(pts: Point2D[]): Point2D[] {
  if (pts.length < 3) return pts;
  return signedAreaPts(pts) < 0 ? [...pts].reverse() : pts;
}

/** Remove consecutive near-duplicate points */
function dedupeClosed(pts: Point2D[], eps = EPS): Point2D[] {
  const out: Point2D[] = [];
  for (const p of pts) {
    if (out.length === 0) {
      out.push(p);
    } else {
      const prev = out[out.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) > eps) {
        out.push(p);
      }
    }
  }
  while (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= eps) {
      out.pop();
    } else {
      break;
    }
  }
  return out;
}

/**
 * Compute quadratic Bezier control point and peak handle point for an edge A -> B
 * with perpendicular bulge (mm along left-hand normal).
 * The curve passes directly through `handle` at t = 0.5.
 */
export function getEdgeCurvePoints(
  a: Point2D,
  b: Point2D,
  bulge: number
): { mid: Point2D; handle: Point2D; control: Point2D; nx: number; ny: number; len: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (len < EPS) {
    return { mid, handle: mid, control: mid, nx: 0, ny: 1, len: 0 };
  }
  const nx = -dy / len;
  const ny = dx / len;
  const handle = { x: mid.x + nx * bulge, y: mid.y + ny * bulge };
  const control = { x: mid.x + nx * (bulge * 2), y: mid.y + ny * (bulge * 2) };
  return { mid, handle, control, nx, ny, len };
}

/**
 * Resolve mirrorX symmetry into a single closed SketchNode loop.
 * When mirrorX is true, `nodes` describe one open chain on the X >= 0 side
 * (ordered from start to end); the mirrored X <= 0 side is appended in reverse
 * so the resulting closed loop is perfectly symmetric across X = 0.
 *
 * Sign check: mirroring across X = 0 flips orientation AND traversing in reverse
 * flips orientation again, so `curveBulge` keeps the exact same sign on the
 * mirrored edge B' -> A' (stored on node B').
 */
export function resolveSketchNodes(nodes: SketchNode[], mirrorX?: boolean): SketchNode[] {
  if (!mirrorX || nodes.length < 2) {
    return nodes.map((n) => ({ x: n.x, y: n.y, curveBulge: n.curveBulge ?? 0 }));
  }

  const right = nodes.map((n) => ({
    x: Math.max(0, n.x),
    y: n.y,
    curveBulge: n.curveBulge ?? 0,
  }));

  const n = right.length;
  const result: SketchNode[] = [];

  // Forward chain: right[0] .. right[n-1]
  for (let i = 0; i < n; i++) {
    const isLast = i === n - 1;
    // Last node connects horizontally across X=0 to mirror(right[n-1]) if x > 0,
    // or directly into mirror(right[n-2]) if right[n-1].x === 0
    if (isLast) {
      if (right[i].x <= 0.01) {
        // On symmetry axis: this node itself starts the mirrored edge back to mirror(right[n-2])
        result.push({
          x: 0,
          y: right[i].y,
          curveBulge: n >= 2 ? right[n - 2].curveBulge : 0,
        });
      } else {
        // Straight horizontal bridge across X=0 to mirrored last point
        result.push({ x: right[i].x, y: right[i].y, curveBulge: 0 });
      }
    } else {
      result.push({ x: right[i].x, y: right[i].y, curveBulge: right[i].curveBulge });
    }
  }

  // Mirrored chain going backwards from n-1 down to 0
  const startIdx = right[n - 1].x <= 0.01 ? n - 2 : n - 1;
  const endIdx = right[0].x <= 0.01 ? 1 : 0;

  for (let j = startIdx; j >= endIdx; j--) {
    const xMir = right[j].x <= 0.01 ? 0 : -right[j].x;
    const isClosingBridge = j === 0 && right[0].x > 0.01;
    // Edge from mirror(right[j]) -> mirror(right[j-1]) corresponds to right[j-1] -> right[j]
    const bulge = isClosingBridge ? 0 : j > 0 ? right[j - 1].curveBulge : 0;
    result.push({
      x: Number(xMir.toFixed(3)),
      y: right[j].y,
      curveBulge: bulge,
    });
  }

  return result;
}

/**
 * Expand a closed SketchNode loop into a smooth 2D polyline with:
 * - quadratic Bezier curve sampling on any edge with |curveBulge| >= 0.05 mm
 * - true circular corner fillets of radius `roundness` on sharp straight-to-straight corners,
 *   automatically clamped so thin walls never collapse or self-intersect.
 */
export function expandSketchLoop(
  loop: SketchNode[],
  roundness = 0,
  curveSegments = 20,
  filletSegments = 8
): Point2D[] {
  const n = loop.length;
  if (n < 3) return loop.map((p) => ({ x: p.x, y: p.y }));

  const rReq = Math.max(0, roundness);

  // Precompute per-vertex corner fillet geometry (only on sharp straight-to-straight vertices)
  interface FilletInfo {
    active: boolean;
    t1: Point2D;
    t2: Point2D;
    arcPts: Point2D[];
  }

  const fillets: FilletInfo[] = [];

  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n];
    const curr = loop[i];
    const next = loop[(i + 1) % n];

    const bulgeIn = prev.curveBulge ?? 0;
    const bulgeOut = curr.curveBulge ?? 0;

    if (rReq < 0.05 || Math.abs(bulgeIn) >= 0.05 || Math.abs(bulgeOut) >= 0.05) {
      fillets.push({ active: false, t1: curr, t2: curr, arcPts: [curr] });
      continue;
    }

    const vx1 = prev.x - curr.x;
    const vy1 = prev.y - curr.y;
    const vx2 = next.x - curr.x;
    const vy2 = next.y - curr.y;
    const len1 = Math.hypot(vx1, vy1);
    const len2 = Math.hypot(vx2, vy2);

    if (len1 < 0.2 || len2 < 0.2) {
      fillets.push({ active: false, t1: curr, t2: curr, arcPts: [curr] });
      continue;
    }

    const ux1 = vx1 / len1;
    const uy1 = vy1 / len1;
    const ux2 = vx2 / len2;
    const uy2 = vy2 / len2;

    const dot = Math.max(-1, Math.min(1, ux1 * ux2 + uy1 * uy2));
    const angle = Math.acos(dot);

    // Nearly straight (>176 deg) or needle (<4 deg): skip fillet
    if (angle > (176 * Math.PI) / 180 || angle < (4 * Math.PI) / 180) {
      fillets.push({ active: false, t1: curr, t2: curr, arcPts: [curr] });
      continue;
    }

    const halfAngle = angle / 2;
    const tanHalf = Math.tan(halfAngle);
    const maxD = Math.min(len1, len2) * 0.44;
    const d = Math.min(rReq / tanHalf, maxD);
    const rEff = d * tanHalf;

    if (rEff < 0.05 || d < 0.05) {
      fillets.push({ active: false, t1: curr, t2: curr, arcPts: [curr] });
      continue;
    }

    const t1 = { x: curr.x + ux1 * d, y: curr.y + uy1 * d };
    const t2 = { x: curr.x + ux2 * d, y: curr.y + uy2 * d };

    const bx = ux1 + ux2;
    const by = uy1 + uy2;
    const bLen = Math.hypot(bx, by);
    if (bLen < EPS) {
      fillets.push({ active: false, t1: curr, t2: curr, arcPts: [curr] });
      continue;
    }

    const distToCenter = rEff / Math.sin(halfAngle);
    const cx = curr.x + (bx / bLen) * distToCenter;
    const cy = curr.y + (by / bLen) * distToCenter;

    const a1 = Math.atan2(t1.y - cy, t1.x - cx);
    const a2 = Math.atan2(t2.y - cy, t2.x - cx);

    // Shortest angular sweep from a1 to a2
    let delta = a2 - a1;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;

    const steps = Math.max(3, filletSegments);
    const arcPts: Point2D[] = [];
    for (let s = 0; s <= steps; s++) {
      const a = a1 + (delta * s) / steps;
      arcPts.push({ x: cx + Math.cos(a) * rEff, y: cy + Math.sin(a) * rEff });
    }

    fillets.push({ active: true, t1, t2, arcPts });
  }

  // Assemble expanded outer polyline
  const out: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const fCurr = fillets[i];
    const curr = loop[i];
    const next = loop[(i + 1) % n];

    // Emit vertex or its fillet arc
    for (const pt of fCurr.arcPts) {
      out.push(pt);
    }

    // If edge i -> (i+1)%n is curved, sample quadratic Bezier interior points
    const bulge = curr.curveBulge ?? 0;
    if (Math.abs(bulge) >= 0.05) {
      const { control } = getEdgeCurvePoints(curr, next, bulge);
      const segs = Math.max(6, curveSegments);
      for (let s = 1; s < segs; s++) {
        const t = s / segs;
        const mt = 1 - t;
        const x = mt * mt * curr.x + 2 * mt * t * control.x + t * t * next.x;
        const y = mt * mt * curr.y + 2 * mt * t * control.y + t * t * next.y;
        out.push({ x, y });
      }
    }
  }

  return dedupeClosed(out);
}

/** Build the final outer polygon (CCW) from SketchDataV2 and corner roundness */
export function buildSketchOuterPolygon(sketchData: SketchDataV2, roundness = 0): Point2D[] {
  const loop = resolveSketchNodes(sketchData.nodes, sketchData.mirrorX);
  if (loop.length < 3) return [];
  const expanded = expandSketchLoop(loop, roundness);
  if (expanded.length < 3) return [];
  return ensureCCW(expanded);
}

/** Rotate a 2D point around origin by degrees */
function rot2D(x: number, y: number, deg: number): Point2D {
  if (!deg) return { x, y };
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: x * c - y * s, y: x * s + y * c };
}

/** Convert a single SketchHole into a closed CCW 2D polygon */
export function buildHolePolygon(hole: SketchHole): Point2D[] {
  const rot = hole.rotationDeg ?? 0;

  switch (hole.kind) {
    case 'circle': {
      const r = Math.max(0.4, (hole.diameter ?? 4.25) / 2);
      const segs = 36;
      const pts: Point2D[] = [];
      for (let i = 0; i < segs; i++) {
        const a = (i * Math.PI * 2) / segs;
        pts.push({ x: hole.x + Math.cos(a) * r, y: hole.y + Math.sin(a) * r });
      }
      return pts;
    }

    case 'slot': {
      const w = Math.max(1.0, hole.width ?? 16);
      const h = Math.max(1.0, hole.height ?? 5);
      const horizontal = w >= h;
      const r = Math.min(w, h) / 2;
      const span = Math.max(0, Math.abs(w - h));
      const halfSpan = span / 2;
      const halfSegs = 16;
      const local: Point2D[] = [];

      if (horizontal) {
        // Right semicircle (-PI/2 .. +PI/2)
        for (let i = 0; i <= halfSegs; i++) {
          const a = -Math.PI / 2 + (Math.PI * i) / halfSegs;
          local.push({ x: halfSpan + Math.cos(a) * r, y: Math.sin(a) * r });
        }
        // Left semicircle (+PI/2 .. +3PI/2)
        for (let i = 0; i <= halfSegs; i++) {
          const a = Math.PI / 2 + (Math.PI * i) / halfSegs;
          local.push({ x: -halfSpan + Math.cos(a) * r, y: Math.sin(a) * r });
        }
      } else {
        // Top semicircle (0 .. PI)
        for (let i = 0; i <= halfSegs; i++) {
          const a = (Math.PI * i) / halfSegs;
          local.push({ x: Math.cos(a) * r, y: halfSpan + Math.sin(a) * r });
        }
        // Bottom semicircle (PI .. 2PI)
        for (let i = 0; i <= halfSegs; i++) {
          const a = Math.PI + (Math.PI * i) / halfSegs;
          local.push({ x: Math.cos(a) * r, y: -halfSpan + Math.sin(a) * r });
        }
      }

      return ensureCCW(
        dedupeClosed(
          local.map((p) => {
            const rp = rot2D(p.x, p.y, rot);
            return { x: hole.x + rp.x, y: hole.y + rp.y };
          })
        )
      );
    }

    case 'rect': {
      const w = Math.max(1.0, hole.width ?? 14);
      const h = Math.max(1.0, hole.height ?? 10);
      const hw = w / 2;
      const hh = h / 2;
      const cr = Math.max(0, Math.min(hole.cornerRadius ?? 0, hw - 0.1, hh - 0.1));
      const local: Point2D[] = [];

      if (cr < 0.08) {
        local.push({ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh });
      } else {
        const perCorner = 6;
        const corners: [number, number, number, number][] = [
          [hw - cr, -hh + cr, -Math.PI / 2, 0],
          [hw - cr, hh - cr, 0, Math.PI / 2],
          [-hw + cr, hh - cr, Math.PI / 2, Math.PI],
          [-hw + cr, -hh + cr, Math.PI, Math.PI * 1.5],
        ];
        for (const [cx, cy, a0, a1] of corners) {
          for (let i = 0; i <= perCorner; i++) {
            const a = a0 + ((a1 - a0) * i) / perCorner;
            local.push({ x: cx + Math.cos(a) * cr, y: cy + Math.sin(a) * cr });
          }
        }
      }

      return ensureCCW(
        dedupeClosed(
          local.map((p) => {
            const rp = rot2D(p.x, p.y, rot);
            return { x: hole.x + rp.x, y: hole.y + rp.y };
          })
        )
      );
    }

    case 'polygon': {
      const pts = hole.points ?? [];
      if (pts.length < 3) return [];
      return ensureCCW(dedupeClosed(pts));
    }
  }
}

/** Build all valid hole polygons (CCW) */
export function buildSketchHolePolygons(holes: SketchHole[]): Point2D[][] {
  const out: Point2D[][] = [];
  for (const h of holes) {
    const poly = buildHolePolygon(h);
    if (poly.length >= 3) out.push(poly);
  }
  return out;
}

/** Compute 2D bounding box of a point list */
export function computePointsBounds(pts: Point2D[]): SketchBounds {
  if (pts.length === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/** Check if two line segments (p1-p2) and (p3-p4) properly cross */
function segmentsCross(p1: Point2D, p2: Point2D, p3: Point2D, p4: Point2D): boolean {
  const orient = (a: Point2D, b: Point2D, c: Point2D) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const o1 = orient(p1, p2, p3);
  const o2 = orient(p1, p2, p4);
  const o3 = orient(p3, p4, p1);
  const o4 = orient(p3, p4, p2);
  const eps = 1e-6;
  return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps));
}

/** Detect if a closed polygon has crossing non-adjacent edges */
export function hasSelfIntersection(pts: Point2D[]): boolean {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = pts[i];
    const a2 = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent wrap-around
      const b1 = pts[j];
      const b2 = pts[(j + 1) % n];
      if (segmentsCross(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

/** Validate a SketchDataV2 for UI warnings & build button state */
export function validateSketch(sketchData: SketchDataV2, roundness = 0): SketchValidation {
  const outer = buildSketchOuterPolygon(sketchData, roundness);
  const bounds = computePointsBounds(outer);
  const areaMm2 = Math.abs(signedAreaPts(outer));
  const selfIntersecting = outer.length >= 4 && outer.length <= 400 ? hasSelfIntersection(outer) : false;
  return {
    valid: outer.length >= 3 && areaMm2 > 0.5,
    areaMm2,
    selfIntersecting,
    bounds,
  };
}

/**
 * Center SketchDataV2 around its outer bounding-box center (or keep X=0 when mirrorX or revolve is on).
 * Returns centered SketchDataV2 plus the fallback `polygons` array (outer + holes) for backwards compatibility.
 */
export function finalizeSketchForScene(
  sketchData: SketchDataV2,
  roundness = 0
): { sketchData: SketchDataV2; polygons: Point2D[][] } {
  const mode = sketchData.mode ?? 'solid';
  const keepXAxis = Boolean(sketchData.mirrorX || mode === 'revolve');
  const outerPreview = buildSketchOuterPolygon(
    mode === 'revolve' ? { ...sketchData, mirrorX: false } : sketchData,
    roundness
  );
  const b = computePointsBounds(outerPreview);
  const cx = keepXAxis ? 0 : (b.minX + b.maxX) / 2;
  const cy = mode === 'revolve' ? b.minY : (b.minY + b.maxY) / 2;

  const r2 = (v: number) => Number(v.toFixed(2));
  const centeredNodes: SketchNode[] = sketchData.nodes.map((n) => ({
    x: keepXAxis ? Math.max(0, r2(n.x)) : r2(n.x - cx),
    y: r2(n.y - cy),
    ...(n.curveBulge && Math.abs(n.curveBulge) >= 0.05 ? { curveBulge: r2(n.curveBulge) } : {}),
  }));

  const centeredHoles: SketchHole[] = sketchData.holes.map((h) => ({
    ...h,
    x: r2(h.x - cx),
    y: r2(h.y - cy),
    ...(h.points ? { points: h.points.map((p) => ({ x: r2(p.x - cx), y: r2(p.y - cy) })) } : {}),
  }));

  const finalSketch: SketchDataV2 = {
    nodes: centeredNodes,
    holes: centeredHoles,
    mirrorX: mode === 'revolve' ? false : Boolean(sketchData.mirrorX),
    ...(mode !== 'solid' ? { mode } : {}),
    ...(mode === 'wall' ? { wallThickness: Math.max(0.8, sketchData.wallThickness ?? 3) } : {}),
  };

  const outerPoly = buildSketchOuterPolygon(finalSketch, roundness);
  const holePolys = buildSketchHolePolygons(finalSketch.holes).map((hp) => [...hp].reverse());
  const polygons = outerPoly.length >= 3 ? [outerPoly, ...holePolys] : [];

  return { sketchData: finalSketch, polygons };
}

/** Convert legacy `params.polygons` (without sketchData) into editable SketchDataV2 */
export function sketchDataFromLegacyPolygons(polygons?: Point2D[][]): SketchDataV2 {
  if (!polygons || polygons.length === 0) {
    return { nodes: [], holes: [], mirrorX: false };
  }
  const outer = polygons[0] ?? [];
  const holes: SketchHole[] = polygons.slice(1).map((poly, idx) => {
    const b = computePointsBounds(poly);
    return {
      id: `legacy_hole_${idx}_${Date.now().toString(36)}`,
      kind: 'polygon',
      x: Number(((b.minX + b.maxX) / 2).toFixed(2)),
      y: Number(((b.minY + b.maxY) / 2).toFixed(2)),
      points: poly.map((p) => ({ x: p.x, y: p.y })),
    };
  });
  return {
    nodes: outer.map((p) => ({ x: p.x, y: p.y })),
    holes,
    mirrorX: false,
  };
}

/** Convert a closed polygon in mm into an SVG `M ... L ... Z` path using a coordinate mapper */
export function polygonToSvgPath(
  pts: Point2D[],
  toSvg: (pt: Point2D) => { sx: number; sy: number }
): string {
  if (pts.length === 0) return '';
  const parts: string[] = [];
  for (let i = 0; i < pts.length; i++) {
    const { sx, sy } = toSvg(pts[i]);
    parts.push(`${i === 0 ? 'M' : 'L'}${sx.toFixed(2)},${sy.toFixed(2)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * When a user turns ON Mirror X for an existing full polygon, extract a clean
 * right-side chain (X >= 0) so the mirrored result stays non-self-intersecting.
 */
export function extractRightHalfForMirror(nodes: SketchNode[]): SketchNode[] {
  if (nodes.length === 0) return [];
  // If already entirely on the X >= 0 side, preserve order as-is
  if (nodes.every((n) => n.x >= -0.05)) {
    return nodes.map((n) => ({
      x: Math.max(0, Number(n.x.toFixed(2))),
      y: Number(n.y.toFixed(2)),
      ...(n.curveBulge && Math.abs(n.curveBulge) >= 0.05 ? { curveBulge: n.curveBulge } : {}),
    }));
  }

  // Extract contiguous chain on the X >= 0 side, inserting exact X=0 crossings
  const n = nodes.length;
  const chains: SketchNode[][] = [];
  let current: SketchNode[] = [];

  const crossY = (a: SketchNode, b: SketchNode) => {
    const t = (0 - a.x) / (b.x - a.x);
    return Number((a.y + t * (b.y - a.y)).toFixed(2));
  };

  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % n];
    const aIn = a.x >= -0.01;
    const bIn = b.x >= -0.01;

    if (aIn) {
      if (current.length === 0 || Math.hypot(current[current.length - 1].x - Math.max(0, a.x), current[current.length - 1].y - a.y) > 0.05) {
        current.push({
          x: Math.max(0, Number(a.x.toFixed(2))),
          y: Number(a.y.toFixed(2)),
          ...(bIn && a.curveBulge ? { curveBulge: a.curveBulge } : {}),
        });
      }
      if (!bIn && Math.abs(b.x - a.x) > 1e-4) {
        current.push({ x: 0, y: crossY(a, b) });
        chains.push(current);
        current = [];
      }
    } else if (bIn && Math.abs(b.x - a.x) > 1e-4) {
      current = [{ x: 0, y: crossY(a, b) }];
    }
  }
  if (current.length > 0) {
    // Merge wrap-around chain if first chain didn't start at X=0 crossing
    if (chains.length > 0 && nodes[0].x >= -0.01) {
      chains[0] = [...current, ...chains[0]];
    } else {
      chains.push(current);
    }
  }

  // Pick the longest right-side chain
  let best = chains.sort((a, b) => b.length - a.length)[0] ?? [];
  if (best.length < 2) {
    best = nodes
      .filter((p) => p.x >= 0)
      .map((p) => ({ x: Math.max(0, p.x), y: p.y }));
  }
  return best;
}

export interface SketchPresetDef {
  label: string;
  height: number;
  roundness: number;
  data: SketchDataV2;
}

export const SKETCH_PRESETS: Record<string, SketchPresetDef> = {
  'Drill Saddle': {
    label: 'Drill Saddle',
    height: 16,
    roundness: 2.5,
    data: {
      mirrorX: true,
      nodes: [
        { x: 0, y: -22 },
        { x: 38, y: -22 },
        { x: 38, y: 18 },
        { x: 22, y: 18 },
        { x: 18, y: 4, curveBulge: 4.5 },
        { x: 0, y: -6 },
      ],
      holes: [
        { id: 'ds_h1', kind: 'circle', x: -30, y: 0, diameter: 4.25, screwSize: 'M4' },
        { id: 'ds_h2', kind: 'circle', x: 30, y: 0, diameter: 4.25, screwSize: 'M4' },
      ],
    },
  },
  'Mounting Plate': {
    label: 'Mounting Plate',
    height: 5,
    roundness: 5,
    data: {
      mirrorX: false,
      nodes: [
        { x: -40, y: -25 },
        { x: 40, y: -25 },
        { x: 40, y: 25 },
        { x: -40, y: 25 },
      ],
      holes: [
        { id: 'mp_1', kind: 'circle', x: -32, y: -17, diameter: 4.25, screwSize: 'M4' },
        { id: 'mp_2', kind: 'circle', x: 32, y: -17, diameter: 4.25, screwSize: 'M4' },
        { id: 'mp_3', kind: 'circle', x: 32, y: 17, diameter: 4.25, screwSize: 'M4' },
        { id: 'mp_4', kind: 'circle', x: -32, y: 17, diameter: 4.25, screwSize: 'M4' },
        { id: 'mp_slot', kind: 'slot', x: 0, y: 0, width: 26, height: 8, rotationDeg: 0 },
      ],
    },
  },
  'L-Bracket': {
    label: 'L-Bracket',
    height: 18,
    roundness: 2,
    data: {
      mirrorX: false,
      nodes: [
        { x: -30, y: -25 },
        { x: 30, y: -25 },
        { x: 30, y: -15 },
        { x: -18, y: -15 },
        { x: -18, y: 25 },
        { x: -30, y: 25 },
      ],
      holes: [],
    },
  },
  'Wall Flange': {
    label: 'Wall Flange',
    height: 8,
    roundness: 3,
    data: {
      mirrorX: true,
      nodes: [
        { x: 0, y: -16 },
        { x: 42, y: -16 },
        { x: 42, y: 12 },
        { x: 20, y: 12 },
        { x: 16, y: 26 },
        { x: 0, y: 26 },
      ],
      holes: [
        { id: 'wf_1', kind: 'circle', x: -32, y: -2, diameter: 4.25, screwSize: 'M4' },
        { id: 'wf_2', kind: 'circle', x: 32, y: -2, diameter: 4.25, screwSize: 'M4' },
        { id: 'wf_3', kind: 'circle', x: 0, y: 10, diameter: 14 },
      ],
    },
  },
  'U-Channel': {
    label: 'U-Channel',
    height: 20,
    roundness: 1.5,
    data: {
      mirrorX: true,
      nodes: [
        { x: 0, y: -20 },
        { x: 30, y: -20 },
        { x: 30, y: 20 },
        { x: 20, y: 20 },
        { x: 20, y: -10 },
        { x: 0, y: -10 },
      ],
      holes: [],
    },
  },
  'Hook Arm': {
    label: 'Hook Arm',
    height: 14,
    roundness: 2.5,
    data: {
      mirrorX: false,
      nodes: [
        { x: -25, y: -25 },
        { x: -15, y: -25 },
        { x: -15, y: 10 },
        { x: 15, y: 10 },
        { x: 15, y: 0 },
        { x: 25, y: 0 },
        { x: 25, y: 20 },
        { x: -25, y: 20 },
      ],
      holes: [],
    },
  },
};

