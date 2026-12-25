import type { ShapeKind, ShapeParams } from '../types/scene';

export type ShapeCategory = 'basic' | 'curved' | 'holders' | 'mechanical' | 'creative';

export interface ShapeCatalogItem {
  kind: ShapeKind;
  label: string;
  shortDesc: string;
  category: ShapeCategory;
  defaultIsHole?: boolean;
  defaultColor?: string;
  defaultParams: ShapeParams;
}

export const SHAPE_CATEGORIES: { id: ShapeCategory; label: string }[] = [
  { id: 'basic', label: 'Basic' },
  { id: 'curved', label: 'Curved' },
  { id: 'holders', label: 'Holders & Bins' },
  { id: 'mechanical', label: 'Hardware' },
  { id: 'creative', label: 'Creative' },
];

export const SHAPE_CATALOG: ShapeCatalogItem[] = [
  // ========================
  // BASIC & GEOMETRIC (12)
  // ========================
  {
    kind: 'box',
    label: 'Box',
    shortDesc: 'Simple rectangular block',
    category: 'basic',
    defaultParams: { width: 40, depth: 30, height: 20 },
  },
  {
    kind: 'roundedBox',
    label: 'Rounded Box',
    shortDesc: 'Smooth rounded vertical corners',
    category: 'basic',
    defaultParams: { width: 50, depth: 36, height: 20, cornerRadius: 5, segments: 24 },
  },
  {
    kind: 'chamferBox',
    label: 'Beveled Box',
    shortDesc: '45° angled edges that print cleanly without supports',
    category: 'basic',
    defaultParams: { width: 45, depth: 35, height: 22, bevel: 3 },
  },
  {
    kind: 'cylinder',
    label: 'Cylinder',
    shortDesc: 'Round post, peg, or hole cutter',
    category: 'basic',
    defaultParams: { diameter: 24, height: 30, segments: 48 },
  },
  {
    kind: 'halfCylinder',
    label: 'Half Cylinder',
    shortDesc: 'Flat-sided D-post, curved rib, or trim',
    category: 'basic',
    defaultParams: { diameter: 28, height: 30, segments: 40 },
  },
  {
    kind: 'tube',
    label: 'Tube / Pipe',
    shortDesc: 'Hollow cylinder or sleeve',
    category: 'basic',
    defaultParams: { diameter: 30, innerDiameter: 22, height: 30, segments: 48 },
  },
  {
    kind: 'cone',
    label: 'Cone / Funnel',
    shortDesc: 'Tapered cone or frustum',
    category: 'basic',
    defaultParams: { bottomDiameter: 30, topDiameter: 10, height: 28, segments: 48 },
  },
  {
    kind: 'pyramid',
    label: 'Pyramid',
    shortDesc: '3-to-8 sided pointed pyramid or cap',
    category: 'basic',
    defaultParams: { sides: 4, diameter: 36, height: 28 },
  },
  {
    kind: 'sphere',
    label: 'Sphere / Dome',
    shortDesc: 'Full ball or flat-bottom half dome',
    category: 'basic',
    defaultParams: { diameter: 28, halfDome: false, segments: 36 },
  },
  {
    kind: 'diamond',
    label: 'Gem / Diamond',
    shortDesc: 'Faceted low-poly crystal or decorative topper',
    category: 'basic',
    defaultParams: { sides: 8, diameter: 30, height: 32 },
  },
  {
    kind: 'wedge',
    label: 'Wedge / Ramp',
    shortDesc: 'Angled ramp, brace, or shim',
    category: 'basic',
    defaultParams: { width: 35, depth: 25, height: 22 },
  },
  {
    kind: 'polygon',
    label: 'Polygon Prism',
    shortDesc: 'Triangle, hexagon, or octagon column',
    category: 'basic',
    defaultParams: { sides: 6, diameter: 30, height: 20 },
  },

  // ========================
  // CURVED & CONTOURED (10)
  // ========================
  {
    kind: 'cradle',
    label: 'Curved Cradle / C-Clip',
    shortDesc: 'U-saddle or C-clip for drill barrels, pipes, handles & cables',
    category: 'curved',
    defaultColor: '#22c55e',
    defaultParams: { innerDiameter: 44, wallThickness: 5, arcAngle: 200, depth: 36, segments: 48 },
  },
  {
    kind: 'curvedElbow',
    label: 'Curved Elbow / Bend',
    shortDesc: 'Smooth 45°/90°/180° curved pipe, arm, or hook sweep',
    category: 'curved',
    defaultColor: '#14b8a6',
    defaultParams: { diameter: 20, innerDiameter: 12, bendRadius: 24, arcAngle: 90, hollow: true, segments: 36 },
  },
  {
    kind: 'slot',
    label: 'Rounded Slot / Pill',
    shortDesc: 'Smooth oblong shape for drill grips, straps & bolt slots',
    category: 'curved',
    defaultColor: '#38bdf8',
    defaultParams: { width: 52, depth: 18, height: 12, segments: 32 },
  },
  {
    kind: 'arch',
    label: 'Arch / Curved Bridge',
    shortDesc: 'Smooth curved arch tunnel, bridge, or cable guard',
    category: 'curved',
    defaultColor: '#38bdf8',
    defaultParams: { width: 54, depth: 24, height: 34, wallThickness: 6, segments: 40 },
  },
  {
    kind: 'curvedHandle',
    label: 'Arched Handle / Pull',
    shortDesc: 'Smooth curved grip handle for drawers & toolboxes',
    category: 'curved',
    defaultColor: '#a855f7',
    defaultParams: { width: 80, height: 26, wallThickness: 8, depth: 14, segments: 36 },
  },
  {
    kind: 'filletBlock',
    label: '3D-Rounded Pill Block',
    shortDesc: 'Smoothly rounded on ALL edges (top, bottom & sides)',
    category: 'curved',
    defaultColor: '#38bdf8',
    defaultParams: { width: 50, depth: 34, height: 22, cornerRadius: 5 },
  },
  {
    kind: 'curvedWall',
    label: 'Curved Wall / Arc',
    shortDesc: 'Curved divider, shroud, rim, or semicircular fence',
    category: 'curved',
    defaultColor: '#14b8a6',
    defaultParams: { innerDiameter: 60, wallThickness: 4, arcAngle: 120, height: 24, segments: 40 },
  },
  {
    kind: 'torus',
    label: 'Ring / Loop',
    shortDesc: 'Smooth circular ring, collar, or carabiner loop',
    category: 'curved',
    defaultColor: '#38bdf8',
    defaultParams: { diameter: 36, wallThickness: 6, segments: 40 },
  },
  {
    kind: 'taperAdapter',
    label: 'Square-to-Round Adapter',
    shortDesc: 'Smooth transition from square base to round neck/hose',
    category: 'curved',
    defaultColor: '#14b8a6',
    defaultParams: { width: 50, depth: 50, topDiameter: 34, height: 36, wallThickness: 3, hollow: true },
  },
  {
    kind: 'ribBrace',
    label: 'Curved Corner Brace',
    shortDesc: 'Concave curved gusset for reinforcing shelves & brackets',
    category: 'curved',
    defaultColor: '#f59e0b',
    defaultParams: { width: 32, height: 32, depth: 5 },
  },

  // ========================
  // HOLDERS, CHANNELS & BINS (7)
  // ========================
  {
    kind: 'lStrip',
    label: 'L-Bracket / Angle Bar',
    shortDesc: '90° L-angle bracket, corner guard, or shelf lip',
    category: 'holders',
    defaultColor: '#f59e0b',
    defaultParams: { width: 40, depth: 50, height: 35, wallThickness: 4 },
  },
  {
    kind: 'uChannel',
    label: 'U-Channel / Track',
    shortDesc: 'Sliding track, drawer rail, cable trough, or clamp channel',
    category: 'holders',
    defaultColor: '#38bdf8',
    defaultParams: { width: 32, depth: 65, height: 22, wallThickness: 3.5 },
  },
  {
    kind: 'cableComb',
    label: 'Cable / Tool Comb',
    shortDesc: 'Multi-slot organizer for USB cords, wrenches, or screwdrivers',
    category: 'holders',
    defaultColor: '#14b8a6',
    defaultParams: { slotCount: 4, slotWidth: 7, depth: 26, height: 14, wallThickness: 5 },
  },
  {
    kind: 'jHook',
    label: 'Wall J-Hook',
    shortDesc: 'Curved-tip hanger hook for tools, headphones, or coats',
    category: 'holders',
    defaultColor: '#f59e0b',
    defaultParams: { width: 14, depth: 36, height: 48, wallThickness: 5 },
  },
  {
    kind: 'displayStand',
    label: 'Phone / Tool Stand',
    shortDesc: 'Angled desktop cradle with front lip for phones, tablets & meters',
    category: 'holders',
    defaultColor: '#64748b',
    defaultParams: { width: 64, depth: 58, height: 68, wallThickness: 4.5 },
  },
  {
    kind: 'openBin',
    label: 'Open Box / Bin',
    shortDesc: 'Instant hollow tray or storage bin with rounded corners',
    category: 'holders',
    defaultColor: '#22c55e',
    defaultParams: { width: 65, depth: 50, height: 30, wallThickness: 2.4, cornerRadius: 4 },
  },
  {
    kind: 'roundCup',
    label: 'Round Cup / Tool Pot',
    shortDesc: 'Hollow cylinder holder for pens, pliers, brushes, or bits',
    category: 'holders',
    defaultColor: '#22c55e',
    defaultParams: { diameter: 48, height: 55, wallThickness: 2.6, segments: 48 },
  },

  // ========================
  // HARDWARE & MECHANICAL (12)
  // ========================
  {
    kind: 'screwHole',
    label: 'Screw Hole',
    shortDesc: 'M2–M8 straight, countersunk, or socket-cap cutter',
    category: 'mechanical',
    defaultIsHole: true,
    defaultColor: '#ef4444',
    defaultParams: { screwSize: 'M4', headStyle: 'countersunk', height: 18, tolerance: 'snug' },
  },
  {
    kind: 'keyholeSlot',
    label: 'Keyhole Wall Slot',
    shortDesc: 'Hang-on-a-screw keyhole cutout for back of tool holders',
    category: 'mechanical',
    defaultIsHole: true,
    defaultColor: '#ef4444',
    defaultParams: { diameter: 9.5, innerDiameter: 4.8, slotLength: 14, height: 10 },
  },
  {
    kind: 'hexNut',
    label: 'Hex Nut / Pocket',
    shortDesc: 'Captive hex nut pocket (Hole) or hex spacer',
    category: 'mechanical',
    defaultIsHole: true,
    defaultColor: '#f97316',
    defaultParams: { screwSize: 'M4', height: 5, tolerance: 'snug' },
  },
  {
    kind: 'washer',
    label: 'Washer / Spacer',
    shortDesc: 'Precision standoff ring, bushing, or bolt spacer',
    category: 'mechanical',
    defaultColor: '#64748b',
    defaultParams: { diameter: 18, innerDiameter: 6.4, height: 4, segments: 40 },
  },
  {
    kind: 'mountingTab',
    label: 'Mounting Tab',
    shortDesc: 'Rounded screw-mount ear with built-in bolt hole',
    category: 'mechanical',
    defaultParams: { width: 22, depth: 24, height: 5, holeDiameter: 4.4 },
  },
  {
    kind: 'tSlotRail',
    label: 'T-Slot / Slide Rail',
    shortDesc: 'Sliding rail for modular mounts, batteries & wall docks',
    category: 'mechanical',
    defaultParams: { width: 24, depth: 45, height: 10, neckRatio: 0.55 },
  },
  {
    kind: 'gear',
    label: 'Spur Gear',
    shortDesc: 'Printable mechanical gear with center bore',
    category: 'mechanical',
    defaultParams: { teeth: 18, moduleSize: 2.0, height: 8, boreDiameter: 5 },
  },
  {
    kind: 'knurledKnob',
    label: 'Grip Thumb Knob',
    shortDesc: 'Ribbed circular hand-turn knob with center bolt/shaft bore',
    category: 'mechanical',
    defaultColor: '#f97316',
    defaultParams: { diameter: 32, height: 14, teeth: 16, boreDiameter: 6 },
  },
  {
    kind: 'hingeLeaf',
    label: 'Hinge Knuckle Leaf',
    shortDesc: 'Printable door/lid hinge plate with pin barrel & screw holes',
    category: 'mechanical',
    defaultColor: '#64748b',
    defaultParams: { width: 28, depth: 36, height: 4, diameter: 10, innerDiameter: 4.4 },
  },
  {
    kind: 'dovetail',
    label: 'Dovetail Joint',
    shortDesc: 'Sliding connector for modular interlocking parts',
    category: 'mechanical',
    defaultParams: { width: 16, depth: 10, height: 24, tolerance: 'snug' },
  },
  {
    kind: 'snapClip',
    label: 'Snap-Fit Clip',
    shortDesc: 'Flexible latching arm with retaining lip',
    category: 'mechanical',
    defaultParams: { width: 12, depth: 22, height: 3.2, lipSize: 2.2 },
  },
  {
    kind: 'pin',
    label: 'Alignment Pin',
    shortDesc: 'Chamfered dowel peg for joining parts cleanly',
    category: 'mechanical',
    defaultParams: { diameter: 6, height: 14, chamferTip: true },
  },

  // ========================
  // CREATIVE & UTILITY (6)
  // ========================
  {
    kind: 'text',
    label: '3D Text',
    shortDesc: 'Raised or engraved custom label',
    category: 'creative',
    defaultColor: '#f59e0b',
    defaultParams: { text: 'TOOLS', fontSize: 16, height: 4, bold: true },
  },
  {
    kind: 'star',
    label: 'Star / Badge',
    shortDesc: '3-to-12 point star, badge, or star knob',
    category: 'creative',
    defaultColor: '#ec4899',
    defaultParams: { points: 5, diameter: 34, innerDiameter: 18, height: 10, boreDiameter: 0 },
  },
  {
    kind: 'heart',
    label: 'Heart',
    shortDesc: 'Smooth 3D heart for gifts, tags, or keychains',
    category: 'creative',
    defaultColor: '#ec4899',
    defaultParams: { diameter: 36, height: 8 },
  },
  {
    kind: 'arrow',
    label: 'Arrow / Pointer',
    shortDesc: '3D sign arrow, dial pointer, or direction marker',
    category: 'creative',
    defaultColor: '#f59e0b',
    defaultParams: { width: 46, depth: 26, height: 6 },
  },
  {
    kind: 'cross',
    label: 'Cross / Plus',
    shortDesc: 'Plus/X divider insert, reinforcement rib, or symbol',
    category: 'creative',
    defaultColor: '#38bdf8',
    defaultParams: { width: 40, wallThickness: 10, height: 12 },
  },
  {
    kind: 'hexGrid',
    label: 'Honeycomb Vent Panel',
    shortDesc: 'Lightweight hex mesh panel for vents, coasters & strong walls',
    category: 'creative',
    defaultColor: '#14b8a6',
    defaultParams: { width: 70, depth: 50, height: 4, cellSize: 10, wallThickness: 2.2 },
  },
];

export const SCREW_SPECS: Record<
  NonNullable<ShapeParams['screwSize']>,
  { shaftD: number; headD: number; headH: number; nutFlat: number; nutH: number }
> = {
  M2: { shaftD: 2.0, headD: 3.8, headH: 1.6, nutFlat: 4.0, nutH: 1.6 },
  'M2.5': { shaftD: 2.5, headD: 4.7, headH: 2.0, nutFlat: 5.0, nutH: 2.0 },
  M3: { shaftD: 3.0, headD: 5.8, headH: 2.4, nutFlat: 5.5, nutH: 2.4 },
  M4: { shaftD: 4.0, headD: 7.5, headH: 3.2, nutFlat: 7.0, nutH: 3.2 },
  M5: { shaftD: 5.0, headD: 9.2, headH: 4.0, nutFlat: 8.0, nutH: 4.0 },
  M6: { shaftD: 6.0, headD: 11.0, headH: 4.8, nutFlat: 10.0, nutH: 5.0 },
  M8: { shaftD: 8.0, headD: 14.5, headH: 6.4, nutFlat: 13.0, nutH: 6.5 },
};
