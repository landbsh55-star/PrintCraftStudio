import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  AlertTriangle,
  Box,
  Compass,
  Eye,
  Grid3X3,
  Maximize2,
  Move,
  RotateCw,
  Scaling,
  Slice,
} from 'lucide-react';
import { useStudioStore, type TransformMode } from '../store/useStudioStore';
import {
  buildLocalManifold,
  buildOverhangOverlayGeometry,
  manifoldToThreeGeometry,
} from '../engine/manifoldEngine';
import type { PrinterPreset, SceneObject } from '../types/scene';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

interface CachedVisual {
  sig: string;
  overhangSig: string;
  group: THREE.Group;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
  overhangMesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  edgeGeometry: THREE.EdgesGeometry;
  overhangGeometry: THREE.BufferGeometry;
}

function geometrySignature(obj: SceneObject): string {
  if (obj.kind === 'customMesh') {
    const md = obj.params.meshData;
    const vLen = md?.vertProperties.length ?? 0;
    const tLen = md?.triVerts.length ?? 0;
    const sample = md ? `${md.vertProperties[0] ?? 0}_${md.vertProperties[vLen - 1] ?? 0}` : '0';
    return `custom:${obj.id}:${vLen}:${tLen}:${sample}`;
  }
  return `${obj.kind}:${JSON.stringify(obj.params)}`;
}

function makeFrontLabelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.font = 'bold 26px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('▲  FRONT  ▲', 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildPrintBedGroup(printer: PrinterPreset): THREE.Group {
  const group = new THREE.Group();
  const { bedX, bedY, bedZ } = printer;

  // Solid matte build plate slightly below Z=0 to avoid z-fighting with flat bottoms
  const plateGeo = new THREE.BoxGeometry(bedX, bedY, 2.5);
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.82,
    metalness: 0.15,
  });
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.position.set(0, 0, -1.32);
  plateMesh.receiveShadow = true;
  group.add(plateMesh);

  // Subtle metallic rim around plate
  const borderGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(bedX + 0.4, bedY + 0.4, 2.5));
  const borderMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 });
  const border = new THREE.LineSegments(borderGeo, borderMat);
  border.position.set(0, 0, -1.32);
  group.add(border);

  // Crisp 10mm minor grid & 50mm major grid on Z = -0.02
  const minorPts: number[] = [];
  const majorPts: number[] = [];
  const hx = bedX / 2;
  const hy = bedY / 2;
  const zGrid = -0.02;

  for (let x = -Math.floor(hx / 10) * 10; x <= hx; x += 10) {
    const arr = x % 50 === 0 ? majorPts : minorPts;
    arr.push(x, -hy, zGrid, x, hy, zGrid);
  }
  for (let y = -Math.floor(hy / 10) * 10; y <= hy; y += 10) {
    const arr = y % 50 === 0 ? majorPts : minorPts;
    arr.push(-hx, y, zGrid, hx, y, zGrid);
  }

  const minorGeo = new THREE.BufferGeometry();
  minorGeo.setAttribute('position', new THREE.Float32BufferAttribute(minorPts, 3));
  group.add(
    new THREE.LineSegments(
      minorGeo,
      new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.48 })
    )
  );

  const majorGeo = new THREE.BufferGeometry();
  majorGeo.setAttribute('position', new THREE.Float32BufferAttribute(majorPts, 3));
  group.add(
    new THREE.LineSegments(
      majorGeo,
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
    )
  );

  // Origin X (red) and Y (green) guide lines on bed
  const axisXGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-hx, 0, 0.02),
    new THREE.Vector3(hx, 0, 0.02),
  ]);
  group.add(
    new THREE.Line(
      axisXGeo,
      new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.4 })
    )
  );
  const axisYGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, -hy, 0.02),
    new THREE.Vector3(0, hy, 0.02),
  ]);
  group.add(
    new THREE.Line(
      axisYGeo,
      new THREE.LineBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.4 })
    )
  );

  // Build volume wireframe cage (shows max print height!)
  const volGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(bedX, bedY, bedZ));
  const volMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.16 });
  const volLines = new THREE.LineSegments(volGeo, volMat);
  volLines.position.set(0, 0, bedZ / 2);
  group.add(volLines);

  // FRONT indicator plate on -Y side
  const labelTex = makeFrontLabelTexture();
  const labelGeo = new THREE.PlaneGeometry(42, 10.5);
  const labelMat = new THREE.MeshBasicMaterial({
    map: labelTex,
    transparent: true,
    depthWrite: false,
  });
  const labelMesh = new THREE.Mesh(labelGeo, labelMat);
  labelMesh.position.set(0, -hy - 8, 0.05);
  group.add(labelMesh);

  return group;
}

export const Viewport3D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const transformRef = useRef<TransformControls | null>(null);
  const bedGroupRef = useRef<THREE.Group | null>(null);
  const objectsRootRef = useRef<THREE.Group | null>(null);
  const splitPlaneRef = useRef<THREE.Group | null>(null);
  const cacheRef = useRef<Map<string, CachedVisual>>(new Map());
  const isGizmoDraggingRef = useRef(false);
  const [dragHud, setDragHud] = useState<string | null>(null);

  const engineReady = useStudioStore((s) => s.engineReady);
  const objects = useStudioStore((s) => s.objects);
  const selectedIds = useStudioStore((s) => s.selectedIds);
  const metricsMap = useStudioStore((s) => s.metricsMap);
  const transformMode = useStudioStore((s) => s.transformMode);
  const snapMm = useStudioStore((s) => s.snapMm);
  const xrayMode = useStudioStore((s) => s.xrayMode);
  const overhangMode = useStudioStore((s) => s.overhangMode);
  const sectionCut = useStudioStore((s) => s.sectionCut);
  const splitPreview = useStudioStore((s) => s.splitPreview);
  const printerId = useStudioStore((s) => s.printerId);
  const customBed = useStudioStore((s) => s.customBed);
  const cameraRequest = useStudioStore((s) => s.cameraRequest);

  const setTransformMode = useStudioStore((s) => s.setTransformMode);
  const setSnapMm = useStudioStore((s) => s.setSnapMm);
  const toggleXrayMode = useStudioStore((s) => s.toggleXrayMode);
  const toggleOverhangMode = useStudioStore((s) => s.toggleOverhangMode);
  const setSectionCut = useStudioStore((s) => s.setSectionCut);
  const requestCamera = useStudioStore((s) => s.requestCamera);
  const activePrinter = useStudioStore((s) => s.getActivePrinter)();
  const clipPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(0, 0, -1), 25));

  // 1. Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.5,
      4000
    );
    camera.up.set(0, 0, 1);
    camera.position.set(175, -185, 145);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Balanced studio lighting
    const hemi = new THREE.HemisphereLight(0xe2f2ff, 0x1e293b, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(180, -140, 260);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -220;
    keyLight.shadow.camera.right = 220;
    keyLight.shadow.camera.top = 220;
    keyLight.shadow.camera.bottom = -220;
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 800;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    fillLight.position.set(-180, 160, 120);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.35);
    rimLight.position.set(0, 220, 80);
    scene.add(rimLight);

    const objectsRoot = new THREE.Group();
    scene.add(objectsRoot);
    objectsRootRef.current = objectsRoot;

    // OrbitControls
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.08;
    orbit.target.set(0, 0, 20);
    orbit.maxDistance = 1400;
    orbit.minDistance = 18;
    orbit.update();
    orbitRef.current = orbit;

    // TransformControls (Three.js r169+ uses getHelper())
    const tc = new TransformControls(camera, renderer.domElement);
    tc.setSpace('world');
    tc.setSize(0.78);
    scene.add(tc.getHelper());
    transformRef.current = tc;

    const updateDragHud = () => {
      const attached = tc.object;
      if (!isGizmoDraggingRef.current || !attached) return;
      const mode = useStudioStore.getState().transformMode;
      if (mode === 'translate') {
        setDragHud(
          `Move: X ${attached.position.x.toFixed(1)}  •  Y ${attached.position.y.toFixed(1)}  •  Z ${attached.position.z.toFixed(1)} mm`
        );
      } else if (mode === 'rotate') {
        setDragHud(
          `Rotate: X ${THREE.MathUtils.radToDeg(attached.rotation.x).toFixed(0)}°  •  Y ${THREE.MathUtils.radToDeg(attached.rotation.y).toFixed(0)}°  •  Z ${THREE.MathUtils.radToDeg(attached.rotation.z).toFixed(0)}°`
        );
      } else {
        setDragHud(
          `Scale: ${Math.max(0.05, attached.scale.x).toFixed(2)}×  •  ${Math.max(0.05, attached.scale.y).toFixed(2)}×  •  ${Math.max(0.05, attached.scale.z).toFixed(2)}×`
        );
      }
    };

    tc.addEventListener('objectChange', updateDragHud);

    tc.addEventListener('dragging-changed', (event: any) => {
      const dragging = Boolean(event.value);
      orbit.enabled = !dragging;
      isGizmoDraggingRef.current = dragging;
      const store = useStudioStore.getState();
      if (dragging) {
        store.pushUndoSnapshot();
        updateDragHud();
      } else {
        setDragHud(null);
        // Commit final transform to store
        const attached = tc.object;
        if (attached && attached.userData?.objectId) {
          const id = attached.userData.objectId as string;
          store.updateObject(
            id,
            {
              position: {
                x: Number(attached.position.x.toFixed(2)),
                y: Number(attached.position.y.toFixed(2)),
                z: Number(attached.position.z.toFixed(2)),
              },
              rotation: {
                x: Number(THREE.MathUtils.radToDeg(attached.rotation.x).toFixed(1)),
                y: Number(THREE.MathUtils.radToDeg(attached.rotation.y).toFixed(1)),
                z: Number(THREE.MathUtils.radToDeg(attached.rotation.z).toFixed(1)),
              },
              scale: {
                x: Number(Math.max(0.05, attached.scale.x).toFixed(3)),
                y: Number(Math.max(0.05, attached.scale.y).toFixed(3)),
                z: Number(Math.max(0.05, attached.scale.z).toFixed(3)),
              },
            },
            false
          );
        }
      }
    });

    // Pointer click raycasting for selection
    const raycaster = new THREE.Raycaster();
    const pointerDownPos = new THREE.Vector2();

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.set(e.clientX, e.clientY);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || isGizmoDraggingRef.current) return;
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 5) return; // was an orbit drag

      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const meshes: THREE.Mesh[] = [];
      cacheRef.current.forEach((v) => {
        if (v.group.visible) meshes.push(v.mesh);
      });
      const hits = raycaster.intersectObjects(meshes, false);
      const store = useStudioStore.getState();
      if (hits.length > 0) {
        const hitId = hits[0].object.userData?.objectId as string | undefined;
        if (hitId) {
          if (e.shiftKey) store.toggleSelect(hitId);
          else store.selectOnly(hitId);
        }
      } else if (!e.shiftKey) {
        store.selectOnly(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver for crisp layout resizing
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      orbit.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      tc.dispose();
      orbit.dispose();
      cacheRef.current.forEach((v) => {
        v.geometry.dispose();
        v.edgeGeometry.dispose();
        v.overhangGeometry.dispose();
      });
      cacheRef.current.clear();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // 2. Rebuild print bed when printer size changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (bedGroupRef.current) {
      scene.remove(bedGroupRef.current);
      bedGroupRef.current.traverse((child: any) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (child.material.map) child.material.map.dispose();
          child.material.dispose();
        }
      });
    }
    const printer = useStudioStore.getState().getActivePrinter();
    const bed = buildPrintBedGroup(printer);
    scene.add(bed);
    bedGroupRef.current = bed;
  }, [printerId, customBed]);

  // 3. Sync scene objects with Manifold-3D -> Three.js geometry cache
  useEffect(() => {
    const root = objectsRootRef.current;
    const tc = transformRef.current;
    if (!root || !engineReady) return;

    const liveIds = new Set(objects.map((o) => o.id));
    const selSet = new Set(selectedIds);

    // Remove deleted objects from scene & dispose GPU buffers
    for (const [id, cached] of cacheRef.current.entries()) {
      if (!liveIds.has(id)) {
        if (tc && tc.object === cached.group) tc.detach();
        root.remove(cached.group);
        cached.geometry.dispose();
        cached.edgeGeometry.dispose();
        cached.overhangGeometry.dispose();
        (cached.mesh.material as THREE.Material).dispose();
        (cached.edges.material as THREE.Material).dispose();
        (cached.overhangMesh.material as THREE.Material).dispose();
        cacheRef.current.delete(id);
      }
    }

    // Create or update each object
    for (const obj of objects) {
      const sig = geometrySignature(obj);
      let cached = cacheRef.current.get(obj.id);

      if (!cached || cached.sig !== sig) {
        // Build new Manifold geometry
        try {
          const m = buildLocalManifold(obj);
          const geo = manifoldToThreeGeometry(m);
          m.delete();
          const edgeGeo = new THREE.EdgesGeometry(geo, 28);

          if (cached) {
            cached.geometry.dispose();
            cached.edgeGeometry.dispose();
            cached.mesh.geometry = geo;
            cached.edges.geometry = edgeGeo;
            cached.geometry = geo;
            cached.edgeGeometry = edgeGeo;
            cached.sig = sig;
            cached.overhangSig = '';
          } else {
            const mat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(obj.color),
              roughness: 0.42,
              metalness: 0.08,
              side: THREE.DoubleSide,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.userData.objectId = obj.id;

            const edgeMat = new THREE.LineBasicMaterial({
              color: 0x0f172a,
              transparent: true,
              opacity: 0.45,
            });
            const edges = new THREE.LineSegments(edgeGeo, edgeMat);

            const overhangGeo = new THREE.BufferGeometry();
            const overhangMat = new THREE.MeshBasicMaterial({
              color: 0xf97316,
              transparent: true,
              opacity: 0.82,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -1,
            });
            const overhangMesh = new THREE.Mesh(overhangGeo, overhangMat);
            overhangMesh.visible = false;
            overhangMesh.renderOrder = 2;

            const group = new THREE.Group();
            group.userData.objectId = obj.id;
            group.add(mesh);
            group.add(edges);
            group.add(overhangMesh);
            root.add(group);

            cached = {
              sig,
              overhangSig: '',
              group,
              mesh,
              edges,
              overhangMesh,
              geometry: geo,
              edgeGeometry: edgeGeo,
              overhangGeometry: overhangGeo,
            };
            cacheRef.current.set(obj.id, cached);
          }
        } catch (err) {
          console.error('Geometry build error for', obj.name, err);
          continue;
        }
      }

      // Sync transform (skip if user is actively dragging this exact object's gizmo)
      if (!isGizmoDraggingRef.current || tc?.object !== cached.group) {
        cached.group.position.set(obj.position.x, obj.position.y, obj.position.z);
        cached.group.rotation.set(
          THREE.MathUtils.degToRad(obj.rotation.x),
          THREE.MathUtils.degToRad(obj.rotation.y),
          THREE.MathUtils.degToRad(obj.rotation.z),
          'XYZ'
        );
        cached.group.scale.set(obj.scale.x, obj.scale.y, obj.scale.z);
      }

      cached.group.visible = obj.visible;

      // Sync material appearance (Solid vs Hole vs X-Ray vs Selected)
      const isSelected = selSet.has(obj.id);
      const mat = cached.mesh.material as THREE.MeshStandardMaterial;
      const edgeMat = cached.edges.material as THREE.LineBasicMaterial;

      if (obj.isHole) {
        mat.color.set('#f43f5e');
        mat.transparent = true;
        mat.opacity = isSelected ? 0.56 : 0.36;
        mat.depthWrite = false;
        mat.emissive.set(isSelected ? '#9f1239' : '#4c0519');
        mat.emissiveIntensity = 0.4;
        cached.mesh.castShadow = false;
        edgeMat.color.set(isSelected ? '#fda4af' : '#fb7185');
        edgeMat.opacity = 0.9;
      } else {
        mat.color.set(obj.color);
        mat.transparent = xrayMode;
        mat.opacity = xrayMode ? 0.48 : 1.0;
        mat.depthWrite = !xrayMode;
        mat.emissive.set(isSelected ? '#0284c7' : '#000000');
        mat.emissiveIntensity = isSelected ? 0.28 : 0;
        cached.mesh.castShadow = !xrayMode;
        edgeMat.color.set(isSelected ? '#7dd3fc' : '#0f172a');
        edgeMat.opacity = isSelected ? 0.95 : 0.38;
      }
      // Apply live cross-section clipping plane when Cutaway View is enabled
      const activePlanes = sectionCut.enabled ? [clipPlaneRef.current] : [];
      mat.clippingPlanes = activePlanes;
      edgeMat.clippingPlanes = activePlanes;
      mat.needsUpdate = true;

      // Sync Overhang Risk overlay mesh when Overhangs mode is ON
      const ohMat = cached.overhangMesh.material as THREE.MeshBasicMaterial;
      ohMat.clippingPlanes = activePlanes;
      if (overhangMode && obj.visible && !obj.isHole) {
        const ohSig = `${sig}:${obj.rotation.x.toFixed(1)}:${obj.rotation.y.toFixed(1)}:${obj.rotation.z.toFixed(1)}:${obj.scale.x.toFixed(3)}:${obj.scale.y.toFixed(3)}:${obj.scale.z.toFixed(3)}`;
        if (cached.overhangSig !== ohSig) {
          try {
            const nextOhGeo = buildOverhangOverlayGeometry(obj);
            cached.overhangGeometry.dispose();
            cached.overhangGeometry = nextOhGeo;
            cached.overhangMesh.geometry = nextOhGeo;
            cached.overhangSig = ohSig;
          } catch {
            // ignore transient build error
          }
        }
        const posAttr = cached.overhangGeometry.getAttribute('position');
        cached.overhangMesh.visible = Boolean(posAttr && posAttr.count > 0);
      } else {
        cached.overhangMesh.visible = false;
      }
    }

    // Attach TransformControls to single unlocked selected object
    if (tc) {
      if (selectedIds.length === 1) {
        const selObj = objects.find((o) => o.id === selectedIds[0]);
        const cached = selObj ? cacheRef.current.get(selObj.id) : undefined;
        if (selObj && selObj.visible && !selObj.locked && cached) {
          if (tc.object !== cached.group) tc.attach(cached.group);
        } else {
          tc.detach();
        }
      } else {
        tc.detach();
      }
    }
  }, [engineReady, objects, selectedIds, xrayMode, overhangMode, sectionCut]);

  // 3c. Live 3D Split Plane Preview when SplitModal is open
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (splitPlaneRef.current) {
      scene.remove(splitPlaneRef.current);
      splitPlaneRef.current.traverse((child: any) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      });
      splitPlaneRef.current = null;
    }
    if (!splitPreview) return;
    const m = metricsMap[splitPreview.objectId];
    if (!m) return;

    const cx = (m.min.x + m.max.x) / 2;
    const cy = (m.min.y + m.max.y) / 2;
    const cz = (m.min.z + m.max.z) / 2;
    const pad = 20;

    let pw = m.size.y + pad;
    let ph = m.size.z + pad;
    let px = cx;
    let py = cy;
    let pz = cz;
    const rot = new THREE.Euler(0, 0, 0);

    if (splitPreview.axis === 'x') {
      pw = m.size.y + pad;
      ph = m.size.z + pad;
      px = cx + splitPreview.offsetMm;
      rot.set(Math.PI / 2, Math.PI / 2, 0);
    } else if (splitPreview.axis === 'y') {
      pw = m.size.x + pad;
      ph = m.size.z + pad;
      py = cy + splitPreview.offsetMm;
      rot.set(Math.PI / 2, 0, 0);
    } else {
      pw = m.size.x + pad;
      ph = m.size.y + pad;
      pz = cz + splitPreview.offsetMm;
      rot.set(0, 0, 0);
    }

    const group = new THREE.Group();
    const planeGeo = new THREE.PlaneGeometry(Math.max(20, pw), Math.max(20, ph));
    const planeMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    const borderGeo = new THREE.EdgesGeometry(planeGeo);
    const borderMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
    const border = new THREE.LineSegments(borderGeo, borderMat);

    group.add(planeMesh);
    group.add(border);
    group.position.set(px, py, pz);
    group.rotation.copy(rot);
    group.renderOrder = 3;
    scene.add(group);
    splitPlaneRef.current = group;

    return () => {
      if (splitPlaneRef.current) {
        scene.remove(splitPlaneRef.current);
        splitPlaneRef.current.traverse((child: any) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) child.material.dispose();
        });
        splitPlaneRef.current = null;
      }
    };
  }, [splitPreview, metricsMap]);

  // 3b. Update cross-section clipping plane normal/offset smoothly
  useEffect(() => {
    const plane = clipPlaneRef.current;
    if (sectionCut.axis === 'x') plane.set(new THREE.Vector3(-1, 0, 0), sectionCut.positionMm);
    else if (sectionCut.axis === 'y') plane.set(new THREE.Vector3(0, -1, 0), sectionCut.positionMm);
    else plane.set(new THREE.Vector3(0, 0, -1), sectionCut.positionMm);
  }, [sectionCut]);

  // 4. Sync TransformControls mode & snap grid
  useEffect(() => {
    const tc = transformRef.current;
    if (!tc) return;
    tc.setMode(transformMode);
    tc.setTranslationSnap(snapMm > 0 ? snapMm : null);
    tc.setRotationSnap(snapMm > 0 ? THREE.MathUtils.degToRad(5) : null);
    tc.setScaleSnap(snapMm > 0 ? 0.05 : null);
  }, [transformMode, snapMm]);

  // 5. Handle camera preset requests
  useEffect(() => {
    if (!cameraRequest) return;
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    if (!cam || !orbit) return;

    const printer = useStudioStore.getState().getActivePrinter();
    const dist = Math.max(printer.bedX, printer.bedY) * 1.25;

    if (cameraRequest.type === 'iso') {
      orbit.target.set(0, 0, 20);
      cam.position.set(dist * 0.78, -dist * 0.85, dist * 0.65);
    } else if (cameraRequest.type === 'top') {
      orbit.target.set(0, 0, 0);
      cam.position.set(0, -0.01, dist * 1.3);
    } else if (cameraRequest.type === 'front') {
      orbit.target.set(0, 0, 25);
      cam.position.set(0, -dist * 1.25, 25);
    } else if (cameraRequest.type === 'right') {
      orbit.target.set(0, 0, 25);
      cam.position.set(dist * 1.25, 0, 25);
    } else if (cameraRequest.type === 'fit') {
      const box = new THREE.Box3();
      let hasAny = false;
      cacheRef.current.forEach((v) => {
        if (v.group.visible) {
          box.expandByObject(v.group);
          hasAny = true;
        }
      });
      if (hasAny) {
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        const radius = Math.max(35, size.length() * 0.85);
        orbit.target.copy(center);
        cam.position.set(center.x + radius * 1.1, center.y - radius * 1.2, center.z + radius * 0.9);
      } else {
        orbit.target.set(0, 0, 20);
        cam.position.set(dist * 0.78, -dist * 0.85, dist * 0.65);
      }
    }
    orbit.update();
  }, [cameraRequest]);

  const modeBtn = (mode: TransformMode, label: string, keyHint: string, Icon: React.FC<any>) => (
    <button
      onClick={() => setTransformMode(mode)}
      title={`${label} (${keyHint})`}
      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
        transformMode === mode
          ? 'bg-sky-500 text-slate-950 shadow-sm shadow-sky-500/30'
          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950 select-none">
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-Left Floating Transform & Grid Snap Bar */}
      <div className="pointer-events-auto absolute left-3 top-3 flex items-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/90 p-1.5 shadow-xl backdrop-blur">
        <div className="flex items-center gap-1">
          {modeBtn('translate', 'Move', 'W', Move)}
          {modeBtn('rotate', 'Rotate', 'E', RotateCw)}
          {modeBtn('scale', 'Scale', 'R', Scaling)}
        </div>
        <div className="h-5 w-px bg-slate-700" />
        <div className="flex items-center gap-1.5 px-1.5 text-xs text-slate-300">
          <Grid3X3 className="h-3.5 w-3.5 text-sky-400" />
          <span className="text-slate-400">Snap:</span>
          <select
            value={snapMm}
            onChange={(e) => setSnapMm(Number(e.target.value))}
            className="rounded-md border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-xs text-slate-100 outline-none focus:border-sky-400"
          >
            <option value={0}>Free</option>
            <option value={0.5}>0.5 mm</option>
            <option value={1}>1 mm</option>
            <option value={2}>2 mm</option>
            <option value={5}>5 mm</option>
            <option value={10}>10 mm</option>
          </select>
        </div>
        <div className="h-5 w-px bg-slate-700" />
        <button
          onClick={toggleXrayMode}
          title="See inside solids (X-Ray view)"
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            xrayMode
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Eye className="h-3.5 w-3.5" />
          <span>X-Ray</span>
        </button>
        <button
          onClick={() => setSectionCut({ enabled: !sectionCut.enabled })}
          title="Slice open parts visually to inspect wall thickness & inside fit"
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            sectionCut.enabled
              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Slice className="h-3.5 w-3.5" />
          <span>Cutaway</span>
        </button>
        <button
          onClick={toggleOverhangMode}
          title="Highlight steep downward overhangs (>50°) that may need print supports"
          className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            overhangMode
              ? 'bg-orange-500/25 text-orange-300 ring-1 ring-orange-400/60'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>Overhangs</span>
        </button>
      </div>

      {/* Live Drag Readout HUD (Move / Rotate / Scale) */}
      {dragHud && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center">
          <div className="rounded-xl border border-sky-500/50 bg-slate-900/95 px-3.5 py-1.5 font-mono text-xs font-semibold text-sky-200 shadow-2xl backdrop-blur">
            {dragHud}
          </div>
        </div>
      )}

      {/* Overhangs Helper Pill */}
      {overhangMode && (
        <div
          className={`pointer-events-none absolute left-3 z-10 flex items-center gap-2 rounded-xl border border-orange-500/40 bg-slate-900/90 px-3 py-1.5 text-[11px] text-orange-200 shadow-lg backdrop-blur ${
            sectionCut.enabled ? 'top-28' : 'top-16'
          }`}
        >
          <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
          <span>
            <strong>Orange</strong> = steep overhang (&gt;50°). Rotate flat or enable Tree Supports in Bambu Studio.
          </span>
        </div>
      )}

      {/* Live Cross-Section Slider Pill (when Cutaway is active) */}
      {sectionCut.enabled && (
        <div className="pointer-events-auto absolute left-3 top-16 flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-slate-900/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
          <span className="font-semibold text-amber-300">Slice View:</span>
          <div className="flex gap-1">
            {(['z', 'x', 'y'] as const).map((ax) => (
              <button
                key={ax}
                onClick={() => setSectionCut({ axis: ax, positionMm: ax === 'z' ? 20 : 0 })}
                className={`rounded px-2 py-0.5 text-[11px] font-bold uppercase ${
                  sectionCut.axis === ax ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {ax}
              </button>
            ))}
          </div>
          <input
            type="range"
            min={
              sectionCut.axis === 'z'
                ? 1
                : -Math.round((sectionCut.axis === 'x' ? activePrinter.bedX : activePrinter.bedY) / 2)
            }
            max={
              sectionCut.axis === 'z'
                ? Math.max(160, activePrinter.bedZ)
                : Math.round((sectionCut.axis === 'x' ? activePrinter.bedX : activePrinter.bedY) / 2)
            }
            step={1}
            value={sectionCut.positionMm}
            onChange={(e) => setSectionCut({ positionMm: Number(e.target.value) })}
            className="w-36"
          />
          <span className="w-14 text-right font-mono text-amber-200">{sectionCut.positionMm} mm</span>
        </div>
      )}

      {/* Top-Right Camera Preset Buttons */}
      <div className="pointer-events-auto absolute right-3 top-3 flex items-center gap-1 rounded-xl border border-slate-700/70 bg-slate-900/90 p-1.5 shadow-xl backdrop-blur">
        <Compass className="mx-1 h-3.5 w-3.5 text-sky-400" />
        {(
          [
            ['iso', '3D'],
            ['top', 'Top'],
            ['front', 'Front'],
            ['right', 'Side'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => requestCamera(id)}
            className="rounded-lg px-2 py-1 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            {label}
          </button>
        ))}
        <button
          onClick={() => requestCamera('fit')}
          title="Zoom to fit your design"
          className="flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-xs font-medium text-sky-300 transition hover:bg-slate-700"
        >
          <Maximize2 className="h-3 w-3" />
          <span>Fit</span>
        </button>
      </div>

      {/* Empty Build Plate Welcome Overlay */}
      {engineReady && objects.length === 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-12 flex justify-center">
          <div className="flex items-center gap-3 rounded-2xl border border-sky-500/30 bg-slate-900/90 px-5 py-3 text-sm text-slate-200 shadow-2xl backdrop-blur">
            <Box className="h-5 w-5 text-sky-400" />
            <span>
              Pick a <strong className="text-white">Shape</strong>, open a{' '}
              <strong className="text-sky-300">Quick Builder</strong>, or draw a{' '}
              <strong className="text-emerald-300">2D Sketch</strong> on the left to start designing!
            </span>
          </div>
        </div>
      )}

      {/* Bottom Controls Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-slate-800/80 bg-slate-900/75 px-3 py-1 text-[11px] text-slate-400 backdrop-blur">
        Left-click: Select (Shift+Click: Multi) &nbsp;•&nbsp; Left-drag: Orbit &nbsp;•&nbsp; Right-drag: Pan &nbsp;•&nbsp; Scroll: Zoom
      </div>
    </div>
  );
};
