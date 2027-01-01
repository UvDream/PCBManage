<template>
  <div class="viewer-wrapper" ref="containerRef">
    <div class="viewer-toolbar">
      <div class="toolbar-group">
        <span class="toolbar-label">板材阻焊</span>
        <button
          v-for="c in boardColors"
          :key="c.hex"
          class="color-dot"
          :aria-label="c.name"
          :aria-pressed="boardColor === c.hex"
          :class="{ active: boardColor === c.hex }"
          :style="{ background: c.hex }"
          :title="c.name"
          @click="setBoardColor(c.hex)"
        />
      </div>
      <div class="toolbar-divider" />
      <button class="tool-btn" @click="resetCamera" title="复位 3D 视角">
        复位视角
      </button>
      <button
        class="tool-btn"
        :aria-pressed="autoFocus"
        :class="{ active: autoFocus }"
        @click="autoFocus = !autoFocus"
        title="点击元器件时自动拉近视角"
      >
        自动聚焦: {{ autoFocus ? '开' : '关' }}
      </button>
    </div>

    <!-- Hover tooltip -->
    <div
      v-if="hoveredComp"
      class="hover-tooltip"
      :style="{ left: tooltipPos.x + 'px', top: tooltipPos.y + 'px' }"
    >
      <div class="tt-title">
        <span class="tt-des">{{ hoveredComp.designator || hoveredComp.name }}</span>
        <span v-if="hoveredComp.resolvedLcscCode" class="tt-lcsc">{{ hoveredComp.resolvedLcscCode }}</span>
      </div>
      <div class="tt-sub">{{ hoveredComp.name }} · {{ hoveredComp.footprint }}</div>
    </div>

    <div class="viewer-hint">
      左键旋转 · 右键平移 · 滚轮缩放
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { computeBoardBounds, buildBoardGroup, buildComponentMesh } from '../three/pcbBuilder.js';
import { getComponentPolarityInfo } from '../utils/polarityHelper.js';

const props = defineProps({
  pcbData: { type: Object, required: true },
  modelUrl: { type: String, default: '' },
  // 已应用替换记录的元器件列表（用于悬停提示 / 极性标记显示最新编号）
  components: { type: Array, default: null },
  selectedId: { type: String, default: null },
  highlightedIds: { type: Array, default: () => [] },
  verifying: Boolean,
  solderedIds: { type: Array, default: () => [] },
});

const emit = defineEmits(['select']);

const containerRef = ref(null);
const hoveredComp = ref(null);
const tooltipPos = ref({ x: 0, y: 0 });
const boardColor = ref('#0a4c8c');
const autoFocus = ref(true);

const boardColors = [
  { name: '深海蓝', hex: '#0a4c8c' },
  { name: '经典绿油', hex: '#0e5a31' },
  { name: '哑光黑', hex: '#181b20' },
  { name: '中国红', hex: '#7f1d1d' },
];

let scene, camera, renderer, controls, animFrameId;
let boardMatRef = null;
let traceMatRef = null;
let selectionRing = null;
let highlightRingsGroup = null;
let highlightRingGeo = null;
let highlightRingMat = null;
let pendingRingMat = null;
const pendingRings = new Map();
let pin1Marker = null;
let boardBounds = null;
const compGroups = new Map(); // id -> THREE.Group
const compMap = new Map(); // id -> comp data
const origMaterials = new Map(); // mesh.uuid -> { emissive, opacity, transparent }

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };
let targetLerp = null;

function setBoardColor(hex) {
  boardColor.value = hex;
  if (boardMatRef) {
    boardMatRef.color.set(hex);
  }
  if (traceMatRef) {
    traceMatRef.color.set(hex).lerp(new THREE.Color('#22c55e'), 0.25);
  }
}

let overview = true;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function overviewPosition() {
  const direction = new THREE.Vector3(0, 1, 0.64).normalize();
  const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // Fit the nearer board edge in perspective, leaving room for the toolbar.
  const halfDepth = boardBounds.heightMm / 2;
  const distance = halfDepth * direction.z + Math.max(
    boardBounds.widthMm / (2 * camera.aspect * 0.9),
    halfDepth * direction.y / 0.76
  ) / halfFov;
  controls.maxDistance = Math.max(180, distance * 1.6);
  return direction.multiplyScalar(distance);
}

function resetCamera() {
  if (!camera || !controls) return;
  overview = true;
  targetLerp = {
    camPos: overviewPosition(),
    target: new THREE.Vector3(0, 0, 0),
  };
}

function getGroupCenter(grp) {
  const box = new THREE.Box3().setFromObject(grp);
  if (!box.isEmpty()) {
    return box.getCenter(new THREE.Vector3());
  }
  return grp.position.clone();
}

function focusOnComponent(id) {
  const grp = compGroups.get(id);
  if (!grp || !autoFocus.value) return;
  overview = false;
  const pos = getGroupCenter(grp);
  const isBottom = pos.y < -0.5;
  const offset = new THREE.Vector3(0, isBottom ? -20 : 20, 18);
  targetLerp = {
    camPos: pos.clone().add(offset),
    target: pos,
  };
}

// Keep small SMD parts visible at board scale. Reuse rings across hover updates.
function updatePendingRing(id, grp, pending) {
  let ring = pendingRings.get(id);
  if (!ring && pending && highlightRingGeo) {
    const box = new THREE.Box3().setFromObject(grp);
    if (box.isEmpty()) return;
    const pos = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(1.65, Math.hypot(size.x, size.z) * 0.56);
    ring = new THREE.Mesh(highlightRingGeo, pendingRingMat);
    ring.position.set(pos.x, pos.y < -0.5 ? -1.74 : 0.14, pos.z);
    ring.scale.set(radius, 1, radius);
    pendingRings.set(id, ring);
    scene.add(ring);
  }
  if (ring) ring.visible = pending;
}

function updateVisualStates() {
  const solderedSet = new Set(props.solderedIds);
  const highlightSet = new Set(props.highlightedIds);

  for (const [id, grp] of compGroups.entries()) {
    const isSelected = id === props.selectedId;
    const isHighlighted = highlightSet.has(id);
    const isSoldered = solderedSet.has(id);
    const pending = props.verifying && !isSoldered;
    const isHovered = hoveredComp.value?.id === id;
    updatePendingRing(id, grp, pending && !isSelected);

    grp.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => {
        if (!origMaterials.has(m.uuid)) {
          origMaterials.set(m.uuid, {
            color: m.color?.clone(),
            emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
            emissiveIntensity: m.emissiveIntensity ?? 1,
            opacity: m.opacity ?? 1,
            transparent: m.transparent ?? false,
          });
        }
        const orig = origMaterials.get(m.uuid);
        if (orig.color) {
          if (pending) m.color.set('#e01934');
          else m.color.copy(orig.color);
        }
        if (m.emissive) {
          if (pending) {
            m.emissive.set('#ff1936');
            m.emissiveIntensity = isHovered ? 0.95 : 0.62;
          } else if (isSelected) {
            m.emissive.set('#0ea5e9');
            m.emissiveIntensity = 0.65;
          } else if (isHighlighted) {
            m.emissive.set('#f59e0b');
            m.emissiveIntensity = 0.55;
          } else if (isHovered) {
            m.emissive.set('#38bdf8');
            m.emissiveIntensity = 0.35;
          } else if (isSoldered) {
            m.emissive.set('#16a34a');
            m.emissiveIntensity = 0.25;
          } else {
            m.emissive.copy(orig.emissive);
            m.emissiveIntensity = orig.emissiveIntensity;
          }
        }
        if (isSoldered && !isSelected && !isHighlighted) {
          m.transparent = true;
          m.opacity = 0.45;
        } else {
          m.transparent = orig.transparent;
          m.opacity = orig.opacity;
        }
      });
    });
  }

  if (selectionRing) {
    const selGrp = props.selectedId ? compGroups.get(props.selectedId) : null;
    if (selGrp) {
      selectionRing.visible = true;
      const pos = getGroupCenter(selGrp);
      const isBottom = pos.y < -0.5;
      selectionRing.position.set(pos.x, isBottom ? -1.72 : 0.12, pos.z);
    } else {
      selectionRing.visible = false;
    }
  }

  if (highlightRingsGroup) {
    highlightRingsGroup.clear();
    if (highlightRingGeo && highlightRingMat) {
      for (const id of highlightSet) {
        if (id === props.selectedId) continue;
        const grp = compGroups.get(id);
        if (!grp) continue;
        const box = new THREE.Box3().setFromObject(grp);
        const pos = box.isEmpty() ? grp.position.clone() : box.getCenter(new THREE.Vector3());
        const size = box.isEmpty() ? new THREE.Vector3(2, 1, 2) : box.getSize(new THREE.Vector3());
        const radius = Math.max(1.25, Math.hypot(size.x, size.z) * 0.56);
        const isBottom = pos.y < -0.5;
        const ring = new THREE.Mesh(highlightRingGeo, highlightRingMat);
        ring.position.set(pos.x, isBottom ? -1.72 : 0.12, pos.z);
        ring.scale.set(radius, 1, radius);
        highlightRingsGroup.add(ring);
      }
    }
  }

  if (pin1Marker && boardBounds) {
    const selComp = props.selectedId ? compMap.get(props.selectedId) : null;
    const pol = selComp ? getComponentPolarityInfo(selComp) : null;
    const pin1 = selComp?.pins?.find((p) => String(p.num) === '1') || selComp?.pins?.[0];
    if (selComp && pol && pol.level !== 'nonpolar' && pin1) {
      const px = (pin1.x - boardBounds.centerX) * 0.0254;
      const pz = -(pin1.y - boardBounds.centerY) * 0.0254;
      const isBottom = selComp.layer === 2;
      pin1Marker.visible = true;
      pin1Marker.position.set(px, isBottom ? -1.95 : 0.45, pz);
      pin1Marker.material.color.set(pol.level === 'polar' ? '#ef4444' : '#f59e0b');
    } else {
      pin1Marker.visible = false;
    }
  }
}

function initScene() {
  const el = containerRef.value;
  if (!el) return;

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0f17');

  const w = el.clientWidth || 800;
  const h = el.clientHeight || 600;
  camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 1000);
  camera.position.set(0, 58, 48);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  el.appendChild(renderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI;
  controls.minDistance = 8;
  controls.addEventListener('start', () => {
    overview = false;
    targetLerp = null;
  });

  // Lighting
  scene.add(new THREE.AmbientLight('#ffffff', 0.72));
  const hemi = new THREE.HemisphereLight('#e0f2fe', '#0f172a', 0.55);
  scene.add(hemi);

  const dirLight = new THREE.DirectionalLight('#ffffff', 1.45);
  dirLight.position.set(35, 65, 40);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 10;
  dirLight.shadow.camera.far = 200;
  const d = 50;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  scene.add(dirLight);

  const rimLight = new THREE.DirectionalLight('#38bdf8', 0.45);
  rimLight.position.set(-40, 25, -40);
  scene.add(rimLight);

  // Subtle grid floor
  const grid = new THREE.GridHelper(160, 32, '#1e293b', '#131b2b');
  grid.position.y = -2.2;
  scene.add(grid);

  // Build PCB
  const bounds = computeBoardBounds(props.pcbData.polys);
  boardBounds = bounds;
  camera.position.copy(overviewPosition());
  const { group: boardGroup, boardMat, traceTopMat } = buildBoardGroup(props.pcbData, bounds, boardColor.value);
  boardMatRef = boardMat;
  traceMatRef = traceTopMat;
  scene.add(boardGroup);

  // Build Components (prefer real EDA-exported GLB model, fallback to procedural meshes)
  const compsByDesignator = new Map();
  for (const comp of props.components || props.pcbData.components || []) {
    compMap.set(comp.id, comp);
    if (comp.designator) {
      const key = comp.designator.trim();
      if (!compsByDesignator.has(key)) compsByDesignator.set(key, []);
      compsByDesignator.get(key).push(comp);
    }
  }

  const addProceduralFallback = (excludeSet = new Set()) => {
    for (const comp of props.components || props.pcbData.components || []) {
      if (excludeSet.has(comp.id)) continue;
      const meshGroup = buildComponentMesh(comp, bounds);
      compGroups.set(comp.id, meshGroup);
      scene.add(meshGroup);
    }
  };

  if (props.modelUrl) {
    const loader = new GLTFLoader();
    loader.load(
      props.modelUrl,
      (gltf) => {
        if (!scene) return;
        const root = gltf.scene;
        root.rotation.x = -Math.PI / 2;
        root.updateMatrixWorld(true);

        const boardNode = root.getObjectByName('__BOARD__');
        if (boardNode) {
          const bBox = new THREE.Box3().setFromObject(boardNode);
          const bCenter = bBox.getCenter(new THREE.Vector3());
          root.position.set(-bCenter.x, -bBox.max.y, -bCenter.z);
          boardNode.visible = false;
        } else {
          const rBox = new THREE.Box3().setFromObject(root);
          const rCenter = rBox.getCenter(new THREE.Vector3());
          root.position.set(-rCenter.x, 0, -rCenter.z);
        }
        root.updateMatrixWorld(true);
        scene.add(root);

        const matchedIds = new Set();
        root.traverse((node) => {
          if (!node.name || node.name === '__BOARD__' || node.name === 'PCB_Root') return;
          const candidates = compsByDesignator.get(node.name.trim());
          if (!candidates || candidates.length === 0) return;
          const avail = candidates.filter((c) => !matchedIds.has(c.id));
          if (avail.length === 0) return;

          let comp = avail[0];
          if (avail.length > 1) {
            const nCenter = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
            let bestDist = Infinity;
            for (const c of avail) {
              const cx = (c.x - bounds.centerX) * 0.0254;
              const cz = -(c.y - bounds.centerY) * 0.0254;
              const d = Math.hypot(nCenter.x - cx, nCenter.z - cz);
              if (d < bestDist) {
                bestDist = d;
                comp = c;
              }
            }
          }

          matchedIds.add(comp.id);
          node.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
              child.userData.componentId = comp.id;
              if (child.material) {
                child.material = Array.isArray(child.material)
                  ? child.material.map((m) => m.clone())
                  : child.material.clone();
              }
            }
          });
          compGroups.set(comp.id, node);
        });

        addProceduralFallback(matchedIds);
        updateVisualStates();
      },
      undefined,
      (err) => {
        console.error('加载 3D GLB 模型失败:', props.modelUrl, err);
        addProceduralFallback();
        updateVisualStates();
      }
    );
  } else {
    addProceduralFallback();
  }

  // Selection ring indicator
  const ringGeo = new THREE.RingGeometry(2.4, 3.0, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
  });
  selectionRing = new THREE.Mesh(ringGeo, ringMat);
  selectionRing.visible = false;
  scene.add(selectionRing);

  // Static rings for same-model highlighted components (no animation)
  highlightRingGeo = new THREE.RingGeometry(0.84, 1.0, 36);
  highlightRingGeo.rotateX(-Math.PI / 2);
  highlightRingMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  pendingRingMat = new THREE.MeshBasicMaterial({ color: '#ff415c', side: THREE.DoubleSide });
  highlightRingsGroup = new THREE.Group();
  scene.add(highlightRingsGroup);

  // Pin 1 / polarity marker sphere
  const pinGeo = new THREE.SphereGeometry(0.45, 16, 16);
  const pinMat = new THREE.MeshBasicMaterial({
    color: '#ef4444',
    transparent: true,
    opacity: 0.92,
  });
  pin1Marker = new THREE.Mesh(pinGeo, pinMat);
  pin1Marker.visible = false;
  scene.add(pin1Marker);

  updateVisualStates();

  // Events
  const dom = renderer.domElement;
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointerup', onPointerUp);
  window.addEventListener('resize', onResize);

  const clock = new THREE.Clock();
  function animate() {
    animFrameId = requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    if (selectionRing && selectionRing.visible) {
      const s = reducedMotion.matches ? 1 : 1 + Math.sin(t * 5) * 0.12;
      selectionRing.scale.set(s, 1, s);
    }

    if (targetLerp) {
      const amount = reducedMotion.matches ? 1 : 0.12;
      camera.position.lerp(targetLerp.camPos, amount);
      controls.target.lerp(targetLerp.target, amount);
      if (camera.position.distanceTo(targetLerp.camPos) < 0.15) {
        targetLerp = null;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }
  animate();
}

function getHitComponentId(clientX, clientY) {
  if (!renderer || !camera) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const targets = Array.from(compGroups.values());
  const hits = raycaster.intersectObjects(targets, true);
  if (hits.length > 0) {
    return hits[0].object.userData?.componentId || null;
  }
  return null;
}

function onPointerMove(e) {
  const rect = containerRef.value.getBoundingClientRect();
  tooltipPos.value = { x: e.clientX - rect.left + 14, y: e.clientY - rect.top + 14 };
  const id = getHitComponentId(e.clientX, e.clientY);
  const next = id ? compMap.get(id) : null;
  if (hoveredComp.value?.id !== next?.id) {
    hoveredComp.value = next || null;
    renderer.domElement.style.cursor = next ? 'pointer' : 'grab';
    updateVisualStates();
  }
}

function onPointerDown(e) {
  pointerDownPos = { x: e.clientX, y: e.clientY };
  targetLerp = null; // Cancel camera auto-lerp if user interacts
}

function onPointerUp(e) {
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (dist > 5) return; // Was a drag, not a click
  const id = getHitComponentId(e.clientX, e.clientY);
  if (id && compMap.has(id)) {
    emit('select', compMap.get(id));
  }
}

function onResize() {
  const el = containerRef.value;
  if (!el || !renderer || !camera) return;
  const w = el.clientWidth;
  const h = el.clientHeight;
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (overview) resetCamera();
  renderer.setSize(w, h);
}

watch(() => props.selectedId, (newId) => {
  updateVisualStates();
  if (newId) focusOnComponent(newId);
});

watch(() => props.components, (list) => {
  if (!list) return;
  for (const c of list) {
    if (compMap.has(c.id)) compMap.set(c.id, c);
  }
  if (hoveredComp.value) hoveredComp.value = compMap.get(hoveredComp.value.id) || null;
  updateVisualStates();
});

watch(() => props.verifying, (active) => {
  if (active) resetCamera();
  updateVisualStates();
});

watch(() => [props.highlightedIds, props.solderedIds], () => {
  updateVisualStates();
}, { deep: true });

onMounted(() => {
  initScene();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(animFrameId);
  window.removeEventListener('resize', onResize);
  if (renderer?.domElement) {
    renderer.domElement.removeEventListener('pointermove', onPointerMove);
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
  }
  highlightRingsGroup?.clear();
  pendingRings.clear();
  pendingRingMat?.dispose();
  highlightRingGeo?.dispose();
  highlightRingMat?.dispose();
  controls?.dispose();
  renderer?.dispose();
});
</script>

<style scoped>
.viewer-wrapper {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  user-select: none;
}

.viewer-toolbar {
  flex-wrap:wrap;
  max-width:calc(100% - 28px);
  white-space:nowrap;
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: rgba(17, 24, 39, 0.85);
  backdrop-filter: blur(10px);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.toolbar-group {
  display: flex;
  align-items: center;
  gap: 7px;
}

.toolbar-label {
  font-size: 12px;
  color: var(--text-secondary);
  margin-right: 2px;
}

.color-dot {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.25);
  cursor: pointer;
  transition: transform 0.15s, border-color 0.15s;
}

.color-dot:hover {
  transform: scale(1.15);
}

.color-dot.active {
  border-color: var(--accent);
  transform: scale(1.15);
}

.toolbar-divider {
  width: 1px;
  height: 16px;
  background: var(--border);
}

.tool-btn {
  background: #1e293b;
  color: var(--text-primary);
  border: 1px solid #334155;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}

.tool-btn:hover {
  border-color: var(--accent);
}

.tool-btn.active {
  background: rgba(56, 189, 248, 0.18);
  border-color: var(--accent);
  color: var(--accent);
}

.hover-tooltip {
  position: absolute;
  z-index: 20;
  pointer-events: none;
  background: rgba(15, 23, 42, 0.94);
  border: 1px solid var(--accent);
  border-radius: 8px;
  padding: 7px 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  max-width: 240px;
}

.tt-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 13px;
}

.tt-lcsc {
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(56, 189, 248, 0.2);
  color: var(--accent);
}

.tt-sub {
  font-size: 11px;
  color: var(--text-secondary);
  margin-top: 2px;
  word-break: break-all;
}

.viewer-hint {
  white-space: nowrap;
  position: absolute;
  bottom: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  background: rgba(17, 24, 39, 0.78);
  backdrop-filter: blur(8px);
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 6px 14px;
  font-size: 12px;
  color: var(--text-secondary);
  pointer-events: none;
}
@media (max-width: 1160px) {
  .toolbar-label, .toolbar-divider { display:none; }
  .viewer-toolbar { padding:6px; gap:6px; }
}
</style>
