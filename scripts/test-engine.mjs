import assert from 'assert';
import JSZip from 'jszip';
import { createServer } from 'vite';

/**
 * End-to-end automated verification of PrintCraft Studio's Manifold 3D engine,
 * all 17+ shapes, booleans, hollow, split (pins/dovetail), all 5 project builders,
 * STL binary round-trip, 3MF ZIP structure, and printability checks.
 */
async function run() {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });

  try {
    const engine = await vite.ssrLoadModule('/src/engine/manifoldEngine.ts');
    const catalogMod = await vite.ssrLoadModule('/src/engine/shapeCatalog.ts');
    const generators = await vite.ssrLoadModule('/src/engine/generators.ts');
    const exporters = await vite.ssrLoadModule('/src/engine/exporters.ts');
    const printability = await vite.ssrLoadModule('/src/engine/printability.ts');
    const sketchGeo = await vite.ssrLoadModule('/src/engine/sketchGeometry.ts');
    const sceneTypes = await vite.ssrLoadModule('/src/types/scene.ts');

    await engine.initManifoldEngine();
    console.log('[OK] Manifold WASM initialized cleanly');

    // 1. Test every shape in SHAPE_CATALOG
    for (const item of catalogMod.SHAPE_CATALOG) {
      const obj = {
        id: `test_${item.kind}`,
        name: item.label,
        kind: item.kind,
        isHole: Boolean(item.defaultIsHole),
        color: '#38bdf8',
        visible: true,
        locked: false,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        params: JSON.parse(JSON.stringify(item.defaultParams)),
      };
      const m = engine.computeObjectMetrics(obj);
      assert(m.isManifold, `Shape ${item.kind} is not manifold`);
      assert(m.volumeMm3 > 0, `Shape ${item.kind} has zero volume`);
      assert(m.triangleCount >= 4, `Shape ${item.kind} has too few triangles`);
      assert(
        Math.abs(m.min.z) < 0.05,
        `Shape ${item.kind} should rest on Z=0 bed, got min.z=${m.min.z}`
      );
      console.log(
        `  [PASS] Shape ${item.kind.padEnd(12)} | ${m.size.x.toFixed(1)}×${m.size.y.toFixed(1)}×${m.size.z.toFixed(1)} mm | vol=${(m.volumeMm3 / 1000).toFixed(2)} cm³ | tris=${m.triangleCount}`
      );
    }

    // 2. Test 2D Sketch extrude
    const sketchObj = {
      id: 'test_sketch',
      name: 'Sketch',
      kind: 'sketch',
      isHole: false,
      color: '#38bdf8',
      visible: true,
      locked: false,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: {
        height: 10,
        polygons: [
          [
            { x: -20, y: -15 },
            { x: 20, y: -15 },
            { x: 20, y: -5 },
            { x: -10, y: -5 },
            { x: -10, y: 15 },
            { x: -20, y: 15 },
          ],
        ],
      },
    };
    const sketchM = engine.computeObjectMetrics(sketchObj);
    assert(sketchM.isManifold && sketchM.volumeMm3 > 1000, 'Sketch extrusion failed');
    console.log(`[PASS] 2D Sketch Extrude (legacy polygons) | vol=${(sketchM.volumeMm3 / 1000).toFixed(2)} cm³`);

    // 2b. Test Sketch Studio v2: all presets, curves, mirror symmetry, cutout holes, roundness & legacy conversion
    for (const preset of Object.values(sketchGeo.SKETCH_PRESETS)) {
      const finalized = sketchGeo.finalizeSketchForScene(preset.data, preset.roundness);
      const val = sketchGeo.validateSketch(finalized.sketchData, preset.roundness);
      assert(val.valid && !val.selfIntersecting, `Preset ${preset.label} invalid or self-intersecting`);
      const pObj = {
        ...sketchObj,
        id: `preset_${preset.label}`,
        name: preset.label,
        params: {
          height: preset.height,
          sketchRoundness: preset.roundness,
          polygons: finalized.polygons,
          sketchData: finalized.sketchData,
        },
      };
      const pm = engine.computeObjectMetrics(pObj);
      assert(pm.isManifold && pm.volumeMm3 > 200, `Preset ${preset.label} failed manifold check`);
      assert(Math.abs(pm.min.z) < 0.05, `Preset ${preset.label} should sit flat on Z=0`);
      if (preset.data.mirrorX) {
        assert(
          Math.abs(pm.min.x + pm.max.x) < 0.15,
          `Mirrored preset ${preset.label} should be symmetric around X=0, got [${pm.min.x}, ${pm.max.x}]`
        );
      }
      console.log(
        `  [PASS] Sketch Preset "${preset.label}" | ${pm.size.x.toFixed(1)}×${pm.size.y.toFixed(1)}×${pm.size.z.toFixed(1)} mm | vol=${(pm.volumeMm3 / 1000).toFixed(2)} cm³`
      );
    }

    // Verify holes (circle, slot, rect, custom polygon + overlapping holes) cleanly subtract volume without collapsing under outer roundness
    const plateNoHoles = {
      ...sketchObj,
      id: 'sketch_v2_noholes',
      params: {
        height: 10,
        sketchRoundness: 4,
        sketchData: {
          mirrorX: false,
          nodes: [
            { x: -40, y: -25 },
            { x: 40, y: -25 },
            { x: 40, y: 25 },
            { x: -40, y: 25 },
          ],
          holes: [],
        },
      },
    };
    const plateWithHoles = {
      ...plateNoHoles,
      id: 'sketch_v2_holes',
      params: {
        ...plateNoHoles.params,
        sketchData: {
          ...plateNoHoles.params.sketchData,
          holes: [
            { id: 'c1', kind: 'circle', x: -30, y: -15, diameter: 4.25, screwSize: 'M4' },
            { id: 'c2', kind: 'circle', x: -28, y: -15, diameter: 4.25 }, // intentionally overlapping c1
            { id: 's1', kind: 'slot', x: 0, y: 0, width: 24, height: 6, rotationDeg: 30 },
            { id: 'r1', kind: 'rect', x: 24, y: 12, width: 12, height: 8, cornerRadius: 1.5, rotationDeg: 15 },
            {
              id: 'p1',
              kind: 'polygon',
              x: 24,
              y: -12,
              points: [
                { x: 20, y: -16 },
                { x: 30, y: -16 },
                { x: 25, y: -7 },
              ],
            },
          ],
        },
      },
    };
    const mNoHoles = engine.computeObjectMetrics(plateNoHoles);
    const mWithHoles = engine.computeObjectMetrics(plateWithHoles);
    assert(mNoHoles.isManifold && mWithHoles.isManifold, 'Sketch v2 plate not manifold');
    assert(mWithHoles.volumeMm3 < mNoHoles.volumeMm3 - 1500, 'Sketch v2 cutout holes did not reduce volume as expected');

    // Verify curved edge changes width & volume symmetrically in both outward (-8) and inward (+8) directions
    const curvedOutward = {
      ...sketchObj,
      id: 'sketch_v2_curved_out',
      params: {
        height: 12,
        sketchRoundness: 2,
        sketchData: {
          mirrorX: true,
          nodes: [
            { x: 0, y: -20 },
            { x: 30, y: -20, curveBulge: -8 },
            { x: 30, y: 20 },
            { x: 0, y: 20 },
          ],
          holes: [{ id: 'ch1', kind: 'circle', x: 0, y: 0, diameter: 10 }],
        },
      },
    };
    const curvedInward = {
      ...curvedOutward,
      id: 'sketch_v2_curved_in',
      params: {
        ...curvedOutward.params,
        sketchData: {
          ...curvedOutward.params.sketchData,
          nodes: [
            { x: 0, y: -20 },
            { x: 30, y: -20, curveBulge: 8 },
            { x: 30, y: 20 },
            { x: 0, y: 20 },
          ],
        },
      },
    };
    const mCurvedOut = engine.computeObjectMetrics(curvedOutward);
    const mCurvedIn = engine.computeObjectMetrics(curvedInward);
    assert(mCurvedOut.isManifold && Math.abs(mCurvedOut.size.x - 76) < 0.4, `Expected outward curved width ~76mm, got ${mCurvedOut.size.x}`);
    assert(mCurvedIn.isManifold && mCurvedIn.volumeMm3 < mCurvedOut.volumeMm3 - 4000, 'Expected inward curve volume < outward curve volume');
    assert(Math.abs(mCurvedOut.min.x + mCurvedOut.max.x) < 0.15, 'Curved mirrored sketch not symmetric');
    const curvedMirror = curvedOutward;

    // Verify extractRightHalfForMirror & legacy polygon conversion
    const legacyConv = sketchGeo.sketchDataFromLegacyPolygons(sketchObj.params.polygons);
    assert.strictEqual(legacyConv.nodes.length, 6, 'Legacy polygon conversion node count mismatch');
    const extractedHalf = sketchGeo.extractRightHalfForMirror(plateNoHoles.params.sketchData.nodes);
    const mirroredBack = sketchGeo.buildSketchOuterPolygon({ nodes: extractedHalf, holes: [], mirrorX: true }, 0);
    const mb = sketchGeo.computePointsBounds(mirroredBack);
    assert(Math.abs(mb.width - 80) < 0.2 && Math.abs(mb.height - 50) < 0.2, `Mirror extraction failed: ${mb.width}x${mb.height}`);

    // Verify Sketch v2 exports cleanly to both STL and 3MF
    const skStl = exporters.exportToBinarySTL([plateWithHoles], true);
    const sk3mf = await exporters.exportTo3MF([plateWithHoles, curvedMirror], false);
    assert(skStl.byteLength > 200 && sk3mf.byteLength > 500, 'Sketch v2 STL/3MF export failed');
    console.log(`[PASS] Sketch Studio v2 (curves, mirror, 4 hole types, overlap, roundness, STL/3MF export)`);

    // 2c. Test v1.4.0: Sketch Wall mode, Spin 360° Revolve mode, Concave Sketch Hollow, Overhang detector & Empty-export guard
    const wallSketch = {
      ...plateNoHoles,
      id: 'sketch_v2_wall',
      params: {
        height: 20,
        sketchRoundness: 4,
        sketchData: {
          ...plateNoHoles.params.sketchData,
          mode: 'wall',
          wallThickness: 3,
        },
      },
    };
    const mWall = engine.computeObjectMetrics(wallSketch);
    assert(mWall.isManifold && mWall.volumeMm3 < mNoHoles.volumeMm3 * 1.1, 'Sketch wall mode invalid');
    console.log(`[PASS] Sketch Hollow Wall mode | vol=${(mWall.volumeMm3 / 1000).toFixed(2)} cm³`);

    const revolveSketch = {
      ...sketchObj,
      id: 'sketch_v2_revolve',
      params: {
        height: 10,
        sketchRoundness: 1,
        sketchData: {
          mode: 'revolve',
          mirrorX: false,
          nodes: [
            { x: 5, y: 0 },
            { x: 20, y: 0 },
            { x: 24, y: 15, curveBulge: -4 },
            { x: 20, y: 30 },
            { x: 17, y: 30 },
            { x: 17, y: 3 },
            { x: 5, y: 3 },
          ],
          holes: [],
        },
      },
    };
    const mRev = engine.computeObjectMetrics(revolveSketch);
    assert(mRev.isManifold && Math.abs(mRev.min.z) < 0.05, 'Sketch Spin 360° revolve failed');
    assert(Math.abs(mRev.size.x - mRev.size.y) < 0.5 && mRev.size.z > 29, `Unexpected revolve dims: ${mRev.size.x}x${mRev.size.y}x${mRev.size.z}`);
    console.log(`[PASS] Sketch Spin 360° Revolve | ${mRev.size.x.toFixed(1)}×${mRev.size.y.toFixed(1)}×${mRev.size.z.toFixed(1)} mm`);

    // Concave sketch hollow (L-bracket with uniform 2.4mm 2D-offset walls)
    const concaveSketch = {
      ...sketchObj,
      id: 'sketch_concave_l',
      params: {
        height: 24,
        sketchRoundness: 2,
        sketchData: sketchGeo.SKETCH_PRESETS['L-Bracket'].data,
      },
    };
    const concaveBefore = engine.computeObjectMetrics(concaveSketch).volumeMm3;
    const concaveHollow = engine.performHollowShell(concaveSketch, 2.4, true);
    assert(concaveHollow && concaveHollow.meshData.triVerts.length > 0, 'Concave sketch hollow failed');
    const mConcaveHollow = engine.computeObjectMetrics({
      ...concaveSketch,
      id: 'sketch_concave_l_hol',
      kind: 'customMesh',
      position: concaveHollow.position,
      params: { meshData: concaveHollow.meshData },
    });
    assert(mConcaveHollow.isManifold && mConcaveHollow.volumeMm3 < concaveBefore * 0.75, 'Concave hollow volume invalid');
    console.log(`[PASS] Concave 2D-Offset Sketch Hollow | vol ${(concaveBefore / 1000).toFixed(2)} -> ${(mConcaveHollow.volumeMm3 / 1000).toFixed(2)} cm³`);

    // Overhang detection: 45° chamferBox should pass support-free (~0%), while horizontal bridge ledge triggers overhang > 0%
    const chamferObj = {
      ...sketchObj,
      id: 'oh_chamfer',
      kind: 'chamferBox',
      params: { width: 40, depth: 40, height: 20, bevel: 3 },
    };
    const mChamfer = engine.computeObjectMetrics(chamferObj);
    assert((mChamfer.overhangAreaPct ?? 0) < 1.0, `45° bevel should not trigger overhang alert, got ${mChamfer.overhangAreaPct}%`);

    const overhangObj = {
      ...sketchObj,
      id: 'oh_t_rail',
      kind: 'tSlotRail',
      params: { width: 32, depth: 45, height: 14, neckRatio: 0.4 },
    };
    const mOverhang = engine.computeObjectMetrics(overhangObj);
    assert((mOverhang.overhangAreaPct ?? 0) > 5.0, `Expected overhang % > 5 on T-Slot overhang ledges, got ${mOverhang.overhangAreaPct}%`);
    const ohOverlayGeo = engine.buildOverhangOverlayGeometry(overhangObj);
    assert(ohOverlayGeo.getAttribute('position').count >= 6, 'Overhang overlay geometry should contain triangles');
    ohOverlayGeo.dispose();
    console.log(`[PASS] Overhang Risk Analyzer | chamferBox=${mChamfer.overhangAreaPct}% vs T-Slot=${mOverhang.overhangAreaPct}%`);

    // Empty-export guard when a giant hole erases the entire solid
    const giantHole = {
      ...sketchObj,
      id: 'giant_hole',
      kind: 'box',
      isHole: true,
      params: { width: 200, depth: 200, height: 200 },
    };
    let emptyCaught = false;
    try {
      exporters.exportToBinarySTL([chamferObj, giantHole], true);
    } catch {
      emptyCaught = true;
    }
    assert(emptyCaught, 'Expected exportToBinarySTL to throw when holes erase all solids');
    console.log(`[PASS] Empty-Export Protection Guard`);

    // Re-editable generatorMeta attached on Quick-Start Builders
    const genBoxCheck = generators.generateBoxAndLid({
      width: 60, depth: 45, height: 28, wall: 2.4, cornerRadius: 4, includeLid: true, lidStyle: 'lipped', tolerance: 'snug',
    });
    assert(
      genBoxCheck[0].params.generatorMeta?.kind === 'boxLid' &&
      genBoxCheck[1].params.generatorMeta?.groupId === genBoxCheck[0].params.generatorMeta?.groupId,
      'Expected matching generatorMeta groupId on Box & Lid'
    );
    console.log(`[PASS] Re-Editable Builder Metadata (groupId=${genBoxCheck[0].params.generatorMeta.groupId})`);

    // 3. Test Boolean Combine (Box + Cylinder Hole)
    const baseBox = {
      id: 'b1',
      name: 'Base',
      kind: 'roundedBox',
      isHole: false,
      color: '#38bdf8',
      visible: true,
      locked: false,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: { width: 50, depth: 40, height: 20, cornerRadius: 5 },
    };
    const cutterHole = {
      id: 'h1',
      name: 'Screw Hole',
      kind: 'screwHole',
      isHole: true,
      color: '#ef4444',
      visible: true,
      locked: false,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      params: { screwSize: 'M5', headStyle: 'countersunk', height: 22, tolerance: 'snug' },
    };
    const boxVolBefore = engine.computeObjectMetrics(baseBox).volumeMm3;
    const combined = engine.performBooleanCombine([baseBox, cutterHole]);
    assert(combined && combined.meshData.triVerts.length > 0, 'Boolean combine failed');
    const combinedObj = {
      ...baseBox,
      id: 'comb1',
      kind: 'customMesh',
      position: combined.position,
      params: { meshData: combined.meshData },
    };
    const combMetrics = engine.computeObjectMetrics(combinedObj);
    assert(combMetrics.isManifold, 'Combined solid is not manifold');
    assert(combMetrics.volumeMm3 < boxVolBefore, 'Hole did not reduce volume');
    console.log(`[PASS] Boolean Combine (Box - M5 Countersunk Hole) | vol ${(boxVolBefore / 1000).toFixed(2)} -> ${(combMetrics.volumeMm3 / 1000).toFixed(2)} cm³`);

    // 4. Test Hollow Shell
    const hollowed = engine.performHollowShell(baseBox, 2.4, true);
    assert(hollowed, 'Hollow shell failed');
    const hollowObj = {
      ...baseBox,
      id: 'hol1',
      kind: 'customMesh',
      position: hollowed.position,
      params: { meshData: hollowed.meshData },
    };
    const holM = engine.computeObjectMetrics(hollowObj);
    assert(holM.isManifold && holM.volumeMm3 < boxVolBefore * 0.6, 'Hollow shell volume invalid');
    console.log(`[PASS] Hollow Shell (2.4mm open top) | vol ${(holM.volumeMm3 / 1000).toFixed(2)} cm³`);

    // 5. Test Split for Printer (pins + dovetail + z-cut)
    const bigBar = {
      ...baseBox,
      id: 'big1',
      params: { width: 220, depth: 50, height: 30, cornerRadius: 4 },
    };
    for (const opts of [
      { axis: 'x', offsetMm: 0, connector: 'pins', clearanceMm: 0.25, spreadGapMm: 10 },
      { axis: 'x', offsetMm: 0, connector: 'dovetail', clearanceMm: 0.25, spreadGapMm: 10 },
      { axis: 'z', offsetMm: 0, connector: 'pins', clearanceMm: 0.25, spreadGapMm: 10 },
    ]) {
      const splitRes = engine.performSplitForPrinter(bigBar, opts);
      assert(splitRes, `Split failed for ${JSON.stringify(opts)}`);
      const mA = engine.computeObjectMetrics({
        ...bigBar,
        id: 'sA',
        kind: 'customMesh',
        position: splitRes.partA.position,
        params: { meshData: splitRes.partA.meshData },
      });
      const mB = engine.computeObjectMetrics({
        ...bigBar,
        id: 'sB',
        kind: 'customMesh',
        position: splitRes.partB.position,
        params: { meshData: splitRes.partB.meshData },
      });
      assert(mA.isManifold && mB.isManifold, `Split halves not manifold for ${opts.connector}`);
      assert(Math.abs(mA.min.z) < 0.1 && Math.abs(mB.min.z) < 0.1, 'Split halves should rest flat on Z=0');
      console.log(`[PASS] Split (${opts.axis}/${opts.connector}) | PartA=${mA.size.x.toFixed(1)}×${mA.size.y.toFixed(1)}×${mA.size.z.toFixed(1)} | PartB=${mB.size.x.toFixed(1)}×${mB.size.y.toFixed(1)}×${mB.size.z.toFixed(1)}`);
    }

    // 6. Test all 5 Project Generators
    const genSets = [
      ['Box & Lid', generators.generateBoxAndLid({ width: 70, depth: 50, height: 35, wall: 2.4, cornerRadius: 5, includeLid: true, lidStyle: 'lipped', tolerance: 'snug' })],
      ['Organizer Tray', generators.generateOrganizerTray({ width: 140, depth: 100, height: 32, cols: 3, rows: 2, wall: 2.2, cornerRadius: 4, fingerScoop: true })],
      ['Drill Cradle', generators.generateHolderBracket({ style: 'cradle', width: 72, depth: 68, height: 55, thickness: 4.5, slotWidth: 38, screwSize: 'M4', addGussets: true })],
      ['L-Bracket', generators.generateHolderBracket({ style: 'lBracket', width: 60, depth: 55, height: 55, thickness: 4.5, slotWidth: 30, screwSize: 'M4', addGussets: true })],
      ['Wall Hook', generators.generateHolderBracket({ style: 'hook', width: 32, depth: 45, height: 50, thickness: 4.5, slotWidth: 20, screwSize: 'M4', addGussets: false })],
      ['ESP32 Case', generators.generateElectronicsCase({ boardPreset: 'esp32', boardLength: 58, boardWidth: 32, innerHeight: 18, wall: 2.2, batteryBay: true, ventSlots: true, usbCutout: true, includeLid: true, tolerance: 'snug' })],
      ['RPi3 Case', generators.generateElectronicsCase({ boardPreset: 'rpi3', boardLength: 85, boardWidth: 56, innerHeight: 24, wall: 2.2, batteryBay: false, ventSlots: true, usbCutout: true, includeLid: true, tolerance: 'snug' })],
      ['Nameplate', generators.generateNameplate({ text: 'A1 MINI', width: 75, depth: 24, baseThickness: 3.6, textDepth: 1.6, engraved: false, keyringHole: true })],
    ];
    for (const [label, objs] of genSets) {
      assert(objs.length >= 1, `Generator ${label} returned empty`);
      for (const o of objs) {
        const om = engine.computeObjectMetrics(o);
        assert(om.isManifold && om.volumeMm3 > 0, `Generator ${label} part ${o.name} invalid`);
      }
      console.log(`[PASS] Generator "${label}" -> ${objs.length} watertight part(s)`);
    }

    // 7. Test Binary STL Export + Round-Trip Import
    const stlBytes = exporters.exportToBinarySTL([baseBox, cutterHole], true);
    const dv = new DataView(stlBytes.buffer, stlBytes.byteOffset, stlBytes.byteLength);
    const triCount = dv.getUint32(80, true);
    assert(triCount > 20, `Expected >20 STL tris, got ${triCount}`);
    assert.strictEqual(stlBytes.byteLength, 84 + triCount * 50, 'STL byte length mismatch');
    const reimported = exporters.importSTLBuffer(
      stlBytes.buffer.slice(stlBytes.byteOffset, stlBytes.byteOffset + stlBytes.byteLength)
    );
    assert(reimported.triangleCount === triCount, 'STL round-trip triangle mismatch');
    console.log(`[PASS] Binary STL Export + Round-Trip Import (${triCount} triangles, ${stlBytes.byteLength} bytes)`);

    // 8. Test 3MF Export (Multi-part OPC ZIP for Bambu Studio)
    const boxAndLid = generators.generateBoxAndLid({
      width: 60,
      depth: 45,
      height: 28,
      wall: 2.4,
      cornerRadius: 4,
      includeLid: true,
      lidStyle: 'lipped',
      tolerance: 'snug',
    });
    const mfBytes = await exporters.exportTo3MF(boxAndLid, false);
    const zip = await JSZip.loadAsync(mfBytes);
    assert(zip.file('[Content_Types].xml'), '3MF missing [Content_Types].xml');
    assert(zip.file('_rels/.rels'), '3MF missing _rels/.rels');
    const modelXml = await zip.file('3D/3dmodel.model').async('string');
    assert(modelXml.includes('unit="millimeter"'), '3MF missing millimeter unit');
    assert(modelXml.includes('object id="2"') && modelXml.includes('object id="3"'), '3MF missing both multi-part objects');
    console.log(`[PASS] Multi-part .3MF Export (${mfBytes.byteLength} bytes, 2 objects, millimeter units)`);

    // 9. Test True Geometric Mirror
    const mirrored = engine.performMirrorObject(sketchObj, 'x');
    assert(mirrored && mirrored.meshData.triVerts.length > 0, 'Mirror failed');
    const mirrorM = engine.computeObjectMetrics({
      ...sketchObj,
      id: 'mir1',
      kind: 'customMesh',
      position: mirrored.position,
      params: { meshData: mirrored.meshData },
    });
    assert(mirrorM.isManifold && Math.abs(mirrorM.volumeMm3 - sketchM.volumeMm3) < 1, 'Mirrored volume mismatch');
    console.log(`[PASS] True Geometric Mirror | vol=${(mirrorM.volumeMm3 / 1000).toFixed(2)} cm³`);

    // 9b. Test New v1.2 Tools: Convex Hull, Smooth Solid, Decompose, Fit Resize, Mounting Flange, Measure
    const postA = { ...baseBox, id: 'pA', kind: 'cylinder', position: { x: -20, y: 0, z: 0 }, params: { diameter: 14, height: 20 } };
    const postB = { ...baseBox, id: 'pB', kind: 'cylinder', position: { x: 20, y: 0, z: 0 }, params: { diameter: 14, height: 20 } };
    const hullRes = engine.performConvexHull([postA, postB]);
    assert(hullRes && hullRes.meshData.triVerts.length > 0, 'Convex Hull failed');
    const hullM = engine.computeObjectMetrics({ ...postA, id: 'hull1', kind: 'customMesh', position: hullRes.position, params: { meshData: hullRes.meshData } });
    assert(hullM.isManifold && hullM.size.x > 52, 'Hull dimensions invalid');
    console.log(`[PASS] Wrap / Bridge (Hull) | ${hullM.size.x.toFixed(1)}×${hullM.size.y.toFixed(1)}×${hullM.size.z.toFixed(1)} mm`);

    const smoothRes = engine.performSmoothSolid(baseBox, 0.5, 2);
    assert(smoothRes && smoothRes.meshData.triVerts.length > 0, 'Smooth solid failed');
    const smoothM = engine.computeObjectMetrics({ ...baseBox, id: 'sm1', kind: 'customMesh', position: smoothRes.position, params: { meshData: smoothRes.meshData } });
    assert(smoothM.isManifold && smoothM.triangleCount > 200, 'Smoothed solid invalid');
    console.log(`[PASS] Smooth / Round Edges | tris=${smoothM.triangleCount}`);

    const twoCombined = engine.performBooleanCombine([postA, postB]);
    const twoObj = { ...postA, id: 'two1', kind: 'customMesh', position: twoCombined.position, params: { meshData: twoCombined.meshData } };
    const pieces = engine.performDecomposeLooseParts(twoObj);
    assert.strictEqual(pieces.length, 2, `Expected 2 loose pieces, got ${pieces.length}`);
    console.log(`[PASS] Separate Loose Pieces | split into ${pieces.length} parts`);

    const fitRes = engine.performResizeByDeltaOrTarget(baseBox, { mode: 'target', targetAxis: 'x', targetMm: 80, uniform: true });
    const fitM = engine.computeObjectMetrics({ ...baseBox, id: 'fit1', kind: 'customMesh', position: fitRes.position, params: { meshData: fitRes.meshData } });
    assert(Math.abs(fitM.size.x - 80) < 0.2, `Expected 80mm after fit resize, got ${fitM.size.x}`);
    console.log(`[PASS] Exact Fit Resize | ${fitM.size.x.toFixed(1)}×${fitM.size.y.toFixed(1)}×${fitM.size.z.toFixed(1)} mm`);

    const flangeRes = engine.performCreateMountingFlange(baseBox, { placement: 'back', marginMm: 14, thicknessMm: 4.5, screwSize: 'M4', holeCount: 2 });
    const flangeM = engine.computeObjectMetrics({ ...baseBox, id: 'fl1', kind: 'customMesh', position: flangeRes.position, params: { meshData: flangeRes.meshData } });
    assert(flangeM.isManifold && flangeM.size.x > 70, 'Mounting flange invalid');
    console.log(`[PASS] Add Mounting Flange | ${flangeM.size.x.toFixed(1)}×${flangeM.size.y.toFixed(1)}×${flangeM.size.z.toFixed(1)} mm`);

    const meas = engine.measureSelectedObjects([postA, postB]);
    assert(meas && Math.abs(meas.centerDistanceMm - 40) < 0.1 && Math.abs(meas.surfaceGapMm - 26) < 0.2, `Measure failed: ${JSON.stringify(meas)}`);
    console.log(`[PASS] Measure & Gap Ruler | centerDist=${meas.centerDistanceMm.toFixed(1)}mm, surfaceGap=${meas.surfaceGapMm.toFixed(1)}mm`);

    // 10. Test Printability Analyzer (A1 Mini bed fit + oversize detection)
    const a1Mini = sceneTypes.PRINTER_PRESETS[0];
    const bigMetrics = { [bigBar.id]: engine.computeObjectMetrics(bigBar) };
    const report = printability.analyzePrintability([bigBar], bigMetrics, a1Mini, 'balanced');
    assert(!report.fitsBed, 'Expected 220mm bar to trigger A1 Mini oversize error');
    assert(report.issues.some((i) => i.fixAction === 'splitObject'), 'Expected splitObject fixAction');
    assert(report.estimatedGrams > 10 && report.estimatedMinutes > 15, 'Estimates should be positive');
    console.log(`[PASS] Printability Check (detected 220mm oversize on A1 Mini, est=${report.estimatedGrams.toFixed(0)}g / ${report.estimatedMinutes}m)`);

    console.log('\nALL ENGINE & EXPORTER TESTS PASSED!');
  } finally {
    await vite.close();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
