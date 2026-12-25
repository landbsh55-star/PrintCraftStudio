import JSZip from 'jszip';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import type { CustomMeshData, Point2D, SceneObject } from '../types/scene';
import { buildExportSolids, getManifoldSync, manifoldToCenteredCustomMesh } from './manifoldEngine';

/** Export visible scene (or selected parts) to Binary STL (millimeters, watertight) */
export function exportToBinarySTL(objects: SceneObject[], mergeAll = true): Uint8Array {
  const parts = buildExportSolids(objects, mergeAll);
  if (parts.length === 0) {
    throw new Error('No solid geometry left to export. Make sure at least one solid is visible and not completely erased by Holes.');
  }
  let totalTris = 0;
  for (const part of parts) {
    totalTris += part.indices.length / 3;
  }

  const buffer = new ArrayBuffer(84 + totalTris * 50);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const header = 'PrintCraft Studio Binary STL (Units: mm)';
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < header.length ? header.charCodeAt(i) : 32);
  }
  view.setUint32(80, totalTris, true);

  let offset = 84;
  for (const part of parts) {
    const pos = part.positions;
    const idx = part.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t] * 3;
      const i1 = idx[t + 1] * 3;
      const i2 = idx[t + 2] * 3;

      const x0 = pos[i0], y0 = pos[i0 + 1], z0 = pos[i0 + 2];
      const x1 = pos[i1], y1 = pos[i1 + 1], z1 = pos[i1 + 2];
      const x2 = pos[i2], y2 = pos[i2 + 1], z2 = pos[i2 + 2];

      const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
      const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      view.setFloat32(offset, nx, true);
      view.setFloat32(offset + 4, ny, true);
      view.setFloat32(offset + 8, nz, true);

      view.setFloat32(offset + 12, x0, true);
      view.setFloat32(offset + 16, y0, true);
      view.setFloat32(offset + 20, z0, true);

      view.setFloat32(offset + 24, x1, true);
      view.setFloat32(offset + 28, y1, true);
      view.setFloat32(offset + 32, z1, true);

      view.setFloat32(offset + 36, x2, true);
      view.setFloat32(offset + 40, y2, true);
      view.setFloat32(offset + 44, z2, true);

      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }
  }

  return new Uint8Array(buffer);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Export visible scene to valid 3MF (3D Manufacturing Format, OPC ZIP)
 * Compatible with Bambu Studio, OrcaSlicer, PrusaSlicer, and Cura.
 * Preserves millimeter units, separate multi-part objects, names, and material colors.
 */
export async function exportTo3MF(objects: SceneObject[], mergeAll = false): Promise<Uint8Array> {
  const parts = buildExportSolids(objects, mergeAll);
  if (parts.length === 0) {
    throw new Error('No solid geometry left to export. Make sure at least one solid is visible and not completely erased by Holes.');
  }
  const zip = new JSZip();

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  const baseMaterialsXml: string[] = [];
  const objectsXml: string[] = [];
  const buildItemsXml: string[] = [];

  parts.forEach((part, idx) => {
    const objId = idx + 2; // id=1 reserved for basematerials
    const hexColor = /^#[0-9a-fA-F]{6}$/.test(part.color) ? `${part.color.toUpperCase()}FF` : '#38BDF8FF';
    baseMaterialsXml.push(`      <base name="${escapeXml(part.name)}" displaycolor="${hexColor}" />`);

    const verts: string[] = [];
    for (let i = 0; i < part.positions.length; i += 3) {
      verts.push(
        `          <vertex x="${part.positions[i].toFixed(4)}" y="${part.positions[i + 1].toFixed(4)}" z="${part.positions[i + 2].toFixed(4)}" />`
      );
    }

    const tris: string[] = [];
    for (let i = 0; i < part.indices.length; i += 3) {
      tris.push(
        `          <triangle v1="${part.indices[i]}" v2="${part.indices[i + 1]}" v3="${part.indices[i + 2]}" />`
      );
    }

    objectsXml.push(`    <object id="${objId}" name="${escapeXml(part.name)}" type="model" pid="1" pindex="${idx}">
      <mesh>
        <vertices>
${verts.join('\n')}
        </vertices>
        <triangles>
${tris.join('\n')}
        </triangles>
      </mesh>
    </object>`);

    buildItemsXml.push(`    <item objectid="${objId}" />`);
  });

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Application">PrintCraft Studio 1.4.0</metadata>
  <resources>
    <basematerials id="1">
${baseMaterialsXml.join('\n')}
    </basematerials>
${objectsXml.join('\n')}
  </resources>
  <build>
${buildItemsXml.join('\n')}
  </build>
</model>`;

  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rels);
  zip.file('3D/3dmodel.model', modelXml);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

/** Import a binary or ASCII STL file into a centered, bed-resting Manifold CustomMeshData */
export function importSTLBuffer(buffer: ArrayBuffer): { meshData: CustomMeshData; triangleCount: number } {
  const M = getManifoldSync();
  const loader = new STLLoader();
  const geo = loader.parse(buffer);
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count < 3) {
    throw new Error('The STL file does not contain any triangles.');
  }

  // Build indexed mesh via spatial hashing to merge duplicate STL triangle vertices
  const vertMap = new Map<string, number>();
  const vertProps: number[] = [];
  const triVerts: number[] = [];

  const quant = (n: number) => Math.round(n * 10000);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${quant(x)},${quant(y)},${quant(z)}`;
    let idx = vertMap.get(key);
    if (idx === undefined) {
      idx = vertProps.length / 3;
      vertMap.set(key, idx);
      vertProps.push(x, y, z);
    }
    triVerts.push(idx);
  }

  const mesh = new M.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(vertProps),
    triVerts: new Uint32Array(triVerts),
  });
  mesh.merge();

  let solid = M.Manifold.ofMesh(mesh);
  if (solid.isEmpty()) {
    solid.delete();
    // Fallback: keep raw centered geometry if input STL had non-manifold holes
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity;
    for (let i = 0; i < vertProps.length; i += 3) {
      minX = Math.min(minX, vertProps[i]);
      maxX = Math.max(maxX, vertProps[i]);
      minY = Math.min(minY, vertProps[i + 1]);
      maxY = Math.max(maxY, vertProps[i + 1]);
      minZ = Math.min(minZ, vertProps[i + 2]);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    for (let i = 0; i < vertProps.length; i += 3) {
      vertProps[i] -= cx;
      vertProps[i + 1] -= cy;
      vertProps[i + 2] -= minZ;
    }
    return {
      meshData: { vertProperties: vertProps, triVerts },
      triangleCount: triVerts.length / 3,
    };
  }

  const centered = manifoldToCenteredCustomMesh(solid);
  const triCount = solid.numTri();
  solid.delete();
  return {
    meshData: centered.meshData,
    triangleCount: triCount,
  };
}

/** Parse an SVG file into 2D millimeter polygons scaled to targetWidthMm */
export function importSVGText(svgText: string, targetWidthMm = 60): Point2D[][] {
  const loader = new SVGLoader();
  const data = loader.parse(svgText);
  const rawContours: Point2D[][] = [];

  for (const path of data.paths) {
    const shapes = SVGLoader.createShapes(path);
    for (const shape of shapes) {
      const pts = shape.getPoints(12).map((p) => ({ x: p.x, y: -p.y }));
      if (pts.length >= 3) rawContours.push(pts);
      for (const hole of shape.holes) {
        const hpts = hole.getPoints(12).map((p) => ({ x: p.x, y: -p.y }));
        if (hpts.length >= 3) rawContours.push(hpts);
      }
    }
  }

  if (rawContours.length === 0) {
    throw new Error('No closed shapes were found in that SVG file.');
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of rawContours) {
    for (const pt of c) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y);
      maxY = Math.max(maxY, pt.y);
    }
  }

  const span = Math.max(1e-3, maxX - minX);
  const scale = targetWidthMm / span;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return rawContours.map((c) =>
    c.map((pt) => ({
      x: Number(((pt.x - cx) * scale).toFixed(3)),
      y: Number(((pt.y - cy) * scale).toFixed(3)),
    }))
  );
}
