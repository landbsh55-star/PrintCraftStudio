import * as THREE from 'three';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import helvetikerBoldJson from 'three/examples/fonts/helvetiker_bold.typeface.json';
import helvetikerRegularJson from 'three/examples/fonts/helvetiker_regular.typeface.json';
import Module from 'manifold-3d';
import type { ManifoldToplevel, Manifold as ManifoldType, CrossSection as CrossSectionType } from 'manifold-3d';
import {
  FIT_CLEARANCE_MM,
  type CustomMeshData,
  type ObjectMetrics,
  type Point2D,
  type SceneObject,
  type ShapeParams,
  type Vec3,
} from '../types/scene';
import { SCREW_SPECS } from './shapeCatalog';
import { buildSketchHolePolygons, buildSketchOuterPolygon } from './sketchGeometry';

let wasmPromise: Promise<ManifoldToplevel> | null = null;
let wasmInstance: ManifoldToplevel | null = null;

const fontLoader = new FontLoader();
const boldFont = fontLoader.parse(helvetikerBoldJson as any);
const regularFont = fontLoader.parse(helvetikerRegularJson as any);

/** Initialize Manifold-3D WASM cleanly in Electron, browser dev, or Node test environments */
export async function initManifoldEngine(): Promise<ManifoldToplevel> {
  if (wasmInstance) return wasmInstance;
  if (!wasmPromise) {
    wasmPromise = (async () => {
      let options: Record<string, unknown> = {};
      if (typeof window !== 'undefined' && window.electronAPI?.readManifoldWasm) {
        const bytes = await window.electronAPI.readManifoldWasm();
        options = { wasmBinary: bytes };
      } else if (typeof window !== 'undefined') {
        options = {
          locateFile: (file: string) => `./${file}`,
        };
      }
      const mod = await (Module as any)(options);
      mod.setup();
      wasmInstance = mod as ManifoldToplevel;
      return wasmInstance;
    })();
  }
  return wasmPromise;
}

export function getManifoldSync(): ManifoldToplevel {
  if (!wasmInstance) {
    throw new Error('Manifold engine not initialized yet. Call initManifoldEngine() first.');
  }
  return wasmInstance;
}

/** Create a 2D rounded rectangle polygon (CCW) centered at (0,0) */
function makeRoundedRectContour(w: number, d: number, r: number, segs = 24): [number, number][] {
  const hw = Math.max(0.2, w / 2);
  const hd = Math.max(0.2, d / 2);
  const cr = Math.max(0, Math.min(r, hw - 0.05, hd - 0.05));
  if (cr < 0.05) {
    return [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ];
  }
  const perCorner = Math.max(3, Math.round(segs / 4));
  const pts: [number, number][] = [];
  const corners: [number, number, number, number][] = [
    [hw - cr, -hd + cr, -Math.PI / 2, 0],
    [hw - cr, hd - cr, 0, Math.PI / 2],
    [-hw + cr, hd - cr, Math.PI / 2, Math.PI],
    [-hw + cr, -hd + cr, Math.PI, Math.PI * 1.5],
  ];
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= perCorner; i++) {
      const a = a0 + ((a1 - a0) * i) / perCorner;
      pts.push([cx + Math.cos(a) * cr, cy + Math.sin(a) * cr]);
    }
  }
  return pts;
}

/** Build a printable involute-style spur gear contour (CCW) centered at (0,0) */
function makeSpurGearContour(teeth: number, moduleSize: number): [number, number][] {
  const z = Math.max(6, Math.min(80, Math.round(teeth)));
  const m = Math.max(0.5, Math.min(10, moduleSize));
  const pitchR = (z * m) / 2;
  const outerR = pitchR + m * 0.95;
  const rootR = Math.max(1.2, pitchR - m * 1.15);
  const step = (Math.PI * 2) / z;
  const pts: [number, number][] = [];

  for (let i = 0; i < z; i++) {
    const a = i * step;
    const a0 = a;
    const a1 = a + step * 0.16;
    const a2 = a + step * 0.30;
    const a3 = a + step * 0.50;
    const a4 = a + step * 0.64;
    const a5 = a + step * 0.80;

    pts.push([Math.cos(a0) * rootR, Math.sin(a0) * rootR]);
    pts.push([Math.cos(a1) * rootR, Math.sin(a1) * rootR]);
    pts.push([Math.cos(a2) * pitchR, Math.sin(a2) * pitchR]);
    pts.push([Math.cos(a2 + step * 0.06) * outerR, Math.sin(a2 + step * 0.06) * outerR]);
    pts.push([Math.cos(a3) * outerR, Math.sin(a3) * outerR]);
    pts.push([Math.cos(a3 + step * 0.06) * pitchR, Math.sin(a3 + step * 0.06) * pitchR]);
    pts.push([Math.cos(a4) * rootR, Math.sin(a4) * rootR]);
    pts.push([Math.cos(a5) * rootR, Math.sin(a5) * rootR]);
  }
  return pts;
}

/** Compute signed 2D polygon area (>0 means CCW) */
function signedArea2D(pts: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area * 0.5;
}

/** Build 2D CrossSection from Three.js Font shapes for offline watertight 3D text */
function buildTextManifold(M: ManifoldToplevel, params: ShapeParams): ManifoldType {
  const rawText = (params.text ?? 'TOOLS').trim() || 'A';
  const fontSize = Math.max(4, Math.min(120, params.fontSize ?? 16));
  const thickness = Math.max(0.6, Math.min(80, params.height ?? 4));
  const font = params.bold === false ? regularFont : boldFont;

  const shapes = font.generateShapes(rawText, fontSize);
  const contours: [number, number][][] = [];

  for (const shape of shapes) {
    const outerPts = shape.getPoints(10).map((p) => [p.x, p.y] as [number, number]);
    if (outerPts.length >= 3) {
      if (signedArea2D(outerPts) < 0) outerPts.reverse();
      contours.push(outerPts);
    }
    for (const hole of shape.holes) {
      const holePts = hole.getPoints(10).map((p) => [p.x, p.y] as [number, number]);
      if (holePts.length >= 3) {
        if (signedArea2D(holePts) > 0) holePts.reverse();
        contours.push(holePts);
      }
    }
  }

  if (contours.length === 0) {
    return M.Manifold.cube([20, 8, thickness], true).translate([0, 0, thickness / 2]);
  }

  const cs = new M.CrossSection(contours, 'NonZero');
  const b = cs.bounds();
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const centered = cs.translate([-cx, -cy]);
  cs.delete();
  const solid = centered.extrude(thickness);
  centered.delete();
  return solid;
}

/** Center any manifold in X/Y and rest its bottom flat at Z = 0 */
function groundAndCenter(M: ManifoldToplevel, m: ManifoldType): ManifoldType {
  void M;
  const b = m.boundingBox();
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const minZ = b.min[2];
  const res = m.translate([-cx, -cy, -minZ]);
  m.delete();
  return res;
}

/** Build a 2D annular arc band centered at (0,0) around centerAngleRad */
function makeArcBandContour(
  innerR: number,
  outerR: number,
  centerAngleRad: number,
  arcDeg: number,
  segs = 40
): [number, number][] {
  const halfRad = (Math.max(15, Math.min(345, arcDeg)) * Math.PI) / 360;
  const steps = Math.max(8, Math.round((segs * arcDeg) / 360));
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = centerAngleRad - halfRad + (2 * halfRad * i) / steps;
    pts.push([Math.cos(a) * outerR, Math.sin(a) * outerR]);
  }
  for (let i = steps; i >= 0; i--) {
    const a = centerAngleRad - halfRad + (2 * halfRad * i) / steps;
    pts.push([Math.cos(a) * innerR, Math.sin(a) * innerR]);
  }
  return pts;
}

/** Build a local-space Manifold centered in X/Y with its bottom resting at Z = 0 */
export function buildLocalManifold(obj: SceneObject): ManifoldType {
  const M = getManifoldSync();
  const p = obj.params;

  switch (obj.kind) {
    case 'box': {
      const w = Math.max(0.5, p.width ?? 40);
      const d = Math.max(0.5, p.depth ?? 30);
      const h = Math.max(0.5, p.height ?? 20);
      const raw = M.Manifold.cube([w, d, h], true);
      const res = raw.translate([0, 0, h / 2]);
      raw.delete();
      return res;
    }

    case 'roundedBox': {
      const w = Math.max(1, p.width ?? 50);
      const d = Math.max(1, p.depth ?? 36);
      const h = Math.max(0.5, p.height ?? 20);
      const cr = Math.max(0, p.cornerRadius ?? 5);
      const segs = Math.max(12, Math.min(64, p.segments ?? 24));
      const contour = makeRoundedRectContour(w, d, cr, segs);
      const cs = new M.CrossSection([contour], 'Positive');
      const res = cs.extrude(h);
      cs.delete();
      return res;
    }

    case 'chamferBox': {
      const w = Math.max(4, p.width ?? 45);
      const d = Math.max(4, p.depth ?? 35);
      const h = Math.max(3, p.height ?? 22);
      const bev = Math.max(0.4, Math.min(p.bevel ?? 3, Math.min(w, d, h) * 0.42));
      const eps = 0.05;
      const bot = M.Manifold.cube([w - 2 * bev, d - 2 * bev, eps], true).translate([0, 0, eps / 2]);
      const mid = M.Manifold.cube([w, d, Math.max(eps, h - 2 * bev)], true).translate([0, 0, h / 2]);
      const top = M.Manifold.cube([w - 2 * bev, d - 2 * bev, eps], true).translate([0, 0, h - eps / 2]);
      const hulled = M.Manifold.hull([bot, mid, top]);
      bot.delete();
      mid.delete();
      top.delete();
      return groundAndCenter(M, hulled);
    }

    case 'filletBlock': {
      const w = Math.max(6, p.width ?? 50);
      const d = Math.max(6, p.depth ?? 34);
      const h = Math.max(4, p.height ?? 22);
      const r = Math.max(0.8, Math.min(p.cornerRadius ?? 5, Math.min(w, d, h) * 0.45));
      const ix = Math.max(0.1, w / 2 - r);
      const iy = Math.max(0.1, d / 2 - r);
      const zLow = r;
      const zHigh = Math.max(r + 0.1, h - r);
      const baseSphere = M.Manifold.sphere(r, 20);
      const corners: ManifoldType[] = [];
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          corners.push(baseSphere.translate([sx * ix, sy * iy, zLow]));
          corners.push(baseSphere.translate([sx * ix, sy * iy, zHigh]));
        }
      }
      baseSphere.delete();
      const hulled = M.Manifold.hull(corners);
      corners.forEach((c) => c.delete());
      return groundAndCenter(M, hulled);
    }

    case 'halfCylinder': {
      const r = Math.max(1, (p.diameter ?? 28) / 2);
      const h = Math.max(0.5, p.height ?? 30);
      const segs = Math.max(16, Math.min(96, p.segments ?? 40));
      const full = M.Manifold.cylinder(h, r, r, segs, false);
      const half = full.trimByPlane([0, 1, 0], 0);
      full.delete();
      return groundAndCenter(M, half);
    }

    case 'cradle': {
      const innerR = Math.max(3, (p.innerDiameter ?? 44) / 2);
      const wt = Math.max(1.5, Math.min(20, p.wallThickness ?? 5));
      const outerR = innerR + wt;
      const arcDeg = Math.max(45, Math.min(310, p.arcAngle ?? 200));
      const len = Math.max(4, p.depth ?? 36);
      const segs = Math.max(24, Math.min(72, p.segments ?? 48));

      // Center arc at -PI/2 so U opening faces +Y -> rotates to +Z (straight up!)
      const contour = makeArcBandContour(innerR, outerR, -Math.PI / 2, arcDeg, segs);
      let cs: CrossSectionType = new M.CrossSection([contour], 'Positive');

      // Smooth rounded tips on both open ends of the C-clip / cradle
      const halfRad = (arcDeg * Math.PI) / 360;
      const midR = innerR + wt / 2;
      const capR = wt / 2;
      const aLeft = -Math.PI / 2 - halfRad;
      const aRight = -Math.PI / 2 + halfRad;
      const capL = M.CrossSection.circle(capR, 16).translate([Math.cos(aLeft) * midR, Math.sin(aLeft) * midR]);
      const capRcs = M.CrossSection.circle(capR, 16).translate([Math.cos(aRight) * midR, Math.sin(aRight) * midR]);
      const smoothCs = M.CrossSection.union([cs, capL, capRcs]);
      cs.delete();
      capL.delete();
      capRcs.delete();
      cs = smoothCs;

      const ext = cs.extrude(len, 0, 0, [1, 1], true);
      cs.delete();
      const upright = ext.rotate([90, 0, 0]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'curvedElbow': {
      const outerR = Math.max(2, (p.diameter ?? 20) / 2);
      const isHollow = p.hollow !== false;
      const innerR = isHollow ? Math.max(0.8, Math.min(outerR - 1.0, (p.innerDiameter ?? 12) / 2)) : 0;
      const bendR = Math.max(outerR + 2, p.bendRadius ?? 24);
      const angle = Math.max(15, Math.min(300, p.arcAngle ?? 90));
      const segs = Math.max(16, Math.min(64, p.segments ?? 36));

      let profile: CrossSectionType = M.CrossSection.circle(outerR, 28);
      if (isHollow && innerR > 0.4) {
        const hole = M.CrossSection.circle(innerR, 24);
        const ring = profile.subtract(hole);
        profile.delete();
        hole.delete();
        profile = ring;
      }
      const shifted = profile.translate([bendR, 0]);
      profile.delete();
      const swept = shifted.revolve(segs, angle);
      shifted.delete();
      return groundAndCenter(M, swept);
    }

    case 'slot': {
      const w = Math.max(6, p.width ?? 52);
      const d = Math.max(3, p.depth ?? 18);
      const h = Math.max(0.8, p.height ?? 12);
      const segs = Math.max(16, Math.min(64, p.segments ?? 32));
      const r = Math.min(w, d) / 2;
      const span = Math.max(0, Math.abs(w - d));
      const horizontal = w >= d;
      const c1 = M.CrossSection.circle(r, segs).translate(horizontal ? [-span / 2, 0] : [0, -span / 2]);
      const c2 = M.CrossSection.circle(r, segs).translate(horizontal ? [span / 2, 0] : [0, span / 2]);
      const pill = M.CrossSection.hull([c1, c2]);
      c1.delete();
      c2.delete();
      const solid = pill.extrude(h);
      pill.delete();
      return solid;
    }

    case 'arch': {
      const w = Math.max(12, p.width ?? 54);
      const d = Math.max(4, p.depth ?? 24);
      const h = Math.max(10, p.height ?? 34);
      const wt = Math.max(1.5, Math.min(w * 0.35, h * 0.45, p.wallThickness ?? 6));
      const segs = Math.max(20, Math.min(64, p.segments ?? 40));

      const outerR = w / 2;
      const legH = Math.max(1, h - outerR);
      const innerR = Math.max(2, outerR - wt);

      const outerPts: [number, number][] = [[outerR, 0]];
      for (let i = 0; i <= segs; i++) {
        const a = (Math.PI * i) / segs;
        outerPts.push([Math.cos(a) * outerR, legH + Math.sin(a) * outerR]);
      }
      outerPts.push([-outerR, 0]);
      if (signedArea2D(outerPts) < 0) outerPts.reverse();

      const innerPts: [number, number][] = [[innerR, -1]];
      for (let i = 0; i <= segs; i++) {
        const a = (Math.PI * i) / segs;
        innerPts.push([Math.cos(a) * innerR, legH + Math.sin(a) * innerR]);
      }
      innerPts.push([-innerR, -1]);
      if (signedArea2D(innerPts) < 0) innerPts.reverse();

      const outerCs = new M.CrossSection([outerPts], 'Positive');
      const innerCs = new M.CrossSection([innerPts], 'Positive');
      const archCs = outerCs.subtract(innerCs);
      outerCs.delete();
      innerCs.delete();
      const ext = archCs.extrude(d, 0, 0, [1, 1], true);
      archCs.delete();
      const upright = ext.rotate([90, 0, 0]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'curvedHandle': {
      const span = Math.max(24, p.width ?? 80);
      const rise = Math.max(12, p.height ?? 26);
      const gripT = Math.max(3, Math.min(rise * 0.45, p.wallThickness ?? 8));
      const depth = Math.max(4, p.depth ?? 14);
      const segs = Math.max(20, Math.min(64, p.segments ?? 36));

      const rxOut = span / 2;
      const ryOut = rise;
      const rxIn = Math.max(4, rxOut - gripT);
      const ryIn = Math.max(4, ryOut - gripT);

      const outerPts: [number, number][] = [];
      for (let i = 0; i <= segs; i++) {
        const a = (Math.PI * i) / segs;
        outerPts.push([Math.cos(a) * rxOut, Math.sin(a) * ryOut]);
      }
      if (signedArea2D(outerPts) < 0) outerPts.reverse();

      const innerPts: [number, number][] = [[rxIn, -1]];
      for (let i = 0; i <= segs; i++) {
        const a = (Math.PI * i) / segs;
        innerPts.push([Math.cos(a) * rxIn, Math.sin(a) * ryIn]);
      }
      innerPts.push([-rxIn, -1]);
      if (signedArea2D(innerPts) < 0) innerPts.reverse();

      const outerCs = new M.CrossSection([outerPts], 'Positive');
      const innerCs = new M.CrossSection([innerPts], 'Positive');
      const handleCs = outerCs.subtract(innerCs);
      outerCs.delete();
      innerCs.delete();

      const ext = handleCs.extrude(depth, 0, 0, [1, 1], true);
      handleCs.delete();
      const upright = ext.rotate([90, 0, 0]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'curvedWall': {
      const innerR = Math.max(4, (p.innerDiameter ?? 60) / 2);
      const wt = Math.max(1.2, Math.min(30, p.wallThickness ?? 4));
      const arcDeg = Math.max(15, Math.min(340, p.arcAngle ?? 120));
      const h = Math.max(1, p.height ?? 24);
      const segs = Math.max(20, Math.min(72, p.segments ?? 40));

      const contour = makeArcBandContour(innerR, innerR + wt, Math.PI / 2, arcDeg, segs);
      const cs = new M.CrossSection([contour], 'Positive');
      const solid = cs.extrude(h);
      cs.delete();
      return groundAndCenter(M, solid);
    }

    case 'taperAdapter': {
      const w = Math.max(8, p.width ?? 50);
      const d = Math.max(8, p.depth ?? 50);
      const topR = Math.max(3, (p.topDiameter ?? 34) / 2);
      const h = Math.max(6, p.height ?? 36);
      const wt = Math.max(1.2, Math.min(10, p.wallThickness ?? 3));
      const isHollow = p.hollow !== false;

      const makeLoft = (bw: number, bd: number, tr: number, z0: number, z1: number) => {
        const eps = 0.08;
        const botContour = makeRoundedRectContour(bw, bd, Math.min(bw, bd) * 0.12, 24);
        const botCs = new M.CrossSection([botContour], 'Positive');
        const botSlice = botCs.extrude(eps).translate([0, 0, z0]);
        botCs.delete();

        const topSlice = M.Manifold.cylinder(eps, tr, tr, 40, false).translate([0, 0, z1 - eps]);
        const loft = M.Manifold.hull([botSlice, topSlice]);
        botSlice.delete();
        topSlice.delete();
        return loft;
      };

      const outer = makeLoft(w, d, topR, 0, h);
      if (!isHollow || w <= wt * 2.4 || d <= wt * 2.4 || topR <= wt + 1) {
        return groundAndCenter(M, outer);
      }
      const inner = makeLoft(w - wt * 2, d - wt * 2, topR - wt, -0.8, h + 0.8);
      const shell = outer.subtract(inner);
      outer.delete();
      inner.delete();
      return groundAndCenter(M, shell);
    }

    case 'ribBrace': {
      const w = Math.max(6, p.width ?? 32);
      const h = Math.max(6, p.height ?? 32);
      const t = Math.max(1.6, p.depth ?? 5);

      const tri: [number, number][] = [
        [0, 0],
        [w, 0],
        [0, h],
      ];
      const triCs = new M.CrossSection([tri], 'Positive');

      // Concave fillet arc centered at (w, h) scaled smoothly to leave strong feet
      const cutRx = w * 0.72;
      const cutRy = h * 0.72;
      const arcPts: [number, number][] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const a = (i * Math.PI * 2) / steps;
        arcPts.push([w + Math.cos(a) * cutRx, h + Math.sin(a) * cutRy]);
      }
      const cutCs = new M.CrossSection([arcPts], 'Positive');
      const braceCs = triCs.subtract(cutCs);
      triCs.delete();
      cutCs.delete();

      const ext = braceCs.extrude(t, 0, 0, [1, 1], true);
      braceCs.delete();
      const upright = ext.rotate([90, 0, 0]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'keyholeSlot': {
      const headR = Math.max(2.5, (p.diameter ?? 9.5) / 2);
      const neckR = Math.max(1.2, Math.min(headR - 0.6, (p.innerDiameter ?? 4.8) / 2));
      const len = Math.max(4, p.slotLength ?? 14);
      const h = Math.max(3, p.height ?? 10);

      // Through-slot: entry circle at bottom + narrow vertical slot going up
      const entry = M.CrossSection.circle(headR, 28).translate([0, -len / 2]);
      const topCap = M.CrossSection.circle(neckR, 24).translate([0, len / 2]);
      const neckRect = M.CrossSection.square([neckR * 2, len], true);
      const frontCs = M.CrossSection.union([entry, topCap, neckRect]);
      entry.delete();
      topCap.delete();
      neckRect.delete();

      // Rear recessed pocket for the screw head to slide up behind the wall
      const rearTop = M.CrossSection.circle(headR, 28).translate([0, len / 2]);
      const rearRect = M.CrossSection.square([headR * 2, len], true);
      const rearEntry = M.CrossSection.circle(headR, 28).translate([0, -len / 2]);
      const rearCs = M.CrossSection.union([rearEntry, rearTop, rearRect]);
      rearEntry.delete();
      rearTop.delete();
      rearRect.delete();

      const frontH = h * 0.52;
      const rearH = h - frontH;
      const frontSolid = frontCs.extrude(frontH);
      const rearSolid = rearCs.extrude(rearH + 0.2).translate([0, 0, frontH - 0.2]);
      frontCs.delete();
      rearCs.delete();

      const combined = frontSolid.add(rearSolid);
      frontSolid.delete();
      rearSolid.delete();
      return groundAndCenter(M, combined);
    }

    case 'tSlotRail': {
      const w = Math.max(6, p.width ?? 24);
      const d = Math.max(6, p.depth ?? 45);
      const h = Math.max(4, p.height ?? 10);
      const neckW = Math.max(2, w * Math.max(0.25, Math.min(0.8, p.neckRatio ?? 0.55)));
      const flangeH = h * 0.48;
      const stemH = h - flangeH;

      const profile: [number, number][] = [
        [-neckW / 2, 0],
        [neckW / 2, 0],
        [neckW / 2, stemH],
        [w / 2, stemH],
        [w / 2, h],
        [-w / 2, h],
        [-w / 2, stemH],
        [-neckW / 2, stemH],
      ];
      const cs = new M.CrossSection([profile], 'Positive');
      const ext = cs.extrude(d, 0, 0, [1, 1], true);
      cs.delete();
      const upright = ext.rotate([90, 0, 0]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'star': {
      const ptsCount = Math.max(3, Math.min(12, Math.round(p.points ?? 5)));
      const outerR = Math.max(3, (p.diameter ?? 34) / 2);
      const innerR = Math.max(1.5, Math.min(outerR - 0.8, (p.innerDiameter ?? 18) / 2));
      const h = Math.max(1, p.height ?? 10);
      const boreR = Math.max(0, (p.boreDiameter ?? 0) / 2);

      const contour: [number, number][] = [];
      for (let i = 0; i < ptsCount * 2; i++) {
        const a = (i * Math.PI) / ptsCount - Math.PI / 2;
        const r = i % 2 === 0 ? outerR : innerR;
        contour.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      let cs: CrossSectionType = new M.CrossSection([contour], 'Positive');
      if (boreR > 0.3 && boreR < innerR - 0.8) {
        const hole = M.CrossSection.circle(boreR, 28);
        const withHole = cs.subtract(hole);
        cs.delete();
        hole.delete();
        cs = withHole;
      }
      const solid = cs.extrude(h);
      cs.delete();
      return solid;
    }

    case 'pyramid': {
      const sides = Math.max(3, Math.min(12, Math.round(p.sides ?? 4)));
      const r = Math.max(2, (p.diameter ?? 36) / 2);
      const h = Math.max(2, p.height ?? 28);
      const pyr = M.Manifold.cylinder(h, r, 0, sides, false);
      return groundAndCenter(M, pyr);
    }

    case 'diamond': {
      const sides = Math.max(4, Math.min(16, Math.round(p.sides ?? 8)));
      const r = Math.max(3, (p.diameter ?? 30) / 2);
      const h = Math.max(4, p.height ?? 32);
      const botH = h * 0.62;
      const topH = h - botH;
      const lower = M.Manifold.cylinder(botH, 0.01, r, sides, false);
      const upper = M.Manifold.cylinder(topH, r, r * 0.45, sides, false).translate([0, 0, botH]);
      const combined = lower.add(upper);
      lower.delete();
      upper.delete();
      return groundAndCenter(M, combined);
    }

    case 'lStrip': {
      const w = Math.max(8, p.width ?? 40);
      const d = Math.max(6, p.depth ?? 50);
      const h = Math.max(8, p.height ?? 35);
      const t = Math.max(1.5, Math.min(w * 0.45, h * 0.45, p.wallThickness ?? 4));
      const profile: [number, number][] = [
        [0, 0],
        [w, 0],
        [w, t],
        [t, t],
        [t, h],
        [0, h],
      ];
      const cs = new M.CrossSection([profile], 'Positive');
      const ext = cs.extrude(d, 0, 0, [1, 1], true);
      cs.delete();
      const upright = ext.rotate([90, 0, 0]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'uChannel': {
      const w = Math.max(10, p.width ?? 32);
      const d = Math.max(6, p.depth ?? 65);
      const h = Math.max(6, p.height ?? 22);
      const t = Math.max(1.5, Math.min(w * 0.35, h * 0.45, p.wallThickness ?? 3.5));
      const profile: [number, number][] = [
        [-w / 2, 0],
        [w / 2, 0],
        [w / 2, h],
        [w / 2 - t, h],
        [w / 2 - t, t],
        [-w / 2 + t, t],
        [-w / 2 + t, h],
        [-w / 2, h],
      ];
      const cs = new M.CrossSection([profile], 'Positive');
      const ext = cs.extrude(d, 0, 0, [1, 1], true);
      cs.delete();
      const upright = ext.rotate([90, 0, 0]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'cableComb': {
      const count = Math.max(2, Math.min(10, Math.round(p.slotCount ?? 4)));
      const sw = Math.max(2.5, Math.min(24, p.slotWidth ?? 7));
      const rib = Math.max(2.5, Math.min(14, p.wallThickness ?? 5));
      const d = Math.max(12, p.depth ?? 26);
      const h = Math.max(4, p.height ?? 14);
      const totalW = count * sw + (count + 1) * rib;

      const baseContour = makeRoundedRectContour(totalW, d, Math.min(4, rib * 0.7), 20);
      const baseCs = new M.CrossSection([baseContour], 'Positive');
      const baseSolid = baseCs.extrude(h);
      baseCs.delete();

      const cuts: ManifoldType[] = [];
      const slotDepth = d * 0.68;
      for (let i = 0; i < count; i++) {
        const cx = -totalW / 2 + rib + sw / 2 + i * (sw + rib);
        const slotC = makeRoundedRectContour(sw, slotDepth + 4, Math.min(sw * 0.45, 3), 16);
        const scs = new M.CrossSection([slotC], 'Positive');
        const cut = scs.extrude(h + 2).translate([cx, d / 2 - slotDepth / 2 + 2, -1]);
        scs.delete();
        cuts.push(cut);
      }
      const cutU = cuts.length === 1 ? cuts[0] : M.Manifold.union(cuts);
      if (cuts.length > 1) cuts.forEach((c) => c.delete());
      const comb = baseSolid.subtract(cutU);
      baseSolid.delete();
      cutU.delete();
      return groundAndCenter(M, comb);
    }

    case 'jHook': {
      const w = Math.max(4, p.width ?? 14);
      const reach = Math.max(14, p.depth ?? 36);
      const h = Math.max(20, p.height ?? 48);
      const t = Math.max(2, Math.min(12, p.wallThickness ?? 5));

      const curveR = Math.max(t * 1.4, reach / 2);
      const backH = Math.max(t * 2, h - curveR);

      // Back stem + smooth bottom 180-deg J curve + slight upward catch tip
      const back = M.CrossSection.square([t, backH], false).translate([0, curveR]);
      const arcContour = makeArcBandContour(
        Math.max(1.5, curveR - t),
        curveR,
        -Math.PI / 2,
        185,
        32
      );
      const arc = new M.CrossSection([arcContour], 'Positive').translate([curveR, curveR]);
      const tipH = Math.max(4, h * 0.16);
      const tip = M.CrossSection.square([t, tipH], false).translate([curveR * 2 - t, curveR]);
      const tipCap = M.CrossSection.circle(t / 2, 16).translate([curveR * 2 - t / 2, curveR + tipH]);
      const topCap = M.CrossSection.circle(t / 2, 16).translate([t / 2, curveR + backH]);

      const hookCs = M.CrossSection.union([back, arc, tip, tipCap, topCap]);
      back.delete();
      arc.delete();
      tip.delete();
      tipCap.delete();
      topCap.delete();

      const ext = hookCs.extrude(w, 0, 0, [1, 1], true);
      hookCs.delete();
      const upright = ext.rotate([90, 0, 90]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'displayStand': {
      const w = Math.max(20, p.width ?? 64);
      const d = Math.max(28, p.depth ?? 58);
      const h = Math.max(30, p.height ?? 68);
      const t = Math.max(2, Math.min(10, p.wallThickness ?? 4.5));

      const lipH = Math.min(14, h * 0.22);
      const backSlopeX = d * 0.72;
      const profile: [number, number][] = [
        [0, 0],
        [d, 0],
        [d, t],
        [t + 12, t],
        [backSlopeX, h],
        [backSlopeX - t, h],
        [10, t + 2],
        [t, t + 2],
        [t, lipH],
        [0, lipH],
      ];
      // Clean simple non-self-intersecting side profile for angled stand
      const baseBar = M.CrossSection.square([d, t], false);
      const frontLip = M.CrossSection.square([t, lipH], false);
      const leanLen = Math.hypot(d * 0.45, h - t);
      const leanAng = (Math.atan2(h - t, d * 0.45) * 180) / Math.PI;
      const backArm = M.CrossSection.square([leanLen, t], false)
        .rotate(leanAng)
        .translate([14, 0]);
      const rearProp = M.CrossSection.square([t, h * 0.55], false).translate([d - t, 0]);
      void profile;

      const standCs = M.CrossSection.union([baseBar, frontLip, backArm, rearProp]);
      baseBar.delete();
      frontLip.delete();
      backArm.delete();
      rearProp.delete();

      const ext = standCs.extrude(w, 0, 0, [1, 1], true);
      standCs.delete();
      const upright = ext.rotate([90, 0, 90]);
      ext.delete();
      return groundAndCenter(M, upright);
    }

    case 'openBin': {
      const w = Math.max(12, p.width ?? 65);
      const d = Math.max(12, p.depth ?? 50);
      const h = Math.max(8, p.height ?? 30);
      const wt = Math.max(1.2, Math.min(w * 0.3, d * 0.3, p.wallThickness ?? 2.4));
      const cr = Math.max(0, Math.min(p.cornerRadius ?? 4, Math.min(w, d) * 0.35));
      const outerC = makeRoundedRectContour(w, d, cr, 24);
      const innerC = makeRoundedRectContour(
        Math.max(4, w - wt * 2),
        Math.max(4, d - wt * 2),
        Math.max(0, cr - wt),
        24
      );
      const oCs = new M.CrossSection([outerC], 'Positive');
      const iCs = new M.CrossSection([innerC], 'Positive');
      const outer = oCs.extrude(h);
      const inner = iCs.extrude(h).translate([0, 0, wt]);
      oCs.delete();
      iCs.delete();
      const bin = outer.subtract(inner);
      outer.delete();
      inner.delete();
      return groundAndCenter(M, bin);
    }

    case 'roundCup': {
      const outerR = Math.max(5, (p.diameter ?? 48) / 2);
      const wt = Math.max(1.2, Math.min(outerR - 2, p.wallThickness ?? 2.6));
      const h = Math.max(8, p.height ?? 55);
      const segs = Math.max(20, Math.min(72, p.segments ?? 48));
      const outer = M.Manifold.cylinder(h, outerR, outerR, segs, false);
      const inner = M.Manifold.cylinder(h, outerR - wt, outerR - wt, segs, false).translate([0, 0, wt]);
      const cup = outer.subtract(inner);
      outer.delete();
      inner.delete();
      return groundAndCenter(M, cup);
    }

    case 'washer': {
      const outerR = Math.max(2, (p.diameter ?? 18) / 2);
      const innerR = Math.max(0.5, Math.min(outerR - 0.6, (p.innerDiameter ?? 6.4) / 2));
      const h = Math.max(0.6, p.height ?? 4);
      const segs = Math.max(16, Math.min(72, p.segments ?? 40));
      const o = M.CrossSection.circle(outerR, segs);
      const i = M.CrossSection.circle(innerR, segs);
      const ring = o.subtract(i);
      o.delete();
      i.delete();
      const solid = ring.extrude(h);
      ring.delete();
      return solid;
    }

    case 'knurledKnob': {
      const r = Math.max(6, (p.diameter ?? 32) / 2);
      const h = Math.max(4, p.height ?? 14);
      const flutes = Math.max(6, Math.min(32, Math.round(p.teeth ?? 16)));
      const boreR = Math.max(0, Math.min(r - 2.5, (p.boreDiameter ?? 6) / 2));

      let baseCs: CrossSectionType = M.CrossSection.circle(r, 48);
      const fluteR = Math.max(1.2, (Math.PI * r) / (flutes * 1.9));
      const cuts: CrossSectionType[] = [];
      for (let i = 0; i < flutes; i++) {
        const a = (i * Math.PI * 2) / flutes;
        cuts.push(M.CrossSection.circle(fluteR, 14).translate([Math.cos(a) * (r + fluteR * 0.42), Math.sin(a) * (r + fluteR * 0.42)]));
      }
      if (boreR > 0.4) {
        cuts.push(M.CrossSection.circle(boreR, 28));
      }
      const cutU = M.CrossSection.union(cuts);
      cuts.forEach((c) => c.delete());
      const knobCs = baseCs.subtract(cutU);
      baseCs.delete();
      cutU.delete();
      const solid = knobCs.extrude(h);
      knobCs.delete();
      return groundAndCenter(M, solid);
    }

    case 'hingeLeaf': {
      const leafW = Math.max(12, p.width ?? 28);
      const leafD = Math.max(16, p.depth ?? 36);
      const leafT = Math.max(1.8, p.height ?? 4);
      const barrelR = Math.max(leafT * 0.75, (p.diameter ?? 10) / 2);
      const pinR = Math.max(1.2, Math.min(barrelR - 1.2, (p.innerDiameter ?? 4.4) / 2));

      const plate = M.Manifold.cube([leafW, leafD, leafT], true).translate([leafW / 2, 0, leafT / 2]);
      const barrelOuter = M.Manifold.cylinder(leafD, barrelR, barrelR, 28, true)
        .rotate([90, 0, 0])
        .translate([0, 0, barrelR]);
      const pinHole = M.Manifold.cylinder(leafD + 2, pinR, pinR, 24, true)
        .rotate([90, 0, 0])
        .translate([0, 0, barrelR]);
      const h1 = M.Manifold.cylinder(leafT * 3, 2.2, 2.2, 20, true).translate([leafW * 0.62, -leafD * 0.28, leafT / 2]);
      const h2 = M.Manifold.cylinder(leafT * 3, 2.2, 2.2, 20, true).translate([leafW * 0.62, leafD * 0.28, leafT / 2]);

      const joined = plate.add(barrelOuter);
      plate.delete();
      barrelOuter.delete();
      const holes = M.Manifold.union([pinHole, h1, h2]);
      pinHole.delete();
      h1.delete();
      h2.delete();
      const hinge = joined.subtract(holes);
      joined.delete();
      holes.delete();
      return groundAndCenter(M, hinge);
    }

    case 'heart': {
      const size = Math.max(10, p.diameter ?? 36);
      const h = Math.max(1, p.height ?? 8);
      const scale = size / 34;
      const pts: [number, number][] = [];
      const steps = 64;
      for (let i = 0; i < steps; i++) {
        const t = (i * Math.PI * 2) / steps;
        const x = 16 * Math.pow(Math.sin(t), 3) * scale;
        const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * scale;
        pts.push([x, y]);
      }
      if (signedArea2D(pts) < 0) pts.reverse();
      const cs = new M.CrossSection([pts], 'Positive');
      const solid = cs.extrude(h);
      cs.delete();
      return groundAndCenter(M, solid);
    }

    case 'arrow': {
      const w = Math.max(12, p.width ?? 46);
      const d = Math.max(8, p.depth ?? 26);
      const h = Math.max(1, p.height ?? 6);
      const shaftW = w * 0.55;
      const shaftH = d * 0.42;
      const pts: [number, number][] = [
        [-w / 2, -shaftH / 2],
        [shaftW - w / 2, -shaftH / 2],
        [shaftW - w / 2, -d / 2],
        [w / 2, 0],
        [shaftW - w / 2, d / 2],
        [shaftW - w / 2, shaftH / 2],
        [-w / 2, shaftH / 2],
      ];
      const cs = new M.CrossSection([pts], 'Positive');
      const solid = cs.extrude(h);
      cs.delete();
      return groundAndCenter(M, solid);
    }

    case 'cross': {
      const span = Math.max(10, p.width ?? 40);
      const arm = Math.max(2, Math.min(span * 0.6, p.wallThickness ?? 10));
      const h = Math.max(1, p.height ?? 12);
      const a = M.CrossSection.square([span, arm], true);
      const b = M.CrossSection.square([arm, span], true);
      const plus = a.add(b);
      a.delete();
      b.delete();
      const solid = plus.extrude(h);
      plus.delete();
      return groundAndCenter(M, solid);
    }

    case 'hexGrid': {
      const w = Math.max(20, p.width ?? 70);
      const d = Math.max(20, p.depth ?? 50);
      const h = Math.max(1.2, p.height ?? 4);
      const cell = Math.max(5, Math.min(24, p.cellSize ?? 10));
      const wall = Math.max(1.2, Math.min(cell * 0.45, p.wallThickness ?? 2.2));

      const frame = M.CrossSection.square([w, d], true);
      const holeR = Math.max(1.8, (cell - wall) / Math.sqrt(3));
      const dx = cell * 1.5;
      const dy = cell * Math.sqrt(3) * 0.5;
      const margin = wall + holeR * 0.6;
      const holes: CrossSectionType[] = [];

      const cols = Math.ceil(w / dx) + 2;
      const rows = Math.ceil(d / dy) + 2;
      for (let ix = -cols; ix <= cols; ix++) {
        for (let iy = -rows; iy <= rows; iy++) {
          const cx = ix * dx + (Math.abs(iy) % 2 === 1 ? dx * 0.5 : 0);
          const cy = iy * dy;
          if (Math.abs(cx) <= w / 2 - margin && Math.abs(cy) <= d / 2 - margin) {
            holes.push(M.CrossSection.circle(holeR, 6).translate([cx, cy]));
          }
        }
      }
      let finalCs: CrossSectionType = frame;
      if (holes.length > 0) {
        const holeU = holes.length === 1 ? holes[0] : M.CrossSection.union(holes);
        if (holes.length > 1) holes.forEach((hl) => hl.delete());
        finalCs = frame.subtract(holeU);
        frame.delete();
        holeU.delete();
      }
      const solid = finalCs.extrude(h);
      finalCs.delete();
      return groundAndCenter(M, solid);
    }

    case 'cylinder': {
      const r = Math.max(0.4, (p.diameter ?? 24) / 2);
      const h = Math.max(0.5, p.height ?? 30);
      const segs = Math.max(12, Math.min(96, p.segments ?? 48));
      return M.Manifold.cylinder(h, r, r, segs, false);
    }

    case 'tube': {
      const outerR = Math.max(1, (p.diameter ?? 30) / 2);
      const innerR = Math.max(0.3, Math.min(outerR - 0.4, (p.innerDiameter ?? 22) / 2));
      const h = Math.max(0.5, p.height ?? 30);
      const segs = Math.max(12, Math.min(96, p.segments ?? 48));
      const outer = M.CrossSection.circle(outerR, segs);
      const inner = M.CrossSection.circle(innerR, segs);
      const ring = outer.subtract(inner);
      outer.delete();
      inner.delete();
      const res = ring.extrude(h);
      ring.delete();
      return res;
    }

    case 'cone': {
      const rLow = Math.max(0.4, (p.bottomDiameter ?? 30) / 2);
      const rHigh = Math.max(0, (p.topDiameter ?? 10) / 2);
      const h = Math.max(0.5, p.height ?? 28);
      const segs = Math.max(12, Math.min(96, p.segments ?? 48));
      return M.Manifold.cylinder(h, rLow, rHigh, segs, false);
    }

    case 'sphere': {
      const r = Math.max(0.5, (p.diameter ?? 28) / 2);
      const segs = Math.max(16, Math.min(72, p.segments ?? 36));
      const sph = M.Manifold.sphere(r, segs);
      if (p.halfDome) {
        const dome = sph.trimByPlane([0, 0, 1], 0);
        sph.delete();
        return dome;
      }
      const res = sph.translate([0, 0, r]);
      sph.delete();
      return res;
    }

    case 'torus': {
      const outerD = Math.max(6, p.diameter ?? 36);
      const tubeT = Math.max(1, Math.min(outerD * 0.45, p.wallThickness ?? 6));
      const tubeR = tubeT / 2;
      const majorR = Math.max(tubeR + 0.5, outerD / 2 - tubeR);
      const segs = Math.max(16, Math.min(72, p.segments ?? 40));
      const circle = M.CrossSection.circle(tubeR, Math.max(14, Math.round(segs * 0.6)));
      const shifted = circle.translate([majorR, 0]);
      circle.delete();
      const revolved = shifted.revolve(segs, 360);
      shifted.delete();
      const res = revolved.translate([0, 0, tubeR]);
      revolved.delete();
      return res;
    }

    case 'wedge': {
      const w = Math.max(1, p.width ?? 35);
      const d = Math.max(1, p.depth ?? 25);
      const h = Math.max(1, p.height ?? 22);
      // Right triangle in XY extruded along Z=depth then rotated upright so bottom rests on Z=0
      const tri: [number, number][] = [
        [-w / 2, 0],
        [w / 2, 0],
        [-w / 2, h],
      ];
      const cs = new M.CrossSection([tri], 'Positive');
      const ext = cs.extrude(d, 0, 0, [1, 1], true);
      cs.delete();
      const rot = ext.rotate([90, 0, 0]);
      ext.delete();
      return rot;
    }

    case 'polygon': {
      const sides = Math.max(3, Math.min(24, Math.round(p.sides ?? 6)));
      const r = Math.max(0.5, (p.diameter ?? 30) / 2);
      const h = Math.max(0.5, p.height ?? 20);
      return M.Manifold.cylinder(h, r, r, sides, false);
    }

    case 'screwHole': {
      const spec = SCREW_SPECS[p.screwSize ?? 'M4'] ?? SCREW_SPECS.M4;
      const clearance = FIT_CLEARANCE_MM[p.tolerance ?? 'snug'];
      const shaftR = (spec.shaftD + clearance) / 2;
      const headR = (spec.headD + clearance) / 2;
      const headH = spec.headH + 0.3;
      const totalH = Math.max(headH + 1, p.height ?? 18);
      const style = p.headStyle ?? 'countersunk';

      const shaft = M.Manifold.cylinder(totalH, shaftR, shaftR, 36, false);
      if (style === 'straight') return shaft;

      const head =
        style === 'countersunk'
          ? M.Manifold.cylinder(headH, shaftR, headR, 36, false).translate([0, 0, totalH - headH])
          : M.Manifold.cylinder(headH, headR, headR, 36, false).translate([0, 0, totalH - headH]);

      const combined = shaft.add(head);
      shaft.delete();
      head.delete();
      return combined;
    }

    case 'hexNut': {
      const spec = SCREW_SPECS[p.screwSize ?? 'M4'] ?? SCREW_SPECS.M4;
      const clearance = FIT_CLEARANCE_MM[p.tolerance ?? 'snug'];
      const flatToFlat = spec.nutFlat + clearance;
      // Circumradius of a regular hexagon from flat-to-flat distance
      const circumR = flatToFlat / Math.sqrt(3);
      const h = Math.max(1, p.height ?? spec.nutH + 0.4);
      return M.Manifold.cylinder(h, circumR, circumR, 6, false);
    }

    case 'mountingTab': {
      const w = Math.max(6, p.width ?? 22);
      const d = Math.max(8, p.depth ?? 24);
      const h = Math.max(1.2, p.height ?? 5);
      const holeR = Math.max(0.8, Math.min(w * 0.38, (p.holeDiameter ?? 4.4) / 2));

      const rect = M.CrossSection.square([w, d - w / 2], true).translate([0, -w / 4]);
      const cap = M.CrossSection.circle(w / 2, 32).translate([0, d / 2 - w / 2]);
      const body2d = rect.add(cap);
      rect.delete();
      cap.delete();
      const hole2d = M.CrossSection.circle(holeR, 28).translate([0, d / 2 - w / 2]);
      const tab2d = body2d.subtract(hole2d);
      body2d.delete();
      hole2d.delete();
      const solid = tab2d.extrude(h);
      tab2d.delete();
      return solid;
    }

    case 'gear': {
      const teeth = Math.max(6, Math.min(80, Math.round(p.teeth ?? 18)));
      const modSize = Math.max(0.5, Math.min(8, p.moduleSize ?? 2.0));
      const h = Math.max(1, p.height ?? 8);
      const boreR = Math.max(0, (p.boreDiameter ?? 5) / 2);

      const contour = makeSpurGearContour(teeth, modSize);
      const gearCs = new M.CrossSection([contour], 'Positive');
      let finalCs: CrossSectionType = gearCs;
      if (boreR > 0.3 && boreR < (teeth * modSize) / 2 - modSize * 1.4) {
        const hole = M.CrossSection.circle(boreR, 32);
        finalCs = gearCs.subtract(hole);
        gearCs.delete();
        hole.delete();
      }
      const solid = finalCs.extrude(h);
      finalCs.delete();
      return solid;
    }

    case 'dovetail': {
      const w = Math.max(4, p.width ?? 16);
      const d = Math.max(3, p.depth ?? 10);
      const h = Math.max(2, p.height ?? 24);
      const neckW = w * 0.62;
      const trap: [number, number][] = [
        [-neckW / 2, -d / 2],
        [neckW / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ];
      const cs = new M.CrossSection([trap], 'Positive');
      const solid = cs.extrude(h);
      cs.delete();
      return solid;
    }

    case 'snapClip': {
      const w = Math.max(4, p.width ?? 12);
      const len = Math.max(10, p.depth ?? 22);
      const t = Math.max(1.2, p.height ?? 3.2);
      const lip = Math.max(0.8, p.lipSize ?? 2.2);
      // Side profile in XY extruded by width, then rotated so flat arm rests on Z=0
      const profile: [number, number][] = [
        [0, 0],
        [len, 0],
        [len, t + lip],
        [len - lip * 1.6, t + lip],
        [len - lip * 1.6, t],
        [0, t],
      ];
      const cs = new M.CrossSection([profile], 'Positive');
      const ext = cs.extrude(w, 0, 0, [1, 1], true);
      cs.delete();
      const rot = ext.rotate([90, 0, 0]);
      ext.delete();
      const centered = rot.translate([-len / 2, 0, 0]);
      rot.delete();
      return centered;
    }

    case 'pin': {
      const r = Math.max(1, (p.diameter ?? 6) / 2);
      const h = Math.max(2, p.height ?? 14);
      const segs = 32;
      if (p.chamferTip === false || h < 3) {
        return M.Manifold.cylinder(h, r, r, segs, false);
      }
      const chamH = Math.min(r * 0.5, h * 0.22);
      const shaft = M.Manifold.cylinder(h - chamH, r, r, segs, false);
      const tip = M.Manifold.cylinder(chamH, r, Math.max(0.4, r - chamH * 0.7), segs, false).translate([
        0,
        0,
        h - chamH,
      ]);
      const res = shaft.add(tip);
      shaft.delete();
      tip.delete();
      return res;
    }

    case 'text': {
      return buildTextManifold(M, p);
    }

    case 'sketch': {
      const h = Math.max(0.5, p.height ?? 12);
      const roundR = Math.max(0, p.sketchRoundness ?? 0);

      // Structured Sketch Studio v2 path: Solid Extrude, Hollow Wall Extrude, or Spin 360° Revolve
      if (p.sketchData && p.sketchData.nodes.length >= 2) {
        const mode = p.sketchData.mode ?? 'solid';
        const effectiveData =
          mode === 'revolve' ? { ...p.sketchData, mirrorX: false } : p.sketchData;
        const outerPts = buildSketchOuterPolygon(effectiveData, roundR);
        if (outerPts.length < 3) {
          return M.Manifold.cube([20, 20, h], true).translate([0, 0, h / 2]);
        }
        const outerContour: [number, number][] = outerPts.map((pt) => [pt.x, pt.y]);
        let cs: CrossSectionType = new M.CrossSection([outerContour], 'Positive');
        if (cs.isEmpty()) {
          cs.delete();
          return M.Manifold.cube([20, 20, h], true).translate([0, 0, h / 2]);
        }

        // Hollow Wall mode: inset outer contour by wallThickness to create a crisp perimeter wall
        if (mode === 'wall') {
          const wt = Math.max(0.8, Math.min(25, p.sketchData.wallThickness ?? 3));
          const inner = cs.offset(-wt, 'Round', 2, 12);
          if (!inner.isEmpty()) {
            const wallRing = cs.subtract(inner);
            inner.delete();
            if (!wallRing.isEmpty()) {
              cs.delete();
              cs = wallRing;
            } else {
              wallRing.delete();
            }
          } else {
            inner.delete();
          }
        }

        const holePolys = buildSketchHolePolygons(p.sketchData.holes ?? []);
        if (holePolys.length > 0) {
          const holeSections: CrossSectionType[] = [];
          for (const hp of holePolys) {
            const hc = new M.CrossSection([hp.map((pt) => [pt.x, pt.y] as [number, number])], 'Positive');
            if (!hc.isEmpty()) {
              holeSections.push(hc);
            } else {
              hc.delete();
            }
          }
          if (holeSections.length > 0) {
            const holesUnion = holeSections.length === 1 ? holeSections[0] : M.CrossSection.union(holeSections);
            if (holeSections.length > 1) holeSections.forEach((hs) => hs.delete());
            const subtracted = cs.subtract(holesUnion);
            holesUnion.delete();
            if (!subtracted.isEmpty()) {
              cs.delete();
              cs = subtracted;
            } else {
              subtracted.delete();
            }
          }
        }

        if (mode === 'revolve') {
          // Clip cleanly to X >= 0 so Manifold revolve around Z axis never self-intersects
          const clipHalf = M.CrossSection.square([2000, 4000], false).translate([0, -2000]);
          const posHalf = cs.intersect(clipHalf);
          clipHalf.delete();
          cs.delete();
          if (posHalf.isEmpty()) {
            posHalf.delete();
            return M.Manifold.cube([20, 20, h], true).translate([0, 0, h / 2]);
          }
          const revolved = posHalf.revolve(48, 360);
          posHalf.delete();
          return groundAndCenter(M, revolved);
        }

        const solid = cs.extrude(h);
        cs.delete();
        return solid;
      }

      // Legacy / SVG-import path (backwards-compatible)
      const rawPolys = p.polygons ?? [];
      const contours: [number, number][][] = [];
      for (const poly of rawPolys) {
        if (poly.length >= 3) {
          contours.push(poly.map((pt) => [pt.x, pt.y] as [number, number]));
        }
      }
      if (contours.length === 0) {
        return M.Manifold.cube([20, 20, h], true).translate([0, 0, h / 2]);
      }
      let cs: CrossSectionType = new M.CrossSection(contours, 'EvenOdd');
      if (cs.isEmpty()) {
        cs.delete();
        return M.Manifold.cube([20, 20, h], true).translate([0, 0, h / 2]);
      }
      if (roundR > 0.2) {
        const shrunk = cs.offset(-roundR, 'Round', 2, 16);
        if (!shrunk.isEmpty()) {
          const rounded = shrunk.offset(roundR, 'Round', 2, 16);
          shrunk.delete();
          if (!rounded.isEmpty()) {
            cs.delete();
            cs = rounded;
          } else {
            rounded.delete();
          }
        } else {
          shrunk.delete();
        }
      }
      const solid = cs.extrude(h);
      cs.delete();
      return solid;
    }

    case 'customMesh': {
      const md = p.meshData;
      if (!md || md.vertProperties.length < 9 || md.triVerts.length < 3) {
        return M.Manifold.cube([20, 20, 20], true).translate([0, 0, 10]);
      }
      const mesh = new M.Mesh({
        numProp: 3,
        vertProperties: new Float32Array(md.vertProperties),
        triVerts: new Uint32Array(md.triVerts),
      });
      mesh.merge();
      const solid = M.Manifold.ofMesh(mesh);
      if (solid.isEmpty()) {
        solid.delete();
        return M.Manifold.cube([20, 20, 20], true).translate([0, 0, 10]);
      }
      return solid;
    }
  }
}

/** Build the exact Three.js world transform Matrix4 matching viewport placement */
export function buildTransformMatrix(obj: SceneObject): THREE.Matrix4 {
  const pos = new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z);
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(obj.rotation.x),
    THREE.MathUtils.degToRad(obj.rotation.y),
    THREE.MathUtils.degToRad(obj.rotation.z),
    'XYZ'
  );
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const scale = new THREE.Vector3(
    Math.abs(obj.scale.x) < 0.01 ? 0.01 : obj.scale.x,
    Math.abs(obj.scale.y) < 0.01 ? 0.01 : obj.scale.y,
    Math.abs(obj.scale.z) < 0.01 ? 0.01 : obj.scale.z
  );
  return new THREE.Matrix4().compose(pos, quat, scale);
}

/** Build world-space Manifold for boolean ops, metrics, and STL/3MF export */
export function buildWorldManifold(obj: SceneObject): ManifoldType {
  const local = buildLocalManifold(obj);
  const mat = buildTransformMatrix(obj);
  const world = local.transform(mat.elements as any);
  local.delete();
  return world;
}

/** Extract serializable CustomMeshData recentered in X/Y with bottom Z = 0, plus its world offset */
export function manifoldToCenteredCustomMesh(m: ManifoldType): {
  meshData: CustomMeshData;
  position: Vec3;
} {
  const b = m.boundingBox();
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const minZ = b.min[2];

  const shifted = m.translate([-cx, -cy, -minZ]);
  const mesh = shifted.getMesh();
  shifted.delete();

  // Extract only XYZ (numProp may be >3 if normals were present)
  const numProp = mesh.numProp;
  const numVerts = mesh.vertProperties.length / numProp;
  const verts: number[] = new Array(numVerts * 3);
  for (let i = 0; i < numVerts; i++) {
    verts[i * 3] = mesh.vertProperties[i * numProp];
    verts[i * 3 + 1] = mesh.vertProperties[i * numProp + 1];
    verts[i * 3 + 2] = mesh.vertProperties[i * numProp + 2];
  }
  const tris = Array.from(mesh.triVerts);
  return {
    meshData: { vertProperties: verts, triVerts: tris },
    position: {
      x: Number(cx.toFixed(3)),
      y: Number(cy.toFixed(3)),
      z: Number(minZ.toFixed(3)),
    },
  };
}

/** Convert a local Manifold into a Three.js BufferGeometry with crisp shading normals */
export function manifoldToThreeGeometry(m: ManifoldType): THREE.BufferGeometry {
  // Calculate smooth normals with 35-degree sharp crease threshold for clean CAD look!
  const withNormals = m.calculateNormals(0, 35);
  const mesh = withNormals.getMesh(0);
  withNormals.delete();

  const numProp = mesh.numProp;
  const numVerts = mesh.vertProperties.length / numProp;
  const positions = new Float32Array(numVerts * 3);
  const normals = new Float32Array(numVerts * 3);
  const hasNormals = numProp >= 6;

  for (let i = 0; i < numVerts; i++) {
    const base = i * numProp;
    positions[i * 3] = mesh.vertProperties[base];
    positions[i * 3 + 1] = mesh.vertProperties[base + 1];
    positions[i * 3 + 2] = mesh.vertProperties[base + 2];
    if (hasNormals) {
      normals[i * 3] = mesh.vertProperties[base + 3];
      normals[i * 3 + 1] = mesh.vertProperties[base + 4];
      normals[i * 3 + 2] = mesh.vertProperties[base + 5];
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1));
  if (hasNormals) {
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  } else {
    geo.computeVertexNormals();
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Threshold for steep overhang normal Z: sin(50°) ≈ 0.766 (allows printable 45° bevels) */
export const OVERHANG_NORMAL_Z_THRESHOLD = -0.766;

/** Compute exact world-space bounding box, volume, surface area, manifold status, and steep overhang % */
export function computeObjectMetrics(obj: SceneObject): ObjectMetrics {
  const world = buildWorldManifold(obj);
  const b = world.boundingBox();
  const minZ = b.min[2];

  // Analyze triangles for steep unsupported overhangs (>50° from vertical, >0.6mm above bottom)
  let totalArea = 0;
  let overhangArea = 0;
  const mesh = world.getMesh();
  const np = mesh.numProp;
  const vp = mesh.vertProperties;
  const tv = mesh.triVerts;
  for (let i = 0; i < tv.length; i += 3) {
    const i0 = tv[i] * np;
    const i1 = tv[i + 1] * np;
    const i2 = tv[i + 2] * np;
    const x0 = vp[i0], y0 = vp[i0 + 1], z0 = vp[i0 + 2];
    const x1 = vp[i1], y1 = vp[i1 + 1], z1 = vp[i1 + 2];
    const x2 = vp[i2], y2 = vp[i2 + 1], z2 = vp[i2 + 2];
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
    const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const mag = Math.hypot(nx, ny, nz);
    if (mag < 1e-8) continue;
    const triArea = mag * 0.5;
    totalArea += triArea;
    const avgZ = (z0 + z1 + z2) / 3;
    if (avgZ > minZ + 0.6 && nz / mag < OVERHANG_NORMAL_Z_THRESHOLD) {
      overhangArea += triArea;
    }
  }

  const metrics: ObjectMetrics = {
    id: obj.id,
    min: { x: b.min[0], y: b.min[1], z: b.min[2] },
    max: { x: b.max[0], y: b.max[1], z: b.max[2] },
    size: {
      x: Math.max(0, b.max[0] - b.min[0]),
      y: Math.max(0, b.max[1] - b.min[1]),
      z: Math.max(0, b.max[2] - b.min[2]),
    },
    volumeMm3: world.volume(),
    surfaceAreaMm2: world.surfaceArea(),
    triangleCount: world.numTri(),
    isManifold: world.status() === 'NoError' && !world.isEmpty(),
    overhangAreaPct: totalArea > 0 ? Number(((overhangArea / totalArea) * 100).toFixed(1)) : 0,
  };
  world.delete();
  return metrics;
}

/** Build a Three.js BufferGeometry containing only steep overhang triangles (in local object space) */
export function buildOverhangOverlayGeometry(obj: SceneObject): THREE.BufferGeometry {
  const local = buildLocalManifold(obj);
  const mat = buildTransformMatrix(obj);
  const world = local.transform(mat.elements as any);
  const b = world.boundingBox();
  const minWorldZ = b.min[2];

  const localMesh = local.getMesh();
  const worldMesh = world.getMesh();
  const lnp = localMesh.numProp;
  const wnp = worldMesh.numProp;
  const lvp = localMesh.vertProperties;
  const wvp = worldMesh.vertProperties;
  const tv = worldMesh.triVerts;

  const outPositions: number[] = [];

  for (let i = 0; i < tv.length; i += 3) {
    const a = tv[i], bIdx = tv[i + 1], c = tv[i + 2];
    const wi0 = a * wnp, wi1 = bIdx * wnp, wi2 = c * wnp;
    const x0 = wvp[wi0], y0 = wvp[wi0 + 1], z0 = wvp[wi0 + 2];
    const x1 = wvp[wi1], y1 = wvp[wi1 + 1], z1 = wvp[wi1 + 2];
    const x2 = wvp[wi2], y2 = wvp[wi2 + 1], z2 = wvp[wi2 + 2];
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
    const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const mag = Math.hypot(nx, ny, nz);
    if (mag < 1e-8) continue;
    const avgZ = (z0 + z1 + z2) / 3;
    if (avgZ > minWorldZ + 0.6 && nz / mag < OVERHANG_NORMAL_Z_THRESHOLD) {
      const li0 = a * lnp, li1 = bIdx * lnp, li2 = c * lnp;
      outPositions.push(
        lvp[li0], lvp[li0 + 1], lvp[li0 + 2],
        lvp[li1], lvp[li1 + 1], lvp[li1 + 2],
        lvp[li2], lvp[li2 + 1], lvp[li2 + 2]
      );
    }
  }

  local.delete();
  world.delete();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Combine selected objects: unions all solids, then subtracts all holes */
export function performBooleanCombine(
  objects: SceneObject[]
): { meshData: CustomMeshData; position: Vec3 } | null {
  const M = getManifoldSync();
  const solids = objects.filter((o) => !o.isHole);
  const holes = objects.filter((o) => o.isHole);
  if (solids.length === 0) return null;

  const solidManifolds = solids.map((o) => buildWorldManifold(o));
  let result = solidManifolds.length === 1 ? solidManifolds[0] : M.Manifold.union(solidManifolds);
  if (solidManifolds.length > 1) {
    solidManifolds.forEach((m) => m.delete());
  }

  if (holes.length > 0) {
    const holeManifolds = holes.map((o) => buildWorldManifold(o));
    const cutUnion = holeManifolds.length === 1 ? holeManifolds[0] : M.Manifold.union(holeManifolds);
    if (holeManifolds.length > 1) {
      holeManifolds.forEach((m) => m.delete());
    }
    const diff = result.subtract(cutUnion);
    result.delete();
    cutUnion.delete();
    result = diff;
  }

  if (result.isEmpty()) {
    result.delete();
    return null;
  }

  const out = manifoldToCenteredCustomMesh(result);
  result.delete();
  return out;
}

/** Subtract second+ objects from the first object */
export function performBooleanSubtract(
  baseObj: SceneObject,
  cutterObjs: SceneObject[]
): { meshData: CustomMeshData; position: Vec3 } | null {
  if (cutterObjs.length === 0) return null;
  const M = getManifoldSync();
  const baseM = buildWorldManifold(baseObj);
  const cutterMs = cutterObjs.map((o) => buildWorldManifold(o));
  const cutterUnion = cutterMs.length === 1 ? cutterMs[0] : M.Manifold.union(cutterMs);
  if (cutterMs.length > 1) cutterMs.forEach((m) => m.delete());

  const diff = baseM.subtract(cutterUnion);
  baseM.delete();
  cutterUnion.delete();
  if (diff.isEmpty()) {
    diff.delete();
    return null;
  }
  const out = manifoldToCenteredCustomMesh(diff);
  diff.delete();
  return out;
}

/** Keep only overlapping intersection of selected objects */
export function performBooleanIntersect(
  objects: SceneObject[]
): { meshData: CustomMeshData; position: Vec3 } | null {
  if (objects.length < 2) return null;
  const M = getManifoldSync();
  const ms = objects.map((o) => buildWorldManifold(o));
  const inter = M.Manifold.intersection(ms);
  ms.forEach((m) => m.delete());
  if (inter.isEmpty()) {
    inter.delete();
    return null;
  }
  const out = manifoldToCenteredCustomMesh(inter);
  inter.delete();
  return out;
}

/** Hollow out a solid into a printable shell/container with chosen wall thickness */
export function performHollowShell(
  obj: SceneObject,
  wallThickness: number,
  openTop: boolean
): { meshData: CustomMeshData; position: Vec3 } | null {
  const M = getManifoldSync();
  const wt = Math.max(0.8, Math.min(20, wallThickness));

  // Concave-safe exact 2D inset hollowing for extruded 2D sketches (preserves uniform walls on L/U/curved shapes!)
  if (
    obj.kind === 'sketch' &&
    obj.params.sketchData?.mode !== 'revolve' &&
    Math.abs(obj.rotation.x) < 0.1 &&
    Math.abs(obj.rotation.y) < 0.1
  ) {
    const h = Math.max(0.5, (obj.params.height ?? 12) * Math.abs(obj.scale.z || 1));
    if (h > wt * (openTop ? 1.25 : 2.1)) {
      const roundR = Math.max(0, obj.params.sketchRoundness ?? 0);
      let baseCs: CrossSectionType | null = null;
      if (obj.params.sketchData && obj.params.sketchData.nodes.length >= 2) {
        const outerPts = buildSketchOuterPolygon(obj.params.sketchData, roundR);
        if (outerPts.length >= 3) {
          baseCs = new M.CrossSection([outerPts.map((pt) => [pt.x, pt.y] as [number, number])], 'Positive');
        }
      } else if (obj.params.polygons && obj.params.polygons.length > 0) {
        const contours = obj.params.polygons
          .filter((p) => p.length >= 3)
          .map((p) => p.map((pt) => [pt.x, pt.y] as [number, number]));
        if (contours.length > 0) {
          baseCs = new M.CrossSection(contours, 'EvenOdd');
        }
      }

      if (baseCs && !baseCs.isEmpty()) {
        const sxScale = Math.abs(obj.scale.x || 1);
        const syScale = Math.abs(obj.scale.y || 1);
        const scaledCs = sxScale !== 1 || syScale !== 1 ? baseCs.scale([sxScale, syScale]) : baseCs;
        if (scaledCs !== baseCs) baseCs.delete();

        const innerCs = scaledCs.offset(-wt, 'Round', 2, 12);
        if (!innerCs.isEmpty()) {
          const outerSolid = scaledCs.extrude(h);
          const cavH = openTop ? h - wt + 1.5 : h - wt * 2;
          const innerSolid = innerCs.extrude(cavH).translate([0, 0, wt]);
          scaledCs.delete();
          innerCs.delete();

          let hollowed = outerSolid.subtract(innerSolid);
          outerSolid.delete();
          innerSolid.delete();

          // Re-apply any sketch cutout holes through the floor/walls cleanly
          const holePolys = obj.params.sketchData ? buildSketchHolePolygons(obj.params.sketchData.holes ?? []) : [];
          if (holePolys.length > 0) {
            const hSecs = holePolys
              .map((hp) => new M.CrossSection([hp.map((pt) => [pt.x * sxScale, pt.y * syScale] as [number, number])], 'Positive'))
              .filter((hc) => {
                if (hc.isEmpty()) { hc.delete(); return false; }
                return true;
              });
            if (hSecs.length > 0) {
              const hu = hSecs.length === 1 ? hSecs[0] : M.CrossSection.union(hSecs);
              if (hSecs.length > 1) hSecs.forEach((s) => s.delete());
              const hCut = hu.extrude(h + 2).translate([0, 0, -1]);
              hu.delete();
              const punched = hollowed.subtract(hCut);
              hCut.delete();
              if (!punched.isEmpty()) {
                hollowed.delete();
                hollowed = punched;
              } else {
                punched.delete();
              }
            }
          }

          if (!hollowed.isEmpty()) {
            // Apply world Z rotation & translation
            const rotated = Math.abs(obj.rotation.z) > 0.01 ? hollowed.rotate([0, 0, obj.rotation.z]) : hollowed;
            if (rotated !== hollowed) hollowed.delete();
            const placed = rotated.translate([obj.position.x, obj.position.y, obj.position.z]);
            rotated.delete();
            const out = manifoldToCenteredCustomMesh(placed);
            placed.delete();
            return out;
          }
          hollowed.delete();
        } else {
          scaledCs.delete();
          innerCs.delete();
        }
      } else if (baseCs) {
        baseCs.delete();
      }
    }
  }

  const world = buildWorldManifold(obj);
  const b = world.boundingBox();
  const sx = b.max[0] - b.min[0];
  const sy = b.max[1] - b.min[1];
  const sz = b.max[2] - b.min[2];

  if (sx <= wt * 2.1 || sy <= wt * 2.1 || sz <= wt * (openTop ? 1.3 : 2.1)) {
    world.delete();
    return null;
  }

  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;

  // Build uniform inner cavity by scaling toward center by exact wall reduction ratio
  const scaleX = (sx - wt * 2) / sx;
  const scaleY = (sy - wt * 2) / sy;
  const scaleZ = openTop ? (sz - wt + 2) / sz : (sz - wt * 2) / sz;

  const centered = world.translate([-cx, -cy, -cz]);
  const inner = centered.scale([scaleX, scaleY, scaleZ]);
  centered.delete();

  const innerOffsetZ = openTop ? cz + wt / 2 + 1.0 : cz;
  const innerPositioned = inner.translate([cx, cy, innerOffsetZ]);
  inner.delete();

  const hollowed = world.subtract(innerPositioned);
  world.delete();
  innerPositioned.delete();

  if (hollowed.isEmpty()) {
    hollowed.delete();
    return null;
  }

  const out = manifoldToCenteredCustomMesh(hollowed);
  hollowed.delete();
  return out;
}

export interface SplitOptions {
  axis: 'x' | 'y' | 'z';
  /** Cut offset relative to object center (0 = cut right through middle) */
  offsetMm: number;
  connector: 'none' | 'pins' | 'dovetail';
  clearanceMm: number;
  spreadGapMm: number;
}

/**
 * Splits a solid along an X, Y, or Z plane for fitting large projects on smaller beds (e.g. A1 Mini).
 * Optionally adds alignment pins + matching holes or a sliding dovetail connector, and separates both halves.
 */
export function performSplitForPrinter(
  obj: SceneObject,
  opts: SplitOptions
): { partA: { meshData: CustomMeshData; position: Vec3 }; partB: { meshData: CustomMeshData; position: Vec3 } } | null {
  const M = getManifoldSync();
  const world = buildWorldManifold(obj);
  const b = world.boundingBox();
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  const sx = b.max[0] - b.min[0];
  const sy = b.max[1] - b.min[1];
  const sz = b.max[2] - b.min[2];

  const normal: [number, number, number] =
    opts.axis === 'x' ? [1, 0, 0] : opts.axis === 'y' ? [0, 1, 0] : [0, 0, 1];
  const planeCoord = (opts.axis === 'x' ? cx : opts.axis === 'y' ? cy : cz) + opts.offsetMm;

  let [posSide, negSide] = world.splitByPlane(normal, planeCoord);
  world.delete();

  if (posSide.isEmpty() || negSide.isEmpty()) {
    posSide.delete();
    negSide.delete();
    return null;
  }

  const clr = Math.max(0.1, Math.min(0.8, opts.clearanceMm));

  // Add alignment pins or dovetail connector across the cut seam
  if (opts.connector === 'pins') {
    const spanA = opts.axis === 'x' ? sy : sx;
    const spanB = opts.axis === 'z' ? sy : sz;
    const pinR = Math.max(1.5, Math.min(4.0, Math.min(spanA, spanB) * 0.14));
    const pinLen = Math.max(4, Math.min(10, (opts.axis === 'x' ? sx : opts.axis === 'y' ? sy : sz) * 0.16));
    const offsets = spanA > pinR * 7 ? [-spanA * 0.26, spanA * 0.26] : [0];

    for (const off of offsets) {
      let pinPos: [number, number, number];
      let rot: [number, number, number];
      if (opts.axis === 'x') {
        pinPos = [planeCoord, cy + off, cz];
        rot = [0, 90, 0];
      } else if (opts.axis === 'y') {
        pinPos = [cx + off, planeCoord, cz];
        rot = [-90, 0, 0];
      } else {
        pinPos = [cx + off, cy, planeCoord];
        rot = [0, 0, 0];
      }

      // Peg sticking into posSide from negSide
      const pegRaw = M.Manifold.cylinder(pinLen, pinR, pinR * 0.9, 24, false)
        .translate([0, 0, -0.8])
        .rotate(rot)
        .translate(pinPos);

      // Socket cut into posSide with clearance
      const sockRaw = M.Manifold.cylinder(pinLen + 1.0, pinR + clr, pinR + clr, 24, false)
        .translate([0, 0, -0.5])
        .rotate(rot)
        .translate(pinPos);

      const newNeg = negSide.add(pegRaw);
      const newPos = posSide.subtract(sockRaw);
      negSide.delete();
      posSide.delete();
      pegRaw.delete();
      sockRaw.delete();
      negSide = newNeg;
      posSide = newPos;
    }
  } else if (opts.connector === 'dovetail' && opts.axis !== 'z') {
    const span = opts.axis === 'x' ? sy : sx;
    const tailW = Math.max(6, Math.min(18, span * 0.28));
    const tailD = Math.max(4, Math.min(10, (opts.axis === 'x' ? sx : sy) * 0.16));
    const makeTail = (extra: number, isCutter: boolean): ManifoldType => {
      const wTop = tailW + extra * 2;
      const wNeck = tailW * 0.62 + extra * 2;
      const depth = tailD + extra;
      const trap: [number, number][] = [
        [-wNeck / 2, -0.6],
        [wNeck / 2, -0.6],
        [wTop / 2, depth],
        [-wTop / 2, depth],
      ];
      const cs = new M.CrossSection([trap], 'Positive');
      const extH = isCutter ? sz + 0.4 : sz;
      const extZ = isCutter ? b.min[2] - 0.2 : b.min[2];
      const ext = cs.extrude(extH);
      cs.delete();
      const placed =
        opts.axis === 'x'
          ? ext.rotate([0, 0, -90]).translate([planeCoord, cy, extZ])
          : ext.translate([cx, planeCoord, extZ]);
      ext.delete();
      return placed;
    };

    const male = makeTail(0, false);
    const female = makeTail(clr, true);
    const newNeg = negSide.add(male);
    const newPos = posSide.subtract(female);
    negSide.delete();
    posSide.delete();
    male.delete();
    female.delete();
    negSide = newNeg;
    posSide = newPos;
  }

  const gap = Math.max(4, opts.spreadGapMm);
  const resNeg = manifoldToCenteredCustomMesh(negSide);
  const resPos = manifoldToCenteredCustomMesh(posSide);
  negSide.delete();
  posSide.delete();

  // Spread halves apart clearly and place both flat on bed (Z = 0)
  if (opts.axis === 'x') {
    resNeg.position.x -= gap / 2;
    resPos.position.x += gap / 2;
  } else if (opts.axis === 'y') {
    resNeg.position.y -= gap / 2;
    resPos.position.y += gap / 2;
  } else {
    // Z-split: put upper half beside lower half flat on Z = 0 so both print directly on bed!
    resPos.position.x += sx + gap;
    resPos.position.z = 0;
  }
  resNeg.position.z = 0;
  resPos.position.z = 0;

  return { partA: resNeg, partB: resPos };
}

/** True geometric mirror reflection across X, Y, or Z plane passing through object center */
export function performMirrorObject(
  obj: SceneObject,
  axis: 'x' | 'y' | 'z'
): { meshData: CustomMeshData; position: Vec3 } | null {
  const world = buildWorldManifold(obj);
  const b = world.boundingBox();
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  const normal: [number, number, number] =
    axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1];
  const centered = world.translate([-cx, -cy, -cz]);
  world.delete();
  const mirrored = centered.mirror(normal);
  centered.delete();
  const restored = mirrored.translate([cx, cy, cz]);
  mirrored.delete();
  if (restored.isEmpty()) {
    restored.delete();
    return null;
  }
  const out = manifoldToCenteredCustomMesh(restored);
  restored.delete();
  return out;
}

/** Stretch a smooth solid skin (convex hull) bridging 2+ shapes together */
export function performConvexHull(
  objects: SceneObject[]
): { meshData: CustomMeshData; position: Vec3 } | null {
  if (objects.length < 1) return null;
  const M = getManifoldSync();
  const ms = objects.map((o) => buildWorldManifold(o));
  const hulled = M.Manifold.hull(ms);
  ms.forEach((m) => m.delete());
  if (hulled.isEmpty()) {
    hulled.delete();
    return null;
  }
  const out = manifoldToCenteredCustomMesh(hulled);
  hulled.delete();
  return out;
}

/** Smooth and round sharp edges of a solid using Manifold smoothOut + refine */
export function performSmoothSolid(
  obj: SceneObject,
  smoothness = 0.5,
  subdivisions = 2
): { meshData: CustomMeshData; position: Vec3 } | null {
  const world = buildWorldManifold(obj);
  const s = Math.max(0.1, Math.min(1.0, smoothness));
  const n = Math.max(2, Math.min(4, Math.round(subdivisions)));
  const smoothed = world.smoothOut(180, s);
  world.delete();
  const refined = smoothed.refine(n);
  smoothed.delete();
  if (refined.isEmpty()) {
    refined.delete();
    return null;
  }
  const out = manifoldToCenteredCustomMesh(refined);
  refined.delete();
  return out;
}

/** Break disconnected floating/separate solid islands into individual parts */
export function performDecomposeLooseParts(
  obj: SceneObject
): Array<{ meshData: CustomMeshData; position: Vec3 }> {
  const world = buildWorldManifold(obj);
  const pieces = world.decompose();
  world.delete();
  const results: Array<{ meshData: CustomMeshData; position: Vec3 }> = [];
  for (const piece of pieces) {
    if (!piece.isEmpty()) {
      results.push(manifoldToCenteredCustomMesh(piece));
    }
    piece.delete();
  }
  return results;
}

/** Scale a part cleanly to exact target dimensions or expand/shrink by mm per side */
export function performResizeByDeltaOrTarget(
  obj: SceneObject,
  opts: { mode: 'delta'; deltaMm: number } | { mode: 'target'; targetAxis: 'x' | 'y' | 'z'; targetMm: number; uniform: boolean }
): { meshData: CustomMeshData; position: Vec3 } | null {
  const world = buildWorldManifold(obj);
  const b = world.boundingBox();
  const sx = Math.max(0.01, b.max[0] - b.min[0]);
  const sy = Math.max(0.01, b.max[1] - b.min[1]);
  const sz = Math.max(0.01, b.max[2] - b.min[2]);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const minZ = b.min[2];

  let fx = 1, fy = 1, fz = 1;
  if (opts.mode === 'delta') {
    fx = Math.max(0.05, (sx + opts.deltaMm * 2) / sx);
    fy = Math.max(0.05, (sy + opts.deltaMm * 2) / sy);
    fz = Math.max(0.05, (sz + opts.deltaMm * 2) / sz);
  } else {
    const t = Math.max(1, opts.targetMm);
    if (opts.uniform) {
      const f = opts.targetAxis === 'x' ? t / sx : opts.targetAxis === 'y' ? t / sy : t / sz;
      fx = fy = fz = Math.max(0.05, f);
    } else {
      if (opts.targetAxis === 'x') fx = Math.max(0.05, t / sx);
      if (opts.targetAxis === 'y') fy = Math.max(0.05, t / sy);
      if (opts.targetAxis === 'z') fz = Math.max(0.05, t / sz);
    }
  }

  const shifted = world.translate([-cx, -cy, -minZ]);
  world.delete();
  const scaled = shifted.scale([fx, fy, fz]);
  shifted.delete();
  const restored = scaled.translate([cx, cy, minZ]);
  scaled.delete();
  if (restored.isEmpty()) {
    restored.delete();
    return null;
  }
  const out = manifoldToCenteredCustomMesh(restored);
  restored.delete();
  return out;
}

export interface FlangeOptions {
  placement: 'bottom' | 'back';
  marginMm: number;
  thicknessMm: number;
  screwSize: 'M3' | 'M4' | 'M5' | 'M6';
  holeCount: 2 | 4;
}

/** Generate a rounded screw-mount flange plate fitted automatically to any selected part */
export function performCreateMountingFlange(
  obj: SceneObject,
  opts: FlangeOptions
): { meshData: CustomMeshData; position: Vec3 } | null {
  const M = getManifoldSync();
  const world = buildWorldManifold(obj);
  const b = world.boundingBox();
  world.delete();

  const sx = Math.max(8, b.max[0] - b.min[0]);
  const sy = Math.max(8, b.max[1] - b.min[1]);
  const sz = Math.max(8, b.max[2] - b.min[2]);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;

  const margin = Math.max(6, Math.min(35, opts.marginMm));
  const thick = Math.max(2.4, Math.min(12, opts.thicknessMm));
  const screwR = ((SCREW_SPECS[opts.screwSize]?.shaftD ?? 4) + 0.4) / 2;

  let plate: ManifoldType;

  if (opts.placement === 'bottom') {
    const pw = sx + margin * 2;
    const pd = sy + margin * 2;
    const contour = makeRoundedRectContour(pw, pd, Math.min(8, margin * 0.65), 24);
    const cs = new M.CrossSection([contour], 'Positive');
    const raw = cs.extrude(thick);
    cs.delete();

    const holeOffsetX = sx / 2 + margin * 0.5;
    const holeOffsetY = sy / 2 + margin * 0.5;
    const holeCoords: [number, number][] =
      opts.holeCount === 2
        ? [
            [-holeOffsetX, 0],
            [holeOffsetX, 0],
          ]
        : [
            [-holeOffsetX, -holeOffsetY],
            [holeOffsetX, -holeOffsetY],
            [-holeOffsetX, holeOffsetY],
            [holeOffsetX, holeOffsetY],
          ];
    const holes = holeCoords.map(([hx, hy]) =>
      M.Manifold.cylinder(thick + 2, screwR, screwR, 24, false).translate([hx, hy, -1])
    );
    const holeU = M.Manifold.union(holes);
    holes.forEach((h) => h.delete());
    const drilled = raw.subtract(holeU);
    raw.delete();
    holeU.delete();
    plate = drilled.translate([cx, cy, Math.max(0, b.min[2])]);
    drilled.delete();
  } else {
    // Back vertical wall plate along +Y back face of object
    const pw = sx + margin * 2;
    const ph = sz + margin * 1.4;
    const contour = makeRoundedRectContour(pw, ph, Math.min(8, margin * 0.65), 24);
    const cs = new M.CrossSection([contour], 'Positive');
    const raw = cs.extrude(thick, 0, 0, [1, 1], true);
    cs.delete();

    const holeOffsetX = sx / 2 + margin * 0.5;
    const holeOffsetZ = ph / 2 - margin * 0.55;
    const holeCoords: [number, number][] =
      opts.holeCount === 2
        ? [
            [-holeOffsetX, 0],
            [holeOffsetX, 0],
          ]
        : [
            [-holeOffsetX, -holeOffsetZ],
            [holeOffsetX, -holeOffsetZ],
            [-holeOffsetX, holeOffsetZ],
            [holeOffsetX, holeOffsetZ],
          ];
    const holes = holeCoords.map(([hx, hz]) =>
      M.Manifold.cylinder(thick + 2, screwR, screwR, 24, true).translate([hx, hz, 0])
    );
    const holeU = M.Manifold.union(holes);
    holes.forEach((h) => h.delete());
    const drilled = raw.subtract(holeU);
    raw.delete();
    holeU.delete();

    const upright = drilled.rotate([90, 0, 0]);
    drilled.delete();
    const plateZ = Math.max(ph / 2, cz);
    plate = upright.translate([cx, b.max[1] + thick / 2 - 0.8, plateZ]);
    upright.delete();
  }

  const out = manifoldToCenteredCustomMesh(plate);
  plate.delete();
  return out;
}

export interface MeasurementResult {
  partA: { name: string; size: Vec3; center: Vec3; volumeCm3: number };
  partB?: { name: string; size: Vec3; center: Vec3; volumeCm3: number };
  centerDelta?: Vec3;
  centerDistanceMm?: number;
  surfaceGapMm?: number;
  overlaps?: boolean;
}

/** Measure exact dimensions, center-to-center distance, and exact surface gap between 1 or 2 parts */
export function measureSelectedObjects(objects: SceneObject[]): MeasurementResult | null {
  if (objects.length === 0) return null;
  const mA = buildWorldManifold(objects[0]);
  const bA = mA.boundingBox();
  const centerA: Vec3 = {
    x: (bA.min[0] + bA.max[0]) / 2,
    y: (bA.min[1] + bA.max[1]) / 2,
    z: (bA.min[2] + bA.max[2]) / 2,
  };
  const res: MeasurementResult = {
    partA: {
      name: objects[0].name,
      size: { x: bA.max[0] - bA.min[0], y: bA.max[1] - bA.min[1], z: bA.max[2] - bA.min[2] },
      center: centerA,
      volumeCm3: mA.volume() / 1000,
    },
  };

  if (objects.length >= 2) {
    const mB = buildWorldManifold(objects[1]);
    const bB = mB.boundingBox();
    const centerB: Vec3 = {
      x: (bB.min[0] + bB.max[0]) / 2,
      y: (bB.min[1] + bB.max[1]) / 2,
      z: (bB.min[2] + bB.max[2]) / 2,
    };
    const dx = centerB.x - centerA.x;
    const dy = centerB.y - centerA.y;
    const dz = centerB.z - centerA.z;
    const gap = mA.minGap(mB, 1000);
    const inter = mA.intersect(mB);
    const overlaps = !inter.isEmpty();
    inter.delete();

    res.partB = {
      name: objects[1].name,
      size: { x: bB.max[0] - bB.min[0], y: bB.max[1] - bB.min[1], z: bB.max[2] - bB.min[2] },
      center: centerB,
      volumeCm3: mB.volume() / 1000,
    };
    res.centerDelta = { x: dx, y: dy, z: dz };
    res.centerDistanceMm = Math.hypot(dx, dy, dz);
    res.surfaceGapMm = overlaps ? 0 : gap;
    res.overlaps = overlaps;
    mB.delete();
  }

  mA.delete();
  return res;
}

/** Convert a Manifold mesh cleanly for STL/3MF export (with world transforms baked) */
export function getWorldTriangles(obj: SceneObject): {
  positions: Float32Array;
  indices: Uint32Array;
} {
  const world = buildWorldManifold(obj);
  const mesh = world.getMesh();
  world.delete();
  const numProp = mesh.numProp;
  const numVerts = mesh.vertProperties.length / numProp;
  const positions = new Float32Array(numVerts * 3);
  for (let i = 0; i < numVerts; i++) {
    positions[i * 3] = mesh.vertProperties[i * numProp];
    positions[i * 3 + 1] = mesh.vertProperties[i * numProp + 1];
    positions[i * 3 + 2] = mesh.vertProperties[i * numProp + 2];
  }
  return {
    positions,
    indices: new Uint32Array(mesh.triVerts),
  };
}

/** Bake active visible holes into all visible solids for clean export */
export function buildExportSolids(
  objects: SceneObject[],
  mergeAll: boolean
): Array<{ name: string; color: string; positions: Float32Array; indices: Uint32Array }> {
  const M = getManifoldSync();
  const solids = objects.filter((o) => o.visible && !o.isHole);
  const holes = objects.filter((o) => o.visible && o.isHole);
  if (solids.length === 0) return [];

  let holeUnion: ManifoldType | null = null;
  if (holes.length > 0) {
    const holeMs = holes.map((h) => buildWorldManifold(h));
    holeUnion = holeMs.length === 1 ? holeMs[0] : M.Manifold.union(holeMs);
    if (holeMs.length > 1) holeMs.forEach((m) => m.delete());
  }

  const extractData = (m: ManifoldType) => {
    const mesh = m.getMesh();
    const numProp = mesh.numProp;
    const numVerts = mesh.vertProperties.length / numProp;
    const positions = new Float32Array(numVerts * 3);
    for (let i = 0; i < numVerts; i++) {
      positions[i * 3] = mesh.vertProperties[i * numProp];
      positions[i * 3 + 1] = mesh.vertProperties[i * numProp + 1];
      positions[i * 3 + 2] = mesh.vertProperties[i * numProp + 2];
    }
    return { positions, indices: new Uint32Array(mesh.triVerts) };
  };

  try {
    if (mergeAll) {
      const solidMs = solids.map((s) => buildWorldManifold(s));
      let combined = solidMs.length === 1 ? solidMs[0] : M.Manifold.union(solidMs);
      if (solidMs.length > 1) solidMs.forEach((m) => m.delete());

      if (holeUnion) {
        const cut = combined.subtract(holeUnion);
        combined.delete();
        combined = cut;
      }
      if (combined.isEmpty()) {
        combined.delete();
        return [];
      }
      const data = extractData(combined);
      combined.delete();
      return [{ name: solids.length === 1 ? solids[0].name : 'Combined Model', color: solids[0].color, ...data }];
    }

    const results: Array<{ name: string; color: string; positions: Float32Array; indices: Uint32Array }> = [];
    for (const s of solids) {
      let sm = buildWorldManifold(s);
      if (holeUnion) {
        const cut = sm.subtract(holeUnion);
        sm.delete();
        sm = cut;
      }
      if (!sm.isEmpty()) {
        results.push({ name: s.name, color: s.color, ...extractData(sm) });
      }
      sm.delete();
    }
    return results;
  } finally {
    if (holeUnion) holeUnion.delete();
  }
}
