import type {
  ObjectMetrics,
  PrinterPreset,
  PrintabilityIssue,
  PrintabilityReport,
  SceneObject,
  StrengthMode,
} from '../types/scene';

/**
 * Computes practical 3D printability checks & A1 Mini-calibrated PLA estimates.
 * Uses exact Manifold volume + surface area so estimates track real geometry changes.
 */
export function analyzePrintability(
  objects: SceneObject[],
  metricsMap: Record<string, ObjectMetrics>,
  printer: PrinterPreset,
  strengthMode: StrengthMode
): PrintabilityReport {
  const solidObjects = objects.filter((o) => o.visible && !o.isHole);
  const issues: PrintabilityIssue[] = [];

  if (solidObjects.length === 0) {
    return {
      fitsBed: true,
      allOnBed: true,
      totalVolumeCm3: 0,
      estimatedGrams: 0,
      estimatedMinutes: 0,
      boundingSize: { x: 0, y: 0, z: 0 },
      issues: [],
    };
  }

  let globalMinX = Infinity;
  let globalMinY = Infinity;
  let globalMinZ = Infinity;
  let globalMaxX = -Infinity;
  let globalMaxY = -Infinity;
  let globalMaxZ = -Infinity;

  let totalVolumeMm3 = 0;
  let totalSurfaceMm2 = 0;
  let fitsBed = true;
  let allOnBed = true;

  const halfBedX = printer.bedX / 2;
  const halfBedY = printer.bedY / 2;
  const eps = 0.15;

  for (const obj of solidObjects) {
    const m = metricsMap[obj.id];
    if (!m) continue;

    totalVolumeMm3 += Math.max(0, m.volumeMm3);
    totalSurfaceMm2 += Math.max(0, m.surfaceAreaMm2);

    globalMinX = Math.min(globalMinX, m.min.x);
    globalMinY = Math.min(globalMinY, m.min.y);
    globalMinZ = Math.min(globalMinZ, m.min.z);
    globalMaxX = Math.max(globalMaxX, m.max.x);
    globalMaxY = Math.max(globalMaxY, m.max.y);
    globalMaxZ = Math.max(globalMaxZ, m.max.z);

    // Check if part itself is wider/deeper/taller than bed
    const tooLargeForBed =
      m.size.x > printer.bedX + eps ||
      m.size.y > printer.bedY + eps ||
      m.size.z > printer.bedZ + eps;

    // Check if positioned outside bed boundaries
    const outOfBounds =
      m.min.x < -halfBedX - eps ||
      m.max.x > halfBedX + eps ||
      m.min.y < -halfBedY - eps ||
      m.max.y > halfBedY + eps ||
      m.max.z > printer.bedZ + eps;

    if (tooLargeForBed) {
      fitsBed = false;
      issues.push({
        id: `oversize-${obj.id}`,
        severity: 'error',
        title: `"${obj.name}" is larger than your ${printer.name} bed`,
        detail: `Part is ${m.size.x.toFixed(1)} × ${m.size.y.toFixed(1)} × ${m.size.z.toFixed(1)} mm (max ${printer.bedX} × ${printer.bedY} × ${printer.bedZ} mm). Use Split for Printer to print it in interlocking pieces.`,
        objectId: obj.id,
        fixAction: 'splitObject',
      });
    } else if (outOfBounds) {
      fitsBed = false;
      issues.push({
        id: `oob-${obj.id}`,
        severity: 'warning',
        title: `"${obj.name}" sticks past the print bed edge`,
        detail: `Move it back onto the ${printer.bedX} × ${printer.bedY} mm plate so it prints cleanly.`,
        objectId: obj.id,
        fixAction: 'centerOnBed',
      });
    }

    // Check bed contact
    if (m.min.z > 0.25) {
      allOnBed = false;
      issues.push({
        id: `float-${obj.id}`,
        severity: 'warning',
        title: `"${obj.name}" is floating ${m.min.z.toFixed(1)} mm above the bed`,
        detail: 'Parts floating in mid-air need heavy supports. Drop it onto the bed unless it rests on another part.',
        objectId: obj.id,
        fixAction: 'dropToBed',
      });
    } else if (m.min.z < -0.25) {
      allOnBed = false;
      issues.push({
        id: `sink-${obj.id}`,
        severity: 'warning',
        title: `"${obj.name}" sits ${Math.abs(m.min.z).toFixed(1)} mm below the bed`,
        detail: 'Anything below Z = 0 gets cut off by your slicer.',
        objectId: obj.id,
        fixAction: 'dropToBed',
      });
    }

    // Thin part check (< 1.1mm in any axis)
    const minDim = Math.min(m.size.x, m.size.y, m.size.z);
    if (minDim > 0 && minDim < 1.1) {
      issues.push({
        id: `thin-${obj.id}`,
        severity: 'warning',
        title: `"${obj.name}" is very thin (${minDim.toFixed(1)} mm)`,
        detail: 'For a 0.4 mm nozzle, keep walls at least 1.6–2.4 mm thick for durable prints.',
        objectId: obj.id,
      });
    }

    // Steep overhang / support check (>50° downward face above bed)
    if ((m.overhangAreaPct ?? 0) >= 4.0) {
      issues.push({
        id: `overhang-${obj.id}`,
        severity: (m.overhangAreaPct ?? 0) >= 14 ? 'warning' : 'info',
        title: `"${obj.name}" has overhangs (~${Math.round(m.overhangAreaPct ?? 0)}%)`,
        detail:
          'Turn on Overhangs in the top bar to see orange areas. Rotate flat or enable Tree Supports in Bambu Studio.',
        objectId: obj.id,
      });
    }
  }

  // Unapplied holes reminder
  const activeHoles = objects.filter((o) => o.visible && o.isHole);
  if (activeHoles.length > 0) {
    issues.push({
      id: 'pending-holes',
      severity: 'info',
      title: `${activeHoles.length} Hole cutter${activeHoles.length > 1 ? 's' : ''} active`,
      detail: 'Holes automatically carve out solids when you click Join / Apply Holes or when you export.',
    });
  }

  // Estimate effective plastic volume (shells + infill) vs solid volume
  // Strength presets calibrated for modern Bambu A1 Mini 0.4mm nozzle, PLA (~1.24 g/cm³)
  const preset =
    strengthMode === 'fast'
      ? { shellMm: 0.9, infill: 0.12, flowCm3PerMin: 0.46, layerPenalty: 0.85 }
      : strengthMode === 'durable'
        ? { shellMm: 1.8, infill: 0.28, flowCm3PerMin: 0.34, layerPenalty: 1.18 }
        : { shellMm: 1.25, infill: 0.18, flowCm3PerMin: 0.40, layerPenalty: 1.0 };

  const totalVolumeCm3 = totalVolumeMm3 / 1000;
  // Shell plastic volume capped at total volume
  const shellVolMm3 = Math.min(totalVolumeMm3, totalSurfaceMm2 * preset.shellMm);
  const interiorVolMm3 = Math.max(0, totalVolumeMm3 - shellVolMm3);
  const plasticVolCm3 = (shellVolMm3 + interiorVolMm3 * preset.infill) / 1000;

  const estimatedGrams = plasticVolCm3 * 1.24;
  // Add modest base heating/calibration time (6 min) + print extrusion time + height travel time
  const maxHeightMm = Number.isFinite(globalMaxZ) ? Math.max(0, globalMaxZ - Math.max(0, globalMinZ)) : 0;
  const estimatedMinutes =
    plasticVolCm3 > 0.01
      ? Math.max(8, Math.round(6 + (plasticVolCm3 / preset.flowCm3PerMin) * preset.layerPenalty + maxHeightMm * 0.14))
      : 0;

  if (estimatedMinutes > 360) {
    issues.push({
      id: 'long-print',
      severity: 'info',
      title: `Long print (~${(estimatedMinutes / 60).toFixed(1)} hrs)`,
      detail: 'Try switching Strength Mode to Fast Draft, or use the Hollow tool to save filament and print time.',
    });
  }

  return {
    fitsBed,
    allOnBed,
    totalVolumeCm3,
    estimatedGrams,
    estimatedMinutes,
    boundingSize: Number.isFinite(globalMinX)
      ? {
          x: Math.max(0, globalMaxX - globalMinX),
          y: Math.max(0, globalMaxY - globalMinY),
          z: Math.max(0, globalMaxZ - globalMinZ),
        }
      : { x: 0, y: 0, z: 0 },
    issues,
  };
}
