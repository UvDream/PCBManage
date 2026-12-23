<template>
  <div class="flash-3d-wrapper" ref="containerRef">
    <!-- Top Left: Camera Presets -->
    <div class="viewer-toolbar">
      <button class="tool-btn" @click="setCameraPreset('overview')" title="全局斜视角">
        全局连线
      </button>
      <button class="tool-btn" @click="setCameraPreset('front')" title="正面查看芯片与 1 脚方向">
        正面看芯片
      </button>
      <button class="tool-btn" @click="setCameraPreset('back')" title="背面查看 2×4 排针接线">
        背面看排针
      </button>
      <button class="tool-btn" @click="setCameraPreset('usb')" title="查看 USB-TTL 模块与跳线帽">
        看 USB 模块
      </button>
      <button
        class="tool-btn"
        :class="{ active: jumperMode === '5v' }"
        @click="toggleJumperMode"
        title="切换 USB 模块电平跳线帽位置（TTL-5V / 3V3-TTL）"
      >
        跳线帽: {{ jumperMode === '5v' ? 'TTL-5V' : '3V3-TTL' }}
      </button>
    </div>

    <!-- Bottom Step Guide Bar -->
    <div class="step-bar">
      <button
        v-for="(st, idx) in demoSteps"
        :key="idx"
        class="step-pill"
        :class="{ active: activeStep === idx }"
        @click="activeStep = idx"
      >
        {{ st.short }}
      </button>
    </div>

    <!-- Active Step Callout -->
    <div class="step-callout">
      <div class="callout-title">{{ demoSteps[activeStep].title }}</div>
      <div class="callout-desc">{{ demoSteps[activeStep].desc }}</div>
    </div>

    <!-- Hover Tooltip -->
    <div
      v-if="hoveredWire"
      class="hover-tooltip"
      :style="{ left: tooltipPos.x + 'px', top: tooltipPos.y + 'px' }"
    >
      <div class="tt-title">
        <span class="tt-dot" :style="{ background: hoveredWire.color }" />
        <span>{{ hoveredWire.label }}</span>
      </div>
      <div class="tt-sub">
        USB <strong>{{ hoveredWire.usbPin }}</strong> ──▶ 烧录座 <strong>{{ hoveredWire.backPosText }}</strong>
      </div>
    </div>

    <div class="viewer-hint">
      左键旋转（可翻到背面看排针）· 右键平移 · 滚轮缩放 · 悬停导线查看对应关系
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const props = defineProps({
  chip: { type: Object, required: true },
  socketMode: { type: Object, required: true },
});

const containerRef = ref(null);
const activeStep = ref(0);
const hoveredWire = ref(null);
const tooltipPos = ref({ x: 0, y: 0 });
const jumperMode = ref('5v'); // '5v' -> TTL-5V, '3v3' -> 3V3-TTL
let jumperCapGroup = null;

function toggleJumperMode() {
  jumperMode.value = jumperMode.value === '5v' ? '3v3' : '5v';
  if (jumperCapGroup) {
    jumperCapGroup.position.x = jumperMode.value === '5v' ? 1.4 : -1.4;
  }
}

const demoSteps = [
  {
    short: '总览',
    title: '完整 3D 连线总览',
    desc: '可左键旋转视角到背面核对排针，悬停任意杜邦线可查看 USB 与烧录座的对应引脚。',
  },
  {
    short: '① 芯片方向',
    title: '步骤 1：芯片放入烧录座（核对 1 脚圆点）',
    desc: '注意黄色 1 脚圆点位置！若使用 2×4 半排针座，SOP16 芯片需旋转 180° 倒放，使第 5–12 脚压在上方有效弹片上。',
  },
  {
    short: '② 电源与地',
    title: '步骤 2：先拔回环跳线帽，设好 TTL-5V 跳线，再接 GND/VCC',
    desc: '拔掉底部 TXD-RXD 回环跳线帽；顶部黄色跳线帽插在 TTL-5V（接 5V 黄线时）或 3V3-TTL（接 3V3 橙线时）；再接黑线 (GND) 与黄线 (5V/VCC)。',
  },
  {
    short: '③ 交叉串口',
    title: '步骤 3：TXD 与 RXD 必须交叉连接',
    desc: 'USB 的红线 (TXD) 接芯片的 RXD，USB 的棕线 (RXD) 接芯片的 TXD（切勿直连！）。',
  },
  {
    short: '④ 冷启动',
    title: '步骤 4：冷启动上电顺序',
    desc: '先拔掉黄线 (5V/VCC)，在 STC-ISP 点击“下载/编程”后，再插上黄线给芯片上电。',
  },
];

let scene, camera, renderer, controls, animFrameId;
let rootGroup = null;
let chipGroup = null;
let vccWireGroup = null;
const wireHitMeshes = []; // { mesh, wire }
const wireGroupMap = new Map(); // wire.id -> THREE.Group
let cameraLerp = null;
let clock = new THREE.Clock();

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function makeLabelTexture(lines, { bg = '#1e293b', fg = '#f8fafc', width = 256, height = 128, fontSize = 28 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = fg;
  ctx.font = `bold ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const stepY = height / (lines.length + 1);
  lines.forEach((line, i) => {
    ctx.fillText(line, width / 2, stepY * (i + 1));
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function setCameraPreset(preset) {
  if (!camera || !controls) return;
  const presets = {
    overview: { pos: new THREE.Vector3(6, 10, 56), target: new THREE.Vector3(2, -1, -2) },
    front: { pos: new THREE.Vector3(-18, 2, 34), target: new THREE.Vector3(-18, 0, 0) },
    back: { pos: new THREE.Vector3(-18, 2, -38), target: new THREE.Vector3(-18, 0, -2) },
    usb: { pos: new THREE.Vector3(22, 2, 32), target: new THREE.Vector3(22, -2, -4) },
  };
  const p = presets[preset] || presets.overview;
  cameraLerp = { pos: p.pos, target: p.target };
}

function buildSceneContent() {
  if (rootGroup) {
    scene.remove(rootGroup);
  }
  wireHitMeshes.length = 0;
  wireGroupMap.clear();
  rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const isHalf = props.socketMode.isHalfSocket;
  const rotate180 = props.socketMode.rotateChip180;
  const isSop8 = props.chip.pinCount === 8;

  // ==========================================
  // 1. Socket + Green Adapter PCB (Left: x = -18)
  // ==========================================
  const socketAssembly = new THREE.Group();
  socketAssembly.position.set(-18, 0, 0);
  rootGroup.add(socketAssembly);

  // Green PCB (18 x 24 x 1.6)
  const pcbW = 18;
  const pcbH = 24;
  const pcbD = 1.6;
  const pcbGeo = new THREE.BoxGeometry(pcbW, pcbH, pcbD);
  const pcbMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.45, metalness: 0.1 });
  const pcbMesh = new THREE.Mesh(pcbGeo, pcbMat);
  pcbMesh.position.z = -pcbD / 2;
  socketAssembly.add(pcbMesh);

  // Black OTS-16-03 Socket Body on Front (+Z)
  const sockW = 15;
  const sockH = 18;
  const sockD = 7;
  const sockMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.6, metalness: 0.1 });
  const sockOuter = new THREE.Mesh(new THREE.BoxGeometry(sockW, sockH, sockD), sockMat);
  sockOuter.position.set(0, 1.5, sockD / 2);
  socketAssembly.add(sockOuter);

  // Socket Cavity (inner dark recess)
  const cavity = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 13.6, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.8 })
  );
  cavity.position.set(0, 1.5, sockD - 0.8);
  socketAssembly.add(cavity);

  // Gold Spring Contacts inside socket (top 4 rows always present; bottom 4 rows only if full 16-pin)
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.85 });
  const contactPitch = 1.45;
  const topContactY = 6.5; // y of row 0
  const contactCountPerSide = isHalf ? 4 : 8;
  for (let i = 0; i < contactCountPerSide; i++) {
    const cy = topContactY - i * contactPitch;
    for (const side of [-1, 1]) {
      const spring = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.42, 0.6), goldMat);
      spring.position.set(side * 3.8, cy, sockD - 0.6);
      socketAssembly.add(spring);
    }
  }

  // Backside Header Pins (-Z side of green PCB)
  const headerPlasticMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 });
  const pinMetalMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.9 });
  const holeRingMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.3, metalness: 0.7 });

  const colOffset = 3.2; // +/-X
  const rowPitch = 2.4;
  const topHeaderY = 7.4;

  // Helper to get exact 3D tip position of a backside header pin
  const getSocketPinPos = (socketSide, rowIdx) => {
    // Looking from -Z: backLeft is +X, backRight is -X
    const px = socketSide === 'backLeft' ? -18 + colOffset : -18 - colOffset;
    const py = topHeaderY - rowIdx * rowPitch;
    const pz = -pcbD - 6.8;
    return new THREE.Vector3(px, py, pz);
  };

  // Draw soldered header pins (4 rows for half, 8 rows for full)
  const headerRows = isHalf ? 4 : 8;
  for (const sideSign of [-1, 1]) {
    const hx = sideSign * colOffset;
    const blockH = headerRows * rowPitch;
    const block = new THREE.Mesh(new THREE.BoxGeometry(2.2, blockH, 2.2), headerPlasticMat);
    block.position.set(hx, topHeaderY - ((headerRows - 1) * rowPitch) / 2, -pcbD - 1.1);
    socketAssembly.add(block);

    for (let r = 0; r < headerRows; r++) {
      const py = topHeaderY - r * rowPitch;
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 7.2), pinMetalMat);
      pin.position.set(hx, py, -pcbD - 3.6);
      socketAssembly.add(pin);
    }

    // If half socket, draw the 4 empty solder holes below
    if (isHalf) {
      for (let r = 4; r < 8; r++) {
        const py = topHeaderY - r * rowPitch;
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.82, 16), holeRingMat);
        ring.rotation.y = Math.PI;
        ring.position.set(hx, py, -pcbD - 0.05);
        socketAssembly.add(ring);
      }
    }
  }

  // ==========================================
  // 2. Target IC Chip (STC8G1K08)
  // ==========================================
  chipGroup = new THREE.Group();
  const chipBodyH = isSop8 ? 5.6 : 11.2;
  const chipBodyW = 4.6;
  const chipBodyD = 1.6;
  // Center chip over top 4 contacts if SOP8, or all 8 contacts if SOP16
  const chipCenterY = isSop8 ? topContactY - 1.5 * contactPitch : topContactY - 3.5 * contactPitch;
  chipGroup.position.set(0, chipCenterY, sockD - 0.2);
  socketAssembly.add(chipGroup);

  const chipBody = new THREE.Mesh(
    new THREE.BoxGeometry(chipBodyW, chipBodyH, chipBodyD),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.1 })
  );
  chipGroup.add(chipBody);

  // Chip Top Silkscreen
  const chipTex = makeLabelTexture(
    ['STC', props.chip.shortModel || '8G1K08', isSop8 ? 'SOP8' : 'SOP16'],
    { bg: '#0f172a', fg: '#e2e8f0', width: 160, height: 280, fontSize: 28 }
  );
  const chipFace = new THREE.Mesh(
    new THREE.PlaneGeometry(chipBodyW - 0.4, chipBodyH - 0.6),
    new THREE.MeshBasicMaterial({ map: chipTex })
  );
  chipFace.position.z = chipBodyD / 2 + 0.02;
  chipGroup.add(chipFace);

  // Pin 1 Yellow Dot (Top-Left in normal orientation)
  const pin1Dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 20),
    new THREE.MeshBasicMaterial({ color: 0xfacc15 })
  );
  pin1Dot.position.set(-chipBodyW / 2 + 0.85, chipBodyH / 2 - 0.85, chipBodyD / 2 + 0.04);
  chipGroup.add(pin1Dot);

  // Chip Silver Leads
  const leadCount = isSop8 ? 4 : 8;
  for (let i = 0; i < leadCount; i++) {
    const ly = ((leadCount - 1) / 2 - i) * contactPitch;
    for (const side of [-1, 1]) {
      const lead = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.38, 0.3), pinMetalMat);
      lead.position.set(side * (chipBodyW / 2 + 0.5), ly, -0.2);
      chipGroup.add(lead);
    }
  }

  // Rotate chip 180 deg if required by 2x4 half socket
  if (rotate180) {
    chipGroup.rotation.z = Math.PI;
  }

  // ==========================================
  // 3. USB-to-TTL Module (Right: x = +20, z = -3)
  // ==========================================
  const usbGroup = new THREE.Group();
  const usbX = 20;
  const usbY = 2;
  const usbZ = -3;
  usbGroup.position.set(usbX, usbY, usbZ);
  rootGroup.add(usbGroup);

  // USB-A Metal Plug (top)
  const plug = new THREE.Mesh(
    new THREE.BoxGeometry(9.5, 8.5, 3.2),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 })
  );
  plug.position.set(0, 12.5, 0);
  usbGroup.add(plug);

  // Translucent Yellow Plastic Body
  const usbBody = new THREE.Mesh(
    new THREE.BoxGeometry(13.5, 18, 4.4),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      roughness: 0.25,
      transparent: true,
      opacity: 0.58,
    })
  );
  usbBody.position.set(0, 0, 0);
  usbGroup.add(usbBody);

  // Inner PCB & 12.000MHz Crystal
  const innerPcb = new THREE.Mesh(
    new THREE.BoxGeometry(11.6, 16, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.5 })
  );
  usbGroup.add(innerPcb);

  const crystal = new THREE.Mesh(
    new THREE.BoxGeometry(6.5, 2.6, 1.6),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.9 })
  );
  crystal.position.set(0, -4.5, 0.9);
  usbGroup.add(crystal);

  // Exposed PCB Neck for 3V3 - TTL - 5V Jumper
  const neckPcb = new THREE.Mesh(
    new THREE.BoxGeometry(12.2, 4.4, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.5 })
  );
  neckPcb.position.set(0, -9.8, 0);
  usbGroup.add(neckPcb);

  // Label: 3V3  TTL  5V
  const jumperLabelTex = makeLabelTexture(['3V3   TTL   5V'], {
    bg: '#fef9c3',
    fg: '#0f172a',
    width: 256,
    height: 56,
    fontSize: 26,
  });
  const jumperLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(10.6, 1.8),
    new THREE.MeshBasicMaterial({ map: jumperLabelTex })
  );
  jumperLabel.position.set(0, -8.3, 0.65);
  usbGroup.add(jumperLabel);

  // 3-pin yellow base & 3 metal pins protruding in +Z
  const jBase = new THREE.Mesh(
    new THREE.BoxGeometry(9.2, 2.0, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 })
  );
  jBase.position.set(0, -10.1, 1.1);
  usbGroup.add(jBase);

  for (const jx of [-2.8, 0, 2.8]) {
    const jPin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 2.8), pinMetalMat);
    jPin.position.set(jx, -10.1, 2.1);
    usbGroup.add(jPin);
  }

  // Yellow Jumper Cap (bridges TTL & 5V when jumperMode === '5v', or 3V3 & TTL when '3v3')
  jumperCapGroup = new THREE.Group();
  jumperCapGroup.position.set(jumperMode.value === '5v' ? 1.4 : -1.4, -10.1, 2.35);
  usbGroup.add(jumperCapGroup);

  const capBody = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 2.2, 2.0),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 })
  );
  jumperCapGroup.add(capBody);
  const capWindow = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 1.0, 0.25),
    new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.5 })
  );
  capWindow.position.z = 0.96;
  jumperCapGroup.add(capWindow);

  // Yellow Header Block at Bottom with labels: 5V | 3V3 | TXD | RXD | GND
  const usbHeaderBase = new THREE.Mesh(
    new THREE.BoxGeometry(13.2, 2.4, 2.4),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 })
  );
  usbHeaderBase.position.set(0, -12.6, 0);
  usbGroup.add(usbHeaderBase);

  const labelTex = makeLabelTexture(['5V  3V3  TXD  RXD  GND'], {
    bg: '#facc15',
    fg: '#0f172a',
    width: 320,
    height: 64,
    fontSize: 24,
  });
  const labelPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(13.0, 2.2),
    new THREE.MeshBasicMaterial({ map: labelTex })
  );
  labelPlane.position.set(0, -12.6, 1.22);
  usbGroup.add(labelPlane);

  // 5 USB Header Pins pointing down (-Y)
  const usbPinLabels = ['5V', '3V3', 'TXD', 'RXD', 'GND'];
  const usbPinX = [-4.8, -2.4, 0, 2.4, 4.8];
  const getUsbPinPos = (idx) => new THREE.Vector3(usbX + usbPinX[idx], usbY - 16.9, usbZ);

  for (let i = 0; i < 5; i++) {
    const pMesh = new THREE.Mesh(new THREE.BoxGeometry(0.55, 5.5, 0.55), pinMetalMat);
    pMesh.position.set(usbPinX[i], -15.0, 0);
    usbGroup.add(pMesh);
  }

  // Dangling Orange Wire on 3V3 (index 1) to match the 5-wire ribbon in photo
  const orangeStart = getUsbPinPos(1);
  const orangeGroup = new THREE.Group();
  rootGroup.add(orangeGroup);
  const orangeHousing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 3.8, 1.8), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 }));
  orangeHousing.position.copy(orangeStart).add(new THREE.Vector3(0, 1.4, 0));
  orangeGroup.add(orangeHousing);
  const orangeCurve = new THREE.CatmullRomCurve3([
    orangeStart,
    new THREE.Vector3(orangeStart.x, orangeStart.y - 4.0, orangeStart.z + 1.0),
    new THREE.Vector3(orangeStart.x - 1.0, orangeStart.y - 8.5, orangeStart.z + 2.5),
  ]);
  const orangeTube = new THREE.Mesh(
    new THREE.TubeGeometry(orangeCurve, 20, 0.48, 8, false),
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.35 })
  );
  orangeGroup.add(orangeTube);

  // ==========================================
  // 4. 3D Curved DuPont Wires
  // ==========================================
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });

  props.socketMode.wires.forEach((wire, idx) => {
    const wGroup = new THREE.Group();
    rootGroup.add(wGroup);
    wireGroupMap.set(wire.id, wGroup);

    const start = getUsbPinPos(wire.usbPinIndex);
    const end = getSocketPinPos(wire.socketSide, wire.socketRow);

    // Add black DuPont housings at both ends
    const usbHousing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 3.8, 1.8), housingMat);
    usbHousing.position.copy(start).add(new THREE.Vector3(0, 1.4, 0));
    wGroup.add(usbHousing);

    const sockHousing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 3.8), housingMat);
    sockHousing.position.copy(end).add(new THREE.Vector3(0, 0, 1.4));
    wGroup.add(sockHousing);

    // Smooth 3D curve routing behind (-Z) to avoid intersecting the board
    const arcDrop = -18 - idx * 1.8;
    const midZ = -13 - idx * 1.5;
    const curve = new THREE.CatmullRomCurve3([
      start,
      new THREE.Vector3(start.x, start.y - 4.5, start.z - 2.0),
      new THREE.Vector3((start.x + end.x) / 2, arcDrop, midZ),
      new THREE.Vector3(end.x, end.y - 3.5, end.z - 6.0),
      end,
    ]);

    const tubeGeo = new THREE.TubeGeometry(curve, 44, 0.52, 10, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(wire.color),
      roughness: 0.35,
      metalness: 0.05,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    wGroup.add(tubeMesh);
    wireHitMeshes.push({ mesh: tubeMesh, wire });
  });

  applyStepHighlight();
}

function applyStepHighlight() {
  const step = activeStep.value;
  // Dim or highlight wires by step
  wireGroupMap.forEach((group, id) => {
    let opacity = 1;
    let emissiveIntensity = id === 'gnd' ? 0 : 0.08;
    if (step === 1) {
      opacity = 0.18;
    } else if (step === 2) {
      const match = id === 'gnd' || id === 'vcc';
      opacity = match ? 1 : 0.16;
      emissiveIntensity = match ? (id === 'gnd' ? 0.12 : 0.35) : 0;
    } else if (step === 3) {
      const match = id === 'txd-to-rxd' || id === 'rxd-to-txd';
      opacity = match ? 1 : 0.16;
      emissiveIntensity = match ? 0.35 : 0;
    } else if (step === 4 && id === 'vcc') {
      emissiveIntensity = 0.45;
    }

    group.traverse((child) => {
      if (child.isMesh && child.material) {
        child.material.transparent = opacity < 1;
        child.material.opacity = opacity;
        if (child.material.emissive) {
          child.material.emissive.copy(child.material.color);
          child.material.emissiveIntensity = emissiveIntensity;
        }
      }
    });
  });

  // Auto-focus camera gently when switching steps
  if (step === 1) setCameraPreset('front');
  else if (step === 2 || step === 3) setCameraPreset('overview');
}

function initThree() {
  const el = containerRef.value;
  if (!el) return;

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0f17');

  const w = el.clientWidth || 800;
  const h = el.clientHeight || 600;
  camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 500);
  camera.position.set(6, 10, 56);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  el.appendChild(renderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.target.set(2, -1, -2);

  // Lights
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const dir1 = new THREE.DirectionalLight(0xffffff, 1.1);
  dir1.position.set(25, 40, 45);
  scene.add(dir1);
  const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.65);
  dir2.position.set(-30, -20, -45);
  scene.add(dir2);

  // Subtle Grid
  const grid = new THREE.GridHelper(100, 25, 0x1e293b, 0x111827);
  grid.position.y = -24;
  scene.add(grid);

  buildSceneContent();

  renderer.domElement.addEventListener('pointermove', onPointerMove);
  window.addEventListener('resize', onResize);

  const animate = () => {
    animFrameId = requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    // Step 1 animation: gently float chip above socket
    if (chipGroup) {
      const sockD = 7;
      const baseZ = sockD - 0.2;
      chipGroup.position.z = activeStep.value === 1 ? baseZ + 2.2 + Math.sin(t * 2.5) * 1.4 : baseZ;
    }

    // Step 4 animation: pulse VCC wire slightly to illustrate cold-start plug-in
    const vccGroup = wireGroupMap.get('vcc');
    if (vccGroup) {
      vccGroup.position.y = activeStep.value === 4 ? Math.max(0, Math.sin(t * 3.0)) * 2.2 : 0;
    }

    if (cameraLerp) {
      camera.position.lerp(cameraLerp.pos, 0.09);
      controls.target.lerp(cameraLerp.target, 0.09);
      if (camera.position.distanceTo(cameraLerp.pos) < 0.25) {
        cameraLerp = null;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  };
  animate();
}

function onPointerMove(e) {
  const el = containerRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(wireHitMeshes.map((w) => w.mesh), false);
  if (hits.length > 0) {
    const found = wireHitMeshes.find((w) => w.mesh === hits[0].object);
    hoveredWire.value = found ? found.wire : null;
    tooltipPos.value = { x: e.clientX - rect.left + 14, y: e.clientY - rect.top + 14 };
  } else {
    hoveredWire.value = null;
  }
}

function onResize() {
  const el = containerRef.value;
  if (!el || !renderer || !camera) return;
  const w = el.clientWidth;
  const h = el.clientHeight;
  if (w === 0 || h === 0) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}

watch(
  () => [props.chip?.id, props.socketMode?.id],
  () => {
    buildSceneContent();
  }
);

watch(activeStep, () => {
  applyStepHighlight();
});

onMounted(() => {
  initThree();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(animFrameId);
  window.removeEventListener('resize', onResize);
  if (renderer?.domElement) {
    renderer.domElement.removeEventListener('pointermove', onPointerMove);
    renderer.dispose();
  }
});
</script>

<style scoped>
.flash-3d-wrapper {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg-dark);
}

.viewer-toolbar {
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  background: rgba(17, 24, 39, 0.86);
  backdrop-filter: blur(8px);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 6px 10px;
}

.tool-btn {
  border: 1px solid var(--border);
  background: #1a2234;
  color: var(--text-primary);
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s;
}

.tool-btn:hover,
.tool-btn.active {
  border-color: var(--accent);
  color: var(--accent);
}

.step-bar {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  background: rgba(17, 24, 39, 0.86);
  backdrop-filter: blur(8px);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 6px;
}

.step-pill {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
}

.step-pill.active {
  background: rgba(56, 189, 248, 0.18);
  border-color: rgba(56, 189, 248, 0.5);
  color: var(--accent);
  font-weight: 600;
}

.step-callout {
  position: absolute;
  bottom: 44px;
  left: 14px;
  max-width: 440px;
  z-index: 10;
  background: rgba(17, 24, 39, 0.9);
  backdrop-filter: blur(8px);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 14px;
}

.callout-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 4px;
}

.callout-desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.hover-tooltip {
  position: absolute;
  z-index: 20;
  pointer-events: none;
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid var(--accent);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}

.tt-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 3px;
}

.tt-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.tt-sub {
  color: var(--text-secondary);
}

.viewer-hint {
  position: absolute;
  bottom: 12px;
  left: 14px;
  z-index: 10;
  font-size: 12px;
  color: var(--text-secondary);
  background: rgba(11, 15, 23, 0.72);
  padding: 4px 10px;
  border-radius: 6px;
}
</style>
