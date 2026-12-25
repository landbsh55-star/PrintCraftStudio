import { FIT_CLEARANCE_MM, type FitTolerance, type SceneObject } from '../types/scene';
import { getManifoldSync, manifoldToCenteredCustomMesh } from './manifoldEngine';
import { SCREW_SPECS } from './shapeCatalog';

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function makeRoundedBoxManifold(w: number, d: number, h: number, r: number) {
  const M = getManifoldSync();
  const hw = Math.max(0.2, w / 2);
  const hd = Math.max(0.2, d / 2);
  const cr = Math.max(0, Math.min(r, hw - 0.1, hd - 0.1));
  if (cr < 0.05) {
    return M.Manifold.cube([w, d, h], true).translate([0, 0, h / 2]);
  }
  const per = 6;
  const pts: [number, number][] = [];
  const corners: [number, number, number, number][] = [
    [hw - cr, -hd + cr, -Math.PI / 2, 0],
    [hw - cr, hd - cr, 0, Math.PI / 2],
    [-hw + cr, hd - cr, Math.PI / 2, Math.PI],
    [-hw + cr, -hd + cr, Math.PI, Math.PI * 1.5],
  ];
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= per; i++) {
      const a = a0 + ((a1 - a0) * i) / per;
      pts.push([cx + Math.cos(a) * cr, cy + Math.sin(a) * cr]);
    }
  }
  const cs = new M.CrossSection([pts], 'Positive');
  const solid = cs.extrude(h);
  cs.delete();
  return solid;
}

// ============================================================
// 1. BOX & LID GENERATOR
// ============================================================
export interface BoxLidConfig {
  width: number;
  depth: number;
  height: number;
  wall: number;
  cornerRadius: number;
  includeLid: boolean;
  lidStyle: 'lipped' | 'flush';
  tolerance: FitTolerance;
}

export function generateBoxAndLid(cfg: BoxLidConfig): SceneObject[] {
  const w = Math.max(16, cfg.width);
  const d = Math.max(16, cfg.depth);
  const h = Math.max(10, cfg.height);
  const wt = Math.max(1.2, Math.min(8, cfg.wall));
  const cr = Math.max(0, Math.min(cfg.cornerRadius, Math.min(w, d) * 0.35));
  const clr = FIT_CLEARANCE_MM[cfg.tolerance];

  const outer = makeRoundedBoxManifold(w, d, h, cr);
  const inner = makeRoundedBoxManifold(
    Math.max(4, w - wt * 2),
    Math.max(4, d - wt * 2),
    h,
    Math.max(0, cr - wt)
  ).translate([0, 0, wt]);
  const boxM = outer.subtract(inner);
  outer.delete();
  inner.delete();

  const boxBaked = manifoldToCenteredCustomMesh(boxM);
  boxM.delete();
  const groupId = uid('gen_box');
  const savedCfg = { ...cfg };

  const results: SceneObject[] = [
    {
      id: uid('box'),
      name: `Custom Box (${w}×${d}×${h})`,
      kind: 'customMesh',
      isHole: false,
      color: '#38bdf8',
      visible: true,
      locked: false,
      position: { x: cfg.includeLid ? -(w / 2 + 6) : 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        meshData: boxBaked.meshData,
        generatorMeta: { kind: 'boxLid', groupId, role: 'primary', config: savedCfg },
      },
    },
  ];

  if (cfg.includeLid) {
    const lidTop = makeRoundedBoxManifold(w, d, wt, cr);
    let lidM = lidTop;
    if (cfg.lidStyle === 'lipped') {
      const lipW = Math.max(4, w - wt * 2 - clr * 2);
      const lipD = Math.max(4, d - wt * 2 - clr * 2);
      const lipH = Math.max(2.5, Math.min(6, h * 0.2));
      const lipOuter = makeRoundedBoxManifold(lipW, lipD, lipH, Math.max(0, cr - wt)).translate([0, 0, wt]);
      const lipInner = makeRoundedBoxManifold(
        Math.max(2, lipW - wt * 2),
        Math.max(2, lipD - wt * 2),
        lipH + 1,
        Math.max(0, cr - wt * 2)
      ).translate([0, 0, wt - 0.2]);
      const lipRing = lipOuter.subtract(lipInner);
      lipOuter.delete();
      lipInner.delete();
      lidM = lidTop.add(lipRing);
      lidTop.delete();
      lipRing.delete();
    }
    const lidBaked = manifoldToCenteredCustomMesh(lidM);
    lidM.delete();
    results.push({
      id: uid('lid'),
      name: `Box Lid (${cfg.tolerance} fit)`,
      kind: 'customMesh',
      isHole: false,
      color: '#22c55e',
      visible: true,
      locked: false,
      position: { x: w / 2 + 6, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        meshData: lidBaked.meshData,
        generatorMeta: { kind: 'boxLid', groupId, role: 'lid', config: savedCfg },
      },
    });
  }

  return results;
}

// ============================================================
// 2. DRAWER & ORGANIZER TRAY GENERATOR
// ============================================================
export interface OrganizerConfig {
  width: number;
  depth: number;
  height: number;
  cols: number;
  rows: number;
  wall: number;
  cornerRadius: number;
  fingerScoop: boolean;
}

export function generateOrganizerTray(cfg: OrganizerConfig): SceneObject[] {
  const M = getManifoldSync();
  const w = Math.max(30, cfg.width);
  const d = Math.max(30, cfg.depth);
  const h = Math.max(12, cfg.height);
  const wt = Math.max(1.4, Math.min(6, cfg.wall));
  const cols = Math.max(1, Math.min(6, Math.round(cfg.cols)));
  const rows = Math.max(1, Math.min(6, Math.round(cfg.rows)));
  const cr = Math.max(0, Math.min(cfg.cornerRadius, 12));

  let tray = makeRoundedBoxManifold(w, d, h, cr);
  const cellW = (w - wt * (cols + 1)) / cols;
  const cellD = (d - wt * (rows + 1)) / rows;

  const cutouts = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const cx = -w / 2 + wt + cellW / 2 + c * (cellW + wt);
      const cy = -d / 2 + wt + cellD / 2 + r * (cellD + wt);
      const pocket = makeRoundedBoxManifold(
        Math.max(4, cellW),
        Math.max(4, cellD),
        h,
        Math.min(2, cr * 0.5)
      ).translate([cx, cy, wt]);
      cutouts.push(pocket);
    }
  }

  if (cfg.fingerScoop && h >= 18) {
    const scoopR = Math.min(w * 0.16, h * 0.45, 16);
    const scoop = M.Manifold.cylinder(wt * 3, scoopR, scoopR, 32, true)
      .rotate([90, 0, 0])
      .translate([0, -d / 2, h]);
    cutouts.push(scoop);
  }

  const cutUnion = cutouts.length === 1 ? cutouts[0] : M.Manifold.union(cutouts);
  if (cutouts.length > 1) cutouts.forEach((c) => c.delete());

  const finalTray = tray.subtract(cutUnion);
  tray.delete();
  cutUnion.delete();

  const baked = manifoldToCenteredCustomMesh(finalTray);
  finalTray.delete();
  const groupId = uid('gen_org');

  return [
    {
      id: uid('org'),
      name: `Organizer Tray (${cols}×${rows})`,
      kind: 'customMesh',
      isHole: false,
      color: '#14b8a6',
      visible: true,
      locked: false,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        meshData: baked.meshData,
        generatorMeta: { kind: 'organizer', groupId, role: 'primary', config: { ...cfg } },
      },
    },
  ];
}

// ============================================================
// 3. TOOL HOLDER & WALL BRACKET GENERATOR
// ============================================================
export interface HolderBracketConfig {
  style: 'cradle' | 'lBracket' | 'hook';
  width: number;
  depth: number;
  height: number;
  thickness: number;
  slotWidth: number;
  screwSize: 'M3' | 'M4' | 'M5' | 'M6';
  addGussets: boolean;
}

export function generateHolderBracket(cfg: HolderBracketConfig): SceneObject[] {
  const M = getManifoldSync();
  const w = Math.max(20, cfg.width);
  const d = Math.max(20, cfg.depth);
  const h = Math.max(20, cfg.height);
  const t = Math.max(2.4, Math.min(12, cfg.thickness));
  const screwR = ((SCREW_SPECS[cfg.screwSize]?.shaftD ?? 4) + 0.4) / 2;

  let solid;

  if (cfg.style === 'lBracket') {
    const back = M.Manifold.cube([w, t, h], true).translate([0, -d / 2 + t / 2, h / 2]);
    const base = M.Manifold.cube([w, d, t], true).translate([0, 0, t / 2]);
    let combined = back.add(base);
    back.delete();
    base.delete();

    if (cfg.addGussets) {
      const gussetTri: [number, number][] = [
        [-d / 2 + t, t],
        [d / 2 - 2, t],
        [-d / 2 + t, h - 2],
      ];
      const cs = new M.CrossSection([gussetTri], 'Positive');
      const gRaw = cs.extrude(t, 0, 0, [1, 1], true).rotate([90, 0, 90]);
      cs.delete();
      const gLeft = gRaw.translate([-w / 2 + t / 2, 0, 0]);
      const gRight = gRaw.translate([w / 2 - t / 2, 0, 0]);
      gRaw.delete();
      const withG = M.Manifold.union([combined, gLeft, gRight]);
      combined.delete();
      gLeft.delete();
      gRight.delete();
      combined = withG;
    }

    // Mounting screw holes on back plate + shelf
    const holes = [];
    const holeOffset = Math.min(w * 0.28, w / 2 - t - screwR - 2);
    const xs = w >= 42 ? [-holeOffset, holeOffset] : [0];
    for (const x of xs) {
      holes.push(
        M.Manifold.cylinder(t * 3, screwR, screwR, 28, true)
          .rotate([90, 0, 0])
          .translate([x, -d / 2 + t / 2, h * 0.65])
      );
      holes.push(
        M.Manifold.cylinder(t * 3, screwR, screwR, 28, true).translate([x, d * 0.18, t / 2])
      );
    }
    const holeU = M.Manifold.union(holes);
    holes.forEach((hl) => hl.delete());
    solid = combined.subtract(holeU);
    combined.delete();
    holeU.delete();
  } else if (cfg.style === 'cradle') {
    // Wall-mount drill / tool U-cradle
    const slotW = Math.max(10, Math.min(w - t * 2.5, cfg.slotWidth));
    const back = makeRoundedBoxManifold(w, t, h, 3).translate([0, -d / 2 + t / 2, 0]);
    const shelf = makeRoundedBoxManifold(w, d, t * 1.4, 4);
    const slotCut = makeRoundedBoxManifold(slotW, d * 0.85, t * 4, Math.min(6, slotW * 0.35)).translate([
      0,
      d * 0.14,
      -1,
    ]);
    const cradleShelf = shelf.subtract(slotCut);
    shelf.delete();
    slotCut.delete();

    let combined = back.add(cradleShelf);
    back.delete();
    cradleShelf.delete();

    if (cfg.addGussets) {
      const gTri: [number, number][] = [
        [-d / 2 + t, t * 1.4],
        [d / 2 - 4, t * 1.4],
        [-d / 2 + t, h - 4],
      ];
      const cs = new M.CrossSection([gTri], 'Positive');
      const gRaw = cs.extrude(t, 0, 0, [1, 1], true).rotate([90, 0, 90]);
      cs.delete();
      const gL = gRaw.translate([-w / 2 + t / 2, 0, 0]);
      const gR = gRaw.translate([w / 2 - t / 2, 0, 0]);
      gRaw.delete();
      const withG = M.Manifold.union([combined, gL, gR]);
      combined.delete();
      gL.delete();
      gR.delete();
      combined = withG;
    }

    const xs = w >= 48 ? [-w * 0.28, w * 0.28] : [0];
    const holes = xs.map((x) =>
      M.Manifold.cylinder(t * 3, screwR, screwR, 28, true)
        .rotate([90, 0, 0])
        .translate([x, -d / 2 + t / 2, h * 0.68])
    );
    const holeU = holes.length === 1 ? holes[0] : M.Manifold.union(holes);
    if (holes.length > 1) holes.forEach((hl) => hl.delete());
    solid = combined.subtract(holeU);
    combined.delete();
    holeU.delete();
  } else {
    // Heavy-duty wall hook
    const hookProfile: [number, number][] = [
      [0, 0],
      [t, 0],
      [t, d * 0.4],
      [h * 0.65, d * 0.4],
      [h * 0.65, d],
      [h * 0.65 - t, d],
      [h * 0.65 - t, d * 0.4 + t],
      [0, d * 0.4 + t],
    ];
    // Build cleaner J-hook: backplate + horizontal arm + upturned lip
    const back = makeRoundedBoxManifold(w, t, h, 3).translate([0, -d / 2 + t / 2, 0]);
    const arm = makeRoundedBoxManifold(w * 0.72, d, t, 3);
    const lipH = Math.max(10, h * 0.35);
    const lip = makeRoundedBoxManifold(w * 0.72, t, lipH, 2.5).translate([0, d / 2 - t / 2, 0]);
    const combined = M.Manifold.union([back, arm, lip]);
    back.delete();
    arm.delete();
    lip.delete();
    void hookProfile;

    const h1 = M.Manifold.cylinder(t * 3, screwR, screwR, 28, true)
      .rotate([90, 0, 0])
      .translate([0, -d / 2 + t / 2, h * 0.72]);
    solid = combined.subtract(h1);
    combined.delete();
    h1.delete();
  }

  const baked = manifoldToCenteredCustomMesh(solid);
  solid.delete();

  const styleName =
    cfg.style === 'cradle' ? 'Tool Cradle Holder' : cfg.style === 'lBracket' ? 'L-Bracket' : 'Wall Hook';
  const groupId = uid('gen_holder');

  return [
    {
      id: uid('holder'),
      name: styleName,
      kind: 'customMesh',
      isHole: false,
      color: '#f59e0b',
      visible: true,
      locked: false,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        meshData: baked.meshData,
        generatorMeta: { kind: 'holder', groupId, role: 'primary', config: { ...cfg } },
      },
    },
  ];
}

// ============================================================
// 4. ELECTRONICS ENCLOSURE GENERATOR (RPi / ESP32 / Custom)
// ============================================================
export interface ElectronicsCaseConfig {
  boardPreset: 'esp32' | 'rpi3' | 'rpi5' | 'arduino' | 'custom';
  boardLength: number;
  boardWidth: number;
  innerHeight: number;
  wall: number;
  batteryBay: boolean;
  ventSlots: boolean;
  usbCutout: boolean;
  includeLid: boolean;
  tolerance: FitTolerance;
}

export const BOARD_PRESETS: Record<
  ElectronicsCaseConfig['boardPreset'],
  { label: string; length: number; width: number; height: number; mountInset: number }
> = {
  esp32: { label: 'ESP32-S3 Dev / Screen Board', length: 58, width: 32, height: 18, mountInset: 3.0 },
  rpi3: { label: 'Raspberry Pi 3 / 4', length: 85, width: 56, height: 24, mountInset: 3.5 },
  rpi5: { label: 'Raspberry Pi 5', length: 85, width: 56, height: 28, mountInset: 3.5 },
  arduino: { label: 'Arduino Uno', length: 68.6, width: 53.4, height: 22, mountInset: 4.0 },
  custom: { label: 'Custom Board Size', length: 60, width: 40, height: 20, mountInset: 3.5 },
};

export function generateElectronicsCase(cfg: ElectronicsCaseConfig): SceneObject[] {
  const M = getManifoldSync();
  const wt = Math.max(1.6, Math.min(5, cfg.wall));
  const clr = FIT_CLEARANCE_MM[cfg.tolerance];
  const innerL = Math.max(20, cfg.boardLength) + clr * 2 + 1.0;
  const innerW = Math.max(16, cfg.boardWidth) + clr * 2 + 1.0;
  const extraBatteryH = cfg.batteryBay ? 10 : 0;
  const innerH = Math.max(10, cfg.innerHeight) + extraBatteryH;

  const outerL = innerL + wt * 2;
  const outerW = innerW + wt * 2;
  const outerH = innerH + wt;

  const outer = makeRoundedBoxManifold(outerL, outerW, outerH, 4);
  const cavity = makeRoundedBoxManifold(innerL, innerW, innerH + 2, 2.2).translate([0, 0, wt]);
  let shell = outer.subtract(cavity);
  outer.delete();
  cavity.delete();

  // Add 4 corner PCB standoffs inside
  const standoffH = cfg.batteryBay ? 11 : 4.5;
  const inset = Math.min(5, Math.min(innerL, innerW) * 0.14);
  const standoffs = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const post = M.Manifold.cylinder(standoffH, 3.0, 3.0, 20, false);
      const hole = M.Manifold.cylinder(standoffH + 1, 1.35, 1.35, 16, false);
      const st = post.subtract(hole).translate([
        sx * (innerL / 2 - inset),
        sy * (innerW / 2 - inset),
        wt,
      ]);
      post.delete();
      hole.delete();
      standoffs.push(st);
    }
  }
  const withPosts = M.Manifold.union([shell, ...standoffs]);
  shell.delete();
  standoffs.forEach((s) => s.delete());
  shell = withPosts;

  // USB / Power port cutout on one short wall
  const cuts = [];
  if (cfg.usbCutout) {
    const portW = Math.min(14, innerW * 0.4);
    const portH = Math.min(8, innerH * 0.45);
    const usb = makeRoundedBoxManifold(wt * 3, portW, portH, 1.5).translate([
      -outerL / 2 + wt / 2,
      0,
      wt + standoffH + 1,
    ]);
    cuts.push(usb);
  }

  // Ventilation slots on both long sides
  if (cfg.ventSlots && outerL >= 40) {
    const slotCount = Math.min(6, Math.max(3, Math.floor(innerL / 12)));
    const spacing = (innerL * 0.65) / slotCount;
    for (let i = 0; i < slotCount; i++) {
      const x = -((slotCount - 1) * spacing) / 2 + i * spacing;
      const vSlot = makeRoundedBoxManifold(2.8, outerW + 4, Math.min(9, innerH * 0.42), 1.2).translate([
        x,
        0,
        wt + innerH * 0.45,
      ]);
      cuts.push(vSlot);
    }
  }

  if (cuts.length > 0) {
    const cutU = cuts.length === 1 ? cuts[0] : M.Manifold.union(cuts);
    if (cuts.length > 1) cuts.forEach((c) => c.delete());
    const finalShell = shell.subtract(cutU);
    shell.delete();
    cutU.delete();
    shell = finalShell;
  }

  const caseBaked = manifoldToCenteredCustomMesh(shell);
  shell.delete();

  const presetLabel = BOARD_PRESETS[cfg.boardPreset]?.label ?? 'Electronics';
  const groupId = uid('gen_elec');
  const savedCfg = { ...cfg };
  const out: SceneObject[] = [
    {
      id: uid('case'),
      name: `${presetLabel} Case`,
      kind: 'customMesh',
      isHole: false,
      color: '#64748b',
      visible: true,
      locked: false,
      position: { x: 0, y: cfg.includeLid ? -(outerW / 2 + 6) : 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        meshData: caseBaked.meshData,
        generatorMeta: { kind: 'electronics', groupId, role: 'primary', config: savedCfg },
      },
    },
  ];

  if (cfg.includeLid) {
    const lidTop = makeRoundedBoxManifold(outerL, outerW, wt, 4);
    const lipL = Math.max(8, innerL - clr * 2);
    const lipW = Math.max(8, innerW - clr * 2);
    const lipOuter = makeRoundedBoxManifold(lipL, lipW, 3.0, 2.0).translate([0, 0, wt]);
    const lipInner = makeRoundedBoxManifold(
      Math.max(4, lipL - wt * 2),
      Math.max(4, lipW - wt * 2),
      4.0,
      1.2
    ).translate([0, 0, wt - 0.2]);
    const lip = lipOuter.subtract(lipInner);
    lipOuter.delete();
    lipInner.delete();
    const lidM = lidTop.add(lip);
    lidTop.delete();
    lip.delete();

    const lidBaked = manifoldToCenteredCustomMesh(lidM);
    lidM.delete();
    out.push({
      id: uid('caselid'),
      name: `${presetLabel} Lid`,
      kind: 'customMesh',
      isHole: false,
      color: '#38bdf8',
      visible: true,
      locked: false,
      position: { x: 0, y: outerW / 2 + 6, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        meshData: lidBaked.meshData,
        generatorMeta: { kind: 'electronics', groupId, role: 'lid', config: savedCfg },
      },
    });
  }

  return out;
}

// ============================================================
// 5. NAMEPLATE / KEYCHAIN / SIGN GENERATOR
// ============================================================
export interface NameplateConfig {
  text: string;
  width: number;
  depth: number;
  baseThickness: number;
  textDepth: number;
  engraved: boolean;
  keyringHole: boolean;
}

export function generateNameplate(cfg: NameplateConfig): SceneObject[] {
  const w = Math.max(24, cfg.width);
  const d = Math.max(14, cfg.depth);
  const baseH = Math.max(2, cfg.baseThickness);
  const textH = Math.max(0.8, cfg.textDepth);

  const plateObj: SceneObject = {
    id: uid('plate'),
    name: `Plate Base (${cfg.text || 'Label'})`,
    kind: 'roundedBox',
    isHole: false,
    color: '#38bdf8',
    visible: true,
    locked: false,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    params: { width: w, depth: d, height: baseH, cornerRadius: Math.min(6, d * 0.35), segments: 24 },
  };

  const fontSize = Math.max(6, Math.min(d * 0.52, (w * 0.72) / Math.max(2, (cfg.text || 'LABEL').length * 0.65)));
  const textObj: SceneObject = {
    id: uid('labeltxt'),
    name: `Label "${cfg.text || 'TOOLS'}"`,
    kind: 'text',
    isHole: cfg.engraved,
    color: cfg.engraved ? '#ef4444' : '#f59e0b',
    visible: true,
    locked: false,
    position: {
      x: cfg.keyringHole ? 3 : 0,
      y: 0,
      z: cfg.engraved ? Math.max(0.6, baseH - textH) : baseH - 0.15,
    },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    params: { text: cfg.text || 'TOOLS', fontSize: Number(fontSize.toFixed(1)), height: textH + 0.3, bold: true },
  };

  const out: SceneObject[] = [plateObj, textObj];

  if (cfg.keyringHole) {
    out.push({
      id: uid('keyhole'),
      name: 'Keyring Hole',
      kind: 'cylinder',
      isHole: true,
      color: '#ef4444',
      visible: true,
      locked: false,
      position: { x: -w / 2 + Math.min(8, d * 0.35), y: 0, z: -0.5 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: { diameter: 5.2, height: baseH + 2, segments: 32 },
    });
  }

  return out;
}
