import * as THREE from 'three';

export const MIL_TO_MM = 0.0254;

/**
 * Parse EasyEDA polygon array (e.g. [x0, y0, "ARC", angle, x1, y1, "L", x2, y2, x3, y3, ...])
 * or ["CIRCLE", cx, cy, r] into a THREE.Shape or THREE.Path in mm centered at (centerX, centerY).
 */
function buildShapeFromPolygon(poly, centerX, centerY, asPath = false) {
  if (!Array.isArray(poly) || poly.length === 0) return null;

  const toX = (x) => (x - centerX) * MIL_TO_MM;
  const toY = (y) => (y - centerY) * MIL_TO_MM;

  if (poly[0] === 'CIRCLE') {
    const [, cx, cy, r] = poly;
    const path = new THREE.Path();
    path.absarc(toX(cx), toY(cy), r * MIL_TO_MM, 0, Math.PI * 2, false);
    return path;
  }

  const shape = asPath ? new THREE.Path() : new THREE.Shape();
  let curX = poly[0];
  let curY = poly[1];
  shape.moveTo(toX(curX), toY(curY));

  let i = 2;
  while (i < poly.length) {
    const cmd = poly[i];
    if (cmd === 'L') {
      i += 1;
    } else if (cmd === 'ARC') {
      const angleDeg = poly[i + 1];
      const nx = poly[i + 2];
      const ny = poly[i + 3];
      addArcToShape(shape, curX, curY, nx, ny, angleDeg, toX, toY);
      curX = nx;
      curY = ny;
      i += 4;
    } else if (typeof cmd === 'number' && typeof poly[i + 1] === 'number') {
      const nx = cmd;
      const ny = poly[i + 1];
      shape.lineTo(toX(nx), toY(ny));
      curX = nx;
      curY = ny;
      i += 2;
    } else {
      i += 1;
    }
  }
  return shape;
}

function addArcToShape(shape, x1, y1, x2, y2, angleDeg, toX, toY) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-4 || Math.abs(angleDeg) < 1e-4) {
    shape.lineTo(toX(x2), toY(y2));
    return;
  }

  const rad = (Math.abs(angleDeg) * Math.PI) / 180;
  const r = chord / (2 * Math.sin(rad / 2));
  const h = Math.sqrt(Math.max(0, r * r - (chord / 2) * (chord / 2)));

  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  // For CW arc (angleDeg < 0) in XY, center is to the RIGHT of chord: (dy, -dx)
  // For CCW arc (angleDeg > 0) in XY, center is to the LEFT of chord: (-dy, dx)
  const sign = angleDeg < 0 ? 1 : -1;
  const ux = (dy / chord) * sign;
  const uy = (-dx / chord) * sign;
  const cx = mx + h * ux;
  const cy = my + h * uy;

  const startAngle = Math.atan2(y1 - cy, x1 - cx);
  const endAngle = Math.atan2(y2 - cy, x2 - cx);
  const clockwise = angleDeg < 0;

  shape.absarc(toX(cx), toY(cy), r * MIL_TO_MM, startAngle, endAngle, clockwise);
}

/**
 * Compute bounding box of board outline polygons in mil.
 */
export function computeBoardBounds(polys) {
  const outlinePolys = (polys || []).filter((p) => p.layer === 11 && Array.isArray(p.polygon));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const p of outlinePolys) {
    const arr = p.polygon;
    if (arr[0] === 'CIRCLE') {
      const [, cx, cy, r] = arr;
      minX = Math.min(minX, cx - r);
      maxX = Math.max(maxX, cx + r);
      minY = Math.min(minY, cy - r);
      maxY = Math.max(maxY, cy + r);
    } else {
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] === 'ARC') {
          i += 1; // skip angleDeg
          continue;
        }
        if (typeof arr[i] === 'number' && typeof arr[i + 1] === 'number') {
          minX = Math.min(minX, arr[i]);
          maxX = Math.max(maxX, arr[i]);
          minY = Math.min(minY, arr[i + 1]);
          maxY = Math.max(maxY, arr[i + 1]);
          i += 1;
        }
      }
    }
  }

  if (!isFinite(minX)) {
    return { minX: 0, maxX: 2000, minY: 0, maxY: 2000, centerX: 1000, centerY: 1000, widthMm: 50, heightMm: 50 };
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    widthMm: (maxX - minX) * MIL_TO_MM,
    heightMm: (maxY - minY) * MIL_TO_MM,
  };
}

/**
 * Create a high-res canvas texture for PCB silkscreen (lines + fills + text).
 */
function createSilkscreenTexture(pcbData, bounds, targetLayer = 3) {
  const pxPerMm = 28;
  const wPx = Math.max(512, Math.round(bounds.widthMm * pxPerMm));
  const hPx = Math.max(512, Math.round(bounds.heightMm * pxPerMm));
  const canvas = document.createElement('canvas');
  canvas.width = wPx;
  canvas.height = hPx;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, wPx, hPx);

  const toCanvasX = (x) => (x - bounds.minX) * MIL_TO_MM * pxPerMm;
  const toCanvasY = (y) => hPx - (y - bounds.minY) * MIL_TO_MM * pxPerMm;

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Draw silkscreen polylines (layer 3 = TOP_SILKSCREEN, layer 4 = BOTTOM_SILKSCREEN)
  for (const p of pcbData.polys || []) {
    if (p.layer !== targetLayer || !Array.isArray(p.polygon)) continue;
    const arr = p.polygon;
    ctx.lineWidth = Math.max(1.8, (p.lw || 6) * MIL_TO_MM * pxPerMm);
    if (arr[0] === 'CIRCLE') {
      ctx.beginPath();
      ctx.arc(toCanvasX(arr[1]), toCanvasY(arr[2]), arr[3] * MIL_TO_MM * pxPerMm, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(toCanvasX(arr[0]), toCanvasY(arr[1]));
    let i = 2;
    while (i < arr.length) {
      const cmd = arr[i];
      if (cmd === 'L') {
        i += 1;
      } else if (cmd === 'ARC') {
        ctx.lineTo(toCanvasX(arr[i + 2]), toCanvasY(arr[i + 3]));
        i += 4;
      } else if (typeof cmd === 'number' && typeof arr[i + 1] === 'number') {
        ctx.lineTo(toCanvasX(cmd), toCanvasY(arr[i + 1]));
        i += 2;
      } else {
        i += 1;
      }
    }
    ctx.stroke();
  }

  // Draw silkscreen fills (layer 3 or 4)
  for (const f of pcbData.fills || []) {
    if (f.layer !== targetLayer || !Array.isArray(f.polygon)) continue;
    const arr = f.polygon;
    if (arr.includes('ARC')) {
      // Approximate circular fill by bounding box center & radius
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] === 'ARC') { i += 1; continue; }
        if (typeof arr[i] === 'number' && typeof arr[i + 1] === 'number') {
          minX = Math.min(minX, arr[i]); maxX = Math.max(maxX, arr[i]);
          minY = Math.min(minY, arr[i + 1]); maxY = Math.max(maxY, arr[i + 1]);
          i += 1;
        }
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const r = ((maxX - minX) / 2) * MIL_TO_MM * pxPerMm;
      ctx.beginPath();
      ctx.arc(toCanvasX(cx), toCanvasY(cy), Math.max(2, r), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Draw silkscreen strings (layer 3 or 4)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  for (const s of pcbData.strings || []) {
    if (s.layer !== targetLayer || !s.text) continue;
    const fontPx = Math.max(14, (s.size || 50) * MIL_TO_MM * pxPerMm * 1.1);
    const lines = String(s.text).split('\n');
    ctx.save();
    ctx.translate(toCanvasX(s.x), toCanvasY(s.y));
    ctx.rotate((-(s.rot || 0) * Math.PI) / 180);
    ctx.font = `600 ${fontPx}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    lines.forEach((line, idx) => {
      ctx.fillText(line, 0, idx * fontPx * 1.15);
    });
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Build the PCB board group (FR4 substrate, holes, copper traces, pads, silkscreen).
 */
export function buildBoardGroup(pcbData, bounds, boardColorHex = '#0a4c8c') {
  const group = new THREE.Group();
  group.name = 'pcb-board';

  const outlinePolys = (pcbData.polys || []).filter((p) => p.layer === 11 && Array.isArray(p.polygon));
  let mainShape = null;
  const holes = [];
  const addedHoleCircles = [];

  function addHoleCircle(cx, cy, rMil) {
    if (!isFinite(cx) || !isFinite(cy) || !isFinite(rMil) || rMil <= 5) return;
    const isDup = addedHoleCircles.some(
      (h) => Math.hypot(h.cx - cx, h.cy - cy) < 5 && Math.abs(h.r - rMil) < 15
    );
    if (isDup) return;
    addedHoleCircles.push({ cx, cy, r: rMil });
    const holePath = new THREE.Path();
    holePath.absarc(
      (cx - bounds.centerX) * MIL_TO_MM,
      (cy - bounds.centerY) * MIL_TO_MM,
      rMil * MIL_TO_MM,
      0,
      Math.PI * 2,
      false
    );
    holes.push(holePath);
  }

  for (const p of outlinePolys) {
    if (p.polygon[0] === 'CIRCLE') {
      addHoleCircle(p.polygon[1], p.polygon[2], p.polygon[3]);
    } else if (!mainShape) {
      mainShape = buildShapeFromPolygon(p.polygon, bounds.centerX, bounds.centerY, false);
    }
  }

  // Add cutouts & mounting holes from fills on layer 12 (MULTI)
  for (const f of pcbData.fills || []) {
    if (f.layer !== 12 || !Array.isArray(f.polygon)) continue;
    const arr = f.polygon;
    if (arr[0] === 'CIRCLE') {
      addHoleCircle(arr[1], arr[2], arr[3]);
      continue;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] === 'ARC') { i += 1; continue; }
      if (typeof arr[i] === 'number' && typeof arr[i + 1] === 'number') {
        minX = Math.min(minX, arr[i]); maxX = Math.max(maxX, arr[i]);
        minY = Math.min(minY, arr[i + 1]); maxY = Math.max(maxY, arr[i + 1]);
        i += 1;
      }
    }
    const rMil = (maxX - minX) / 2;
    if (rMil > 10) {
      addHoleCircle((minX + maxX) / 2, (minY + maxY) / 2, rMil);
    }
  }

  // Also punch large pad through-holes (e.g. corner mounting holes)
  for (const p of pcbData.pads || []) {
    if (Array.isArray(p.hole) && p.hole[0] === 'ROUND' && typeof p.hole[1] === 'number' && p.hole[1] >= 60) {
      addHoleCircle(p.x, p.y, p.hole[1] / 2);
    }
  }

  if (!mainShape) {
    mainShape = new THREE.Shape();
    const hw = bounds.widthMm / 2;
    const hh = bounds.heightMm / 2;
    mainShape.moveTo(-hw, -hh);
    mainShape.lineTo(hw, -hh);
    mainShape.lineTo(hw, hh);
    mainShape.lineTo(-hw, hh);
    mainShape.closePath();
  }

  for (const h of holes) {
    mainShape.holes.push(h);
  }

  const boardThickness = 1.6; // mm
  const extrudeGeo = new THREE.ExtrudeGeometry(mainShape, {
    depth: boardThickness,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 36,
  });
  extrudeGeo.rotateX(-Math.PI / 2);
  extrudeGeo.translate(0, -boardThickness, 0);

  const boardMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(boardColorHex),
    roughness: 0.42,
    metalness: 0.08,
  });
  const boardMesh = new THREE.Mesh(extrudeGeo, boardMat);
  boardMesh.name = 'board-substrate';
  boardMesh.receiveShadow = true;
  boardMesh.castShadow = true;
  group.add(boardMesh);

  // Copper traces (layer 1 = Top, layer 2 = Bottom)
  const traceTopMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(boardColorHex).lerp(new THREE.Color('#38bdf8'), 0.22),
    roughness: 0.25,
    metalness: 0.35,
  });

  for (const line of pcbData.lines || []) {
    const x1 = (line.sx - bounds.centerX) * MIL_TO_MM;
    const z1 = -(line.sy - bounds.centerY) * MIL_TO_MM;
    const x2 = (line.ex - bounds.centerX) * MIL_TO_MM;
    const z2 = -(line.ey - bounds.centerY) * MIL_TO_MM;
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.01) continue;
    const w = Math.max(0.15, (line.lw || 10) * MIL_TO_MM);
    const geo = new THREE.BoxGeometry(len + w * 0.6, 0.035, w);
    const mesh = new THREE.Mesh(geo, traceTopMat);
    mesh.position.set((x1 + x2) / 2, line.layer === 2 ? -boardThickness - 0.02 : 0.018, (z1 + z2) / 2);
    mesh.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    group.add(mesh);
  }

  // Pads (Gold ENIG finish)
  const padMat = new THREE.MeshStandardMaterial({
    color: '#d4a63a',
    roughness: 0.24,
    metalness: 0.85,
  });

  for (const p of pcbData.pads || []) {
    const px = (p.x - bounds.centerX) * MIL_TO_MM;
    const pz = -(p.y - bounds.centerY) * MIL_TO_MM;
    const padDef = p.pad || ['RECT', 40, 40];
    const shapeType = padDef[0];
    const padW = padDef[1] || 40;
    const padH = padDef[2] || padDef[1] || 40;

    // Skip rendering solid copper pad for pure NPTH mounting holes (hole covers the entire pad)
    if (
      Array.isArray(p.hole) &&
      p.hole[0] === 'ROUND' &&
      typeof p.hole[1] === 'number' &&
      p.hole[1] >= Math.min(padW, padH) * 0.92
    ) {
      continue;
    }

    const pw = Math.max(0.25, padW * MIL_TO_MM);
    const ph = Math.max(0.25, padH * MIL_TO_MM);

    let padGeo;
    if (shapeType === 'ELLIPSE' || shapeType === 'OVAL') {
      padGeo = new THREE.CylinderGeometry(pw / 2, pw / 2, 0.045, 20);
      if (Math.abs(pw - ph) > 0.05) {
        padGeo.scale(1, 1, ph / pw);
      }
    } else {
      padGeo = new THREE.BoxGeometry(pw, 0.045, ph);
    }

    const padMesh = new THREE.Mesh(padGeo, padMat);
    const isBottom = p.layer === 2;
    padMesh.position.set(px, isBottom ? -boardThickness - 0.025 : 0.024, pz);
    padMesh.rotation.y = ((p.rot || 0) * Math.PI) / 180;
    group.add(padMesh);
  }

  // Top silkscreen overlay plane
  const silkTex = createSilkscreenTexture(pcbData, bounds, 3);
  const silkGeo = new THREE.PlaneGeometry(bounds.widthMm, bounds.heightMm);
  silkGeo.rotateX(-Math.PI / 2);
  const silkMat = new THREE.MeshBasicMaterial({
    map: silkTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const silkMesh = new THREE.Mesh(silkGeo, silkMat);
  silkMesh.position.set(0, 0.048, 0);
  group.add(silkMesh);

  // Bottom silkscreen overlay plane (layer 4)
  const botSilkTex = createSilkscreenTexture(pcbData, bounds, 4);
  const botSilkGeo = new THREE.PlaneGeometry(bounds.widthMm, bounds.heightMm);
  botSilkGeo.rotateX(Math.PI / 2);
  botSilkGeo.scale(1, 1, -1);
  const botSilkMat = new THREE.MeshBasicMaterial({
    map: botSilkTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const botSilkMesh = new THREE.Mesh(botSilkGeo, botSilkMat);
  botSilkMesh.position.set(0, -boardThickness - 0.048, 0);
  group.add(botSilkMesh);

  return { group, boardMat, traceTopMat };
}

function createTopTextTexture(text, bgColor = '#1e293b', textColor = '#e2e8f0') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = textColor;
  ctx.font = 'bold 42px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text).slice(0, 8), 128, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build a procedural 3D component mesh group tailored to its EasyEDA footprint & pins.
 */
export function buildComponentMesh(comp, bounds) {
  const group = new THREE.Group();
  const cx = (comp.x - bounds.centerX) * MIL_TO_MM;
  const cz = -(comp.y - bounds.centerY) * MIL_TO_MM;
  const isBottom = comp.layer === 2;
  group.position.set(cx, isBottom ? -1.645 : 0.045, cz);
  group.rotation.order = 'YXZ';
  group.rotation.y = ((comp.rotation || 0) * Math.PI) / 180;
  if (isBottom) {
    group.rotation.x = Math.PI;
  }
  group.userData = { componentId: comp.id };

  const fp = (comp.footprint || '').toUpperCase();
  const name = (comp.name || comp.designator || '').toUpperCase();

  let spanX = 2.0;
  let spanZ = 1.4;
  if (comp.pins && comp.pins.length > 0) {
    const rad = (-(comp.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    let minLX = Infinity, maxLX = -Infinity, minLZ = Infinity, maxLZ = -Infinity;
    for (const pin of comp.pins) {
      const dx = (pin.x - comp.x) * MIL_TO_MM;
      const dz = -(pin.y - comp.y) * MIL_TO_MM;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      minLX = Math.min(minLX, lx);
      maxLX = Math.max(maxLX, lx);
      minLZ = Math.min(minLZ, lz);
      maxLZ = Math.max(maxLZ, lz);
    }
    spanX = Math.max(1.0, maxLX - minLX + 0.4);
    spanZ = Math.max(0.8, maxLZ - minLZ + 0.4);
  }

  const metalMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.25, metalness: 0.88 });
  const epoxyMat = new THREE.MeshStandardMaterial({ color: '#1e222a', roughness: 0.52, metalness: 0.08 });
  const nylonMat = new THREE.MeshStandardMaterial({ color: '#dcd7c9', roughness: 0.48, metalness: 0.02 });

  const addPart = (mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.componentId = comp.id;
    group.add(mesh);
  };

  if (fp.includes('CAP-SMD_BD8.0') || name.includes('220UF')) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(8.3, 0.8, 8.3), epoxyMat);
    base.position.y = 0.4;
    addPart(base);

    const canMat = new THREE.MeshStandardMaterial({ color: '#cfd4dc', roughness: 0.22, metalness: 0.85 });
    const can = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 4.0, 9.2, 32), canMat);
    can.position.y = 5.0;
    addPart(can);

    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(4.02, 4.02, 0.12, 32, 1, false, -Math.PI * 0.35, Math.PI * 0.7),
      epoxyMat
    );
    stripe.position.y = 9.58;
    addPart(stripe);
  } else if (fp.includes('IND-SMD') || name.includes('3.3UH') || name.includes('4.7UH')) {
    const dimMatch = fp.match(/L(\d+(?:\.\d+)?)-W(\d+(?:\.\d+)?)/);
    const w = dimMatch ? parseFloat(dimMatch[1]) : Math.max(7.0, spanX);
    const d = dimMatch ? parseFloat(dimMatch[2]) : Math.max(7.0, spanZ);
    const h = w > 12 ? 6.5 : 4.2;
    const indMatch = (comp.name || '').match(/(\d+)(?:\.(\d+))?\s*uH/i);
    const indLabel = indMatch
      ? (indMatch[2] ? `${indMatch[1]}R${indMatch[2]}` : `${indMatch[1]}R0`)
      : 'IND';
    const topTex = createTopTextTexture(indLabel, '#2a2f38', '#cbd5e1');
    const bodyMats = [
      new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.65, metalness: 0.15 }),
      new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.65, metalness: 0.15 }),
      new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.6, metalness: 0.1 }),
      new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.65, metalness: 0.15 }),
      new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.65, metalness: 0.15 }),
      new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.65, metalness: 0.15 }),
    ];
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMats);
    body.position.y = h / 2;
    addPart(body);

    const padW = Math.min(1.8, w * 0.15);
    const padD = d * 0.45;
    const padL = new THREE.Mesh(new THREE.BoxGeometry(padW, h * 0.4, padD), metalMat);
    padL.position.set(-w / 2 - 0.1, h * 0.2, 0);
    addPart(padL);
    const padR = new THREE.Mesh(new THREE.BoxGeometry(padW, h * 0.4, padD), metalMat);
    padR.position.set(w / 2 + 0.1, h * 0.2, 0);
    addPart(padR);
  } else if (fp.startsWith('CONN-SMD')) {
    const is2P = fp.includes('2P') || fp.includes('2PLT');
    const is4P = fp.includes('04P');
    const is5P = fp.includes('05P');
    const pinCount = is2P ? 2 : is4P ? 4 : is5P ? 5 : 2;
    const pitch = fp.includes('3.96') ? 3.96 : fp.includes('2.54') ? 2.54 : 2.0;

    const w = Math.max(spanX * 0.92, pinCount * pitch + 2.8);
    const d = Math.max(spanZ * 0.78, 5.2);
    const h = fp.includes('3.96') ? 7.6 : fp.includes('2.54') ? 6.4 : 4.8;

    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), nylonMat);
    base.position.y = 0.55;
    addPart(base);

    const wallBack = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.9), nylonMat);
    wallBack.position.set(0, h / 2, -d / 2 + 0.45);
    addPart(wallBack);

    const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.85, h, d), nylonMat);
    wallL.position.set(-w / 2 + 0.42, h / 2, 0);
    addPart(wallL);

    const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.85, h, d), nylonMat);
    wallR.position.set(w / 2 - 0.42, h / 2, 0);
    addPart(wallR);

    const wallFront = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.45, 0.7), nylonMat);
    wallFront.position.set(0, h * 0.225, d / 2 - 0.35);
    addPart(wallFront);

    for (let i = 0; i < pinCount; i++) {
      const px = (i - (pinCount - 1) / 2) * pitch;
      const pinMesh = new THREE.Mesh(new THREE.BoxGeometry(0.55, h * 0.72, 0.55), metalMat);
      pinMesh.position.set(px, h * 0.42, 0);
      addPart(pinMesh);
    }
  } else if (fp.startsWith('SOP-16')) {
    const bodyW = 9.9;
    const bodyD = 3.9;
    const bodyH = 1.45;
    const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), epoxyMat);
    body.position.y = bodyH / 2 + 0.15;
    addPart(body);

    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.08, 16), metalMat);
    dot.position.set(-bodyW / 2 + 0.9, bodyH + 0.16, bodyD / 2 - 0.7);
    addPart(dot);

    for (let i = 0; i < 8; i++) {
      const px = -bodyW / 2 + 0.55 + i * 1.27;
      const legT = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 1.2), metalMat);
      legT.position.set(px, 0.14, -bodyD / 2 - 0.5);
      addPart(legT);
      const legB = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 1.2), metalMat);
      legB.position.set(px, 0.14, bodyD / 2 + 0.5);
      addPart(legB);
    }
  } else if (fp.startsWith('TO-252') || fp.startsWith('TO-277')) {
    const w = Math.max(5.2, spanX * 0.75);
    const d = Math.max(4.5, spanZ * 0.65);
    const h = 2.1;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), epoxyMat);
    body.position.y = h / 2;
    addPart(body);

    const tab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.5, d * 0.45), metalMat);
    tab.position.set(0, 0.25, -d * 0.55);
    addPart(tab);

    const lead1 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.35, 1.6), metalMat);
    lead1.position.set(-w * 0.28, 0.18, d * 0.55);
    addPart(lead1);
    const lead2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.35, 1.6), metalMat);
    lead2.position.set(w * 0.28, 0.18, d * 0.55);
    addPart(lead2);
  } else if (fp.includes('SOT-23') || fp.includes('TSOT-23')) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.0, 1.5), epoxyMat);
    body.position.y = 0.55;
    addPart(body);
    const count = fp.includes('6') ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const px = count === 2 ? (i === 0 ? -0.95 : 0.95) : (i - 1) * 0.95;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.6), metalMat);
      leg.position.set(px, 0.11, 0.95);
      addPart(leg);
    }
    const topLeg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.22, 0.6), metalMat);
    topLeg.position.set(0, 0.11, -0.95);
    addPart(topLeg);
  } else if (fp.startsWith('SOD-123')) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.05, 1.55), epoxyMat);
    body.position.y = 0.55;
    addPart(body);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.08, 1.57), metalMat);
    band.position.set(-0.75, 0.55, 0);
    addPart(band);
    const capL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.9), metalMat);
    capL.position.set(-1.5, 0.18, 0);
    addPart(capL);
    const capR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.9), metalMat);
    capR.position.set(1.5, 0.18, 0);
    addPart(capR);
  } else if (fp.includes('QFN') || fp.includes('DFN') || fp.includes('SON')) {
    const dimMatch = fp.match(/L(\d+(?:\.\d+)?)-W(\d+(?:\.\d+)?)/);
    const w = dimMatch ? parseFloat(dimMatch[1]) : Math.max(3.0, spanX * 0.85);
    const d = dimMatch ? parseFloat(dimMatch[2]) : Math.max(3.0, spanZ * 0.85);
    const h = 0.85;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), epoxyMat);
    body.position.y = h / 2 + 0.05;
    addPart(body);

    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 16), metalMat);
    dot.position.set(-w / 2 + 0.65, h + 0.06, d / 2 - 0.65);
    addPart(dot);
  } else if (fp.startsWith('SOP-8') || fp.startsWith('ESOP-8')) {
    const bodyW = 4.9;
    const bodyD = 3.9;
    const bodyH = 1.45;
    const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), epoxyMat);
    body.position.y = bodyH / 2 + 0.15;
    addPart(body);

    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 16), metalMat);
    dot.position.set(-bodyW / 2 + 0.8, bodyH + 0.16, bodyD / 2 - 0.7);
    addPart(dot);

    for (let i = 0; i < 4; i++) {
      const px = -bodyW / 2 + 0.55 + i * 1.27;
      const legT = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 1.2), metalMat);
      legT.position.set(px, 0.14, -bodyD / 2 - 0.5);
      addPart(legT);
      const legB = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 1.2), metalMat);
      legB.position.set(px, 0.14, bodyD / 2 + 0.5);
      addPart(legB);
    }
  } else if (fp.startsWith('C0') || fp.startsWith('C1')) {
    let l = 1.6, w = 0.85, h = 0.8;
    if (fp.includes('1210')) { l = 3.2; w = 2.5; h = 1.4; }
    else if (fp.includes('1206')) { l = 3.2; w = 1.6; h = 1.2; }
    else if (fp.includes('0805')) { l = 2.0; w = 1.25; h = 1.0; }
    const ceramicMat = new THREE.MeshStandardMaterial({ color: '#b8864b', roughness: 0.38, metalness: 0.08 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(l * 0.72, h, w), ceramicMat);
    body.position.y = h / 2;
    addPart(body);
    const capL = new THREE.Mesh(new THREE.BoxGeometry(l * 0.2, h * 1.02, w * 1.02), metalMat);
    capL.position.set(-l * 0.42, h / 2, 0);
    addPart(capL);
    const capR = new THREE.Mesh(new THREE.BoxGeometry(l * 0.2, h * 1.02, w * 1.02), metalMat);
    capR.position.set(l * 0.42, h / 2, 0);
    addPart(capR);
  } else {
    let l = 1.6, w = 0.85, h = 0.5;
    if (fp.includes('2512')) { l = 6.3; w = 3.2; h = 0.8; }
    else if (fp.includes('1206')) { l = 3.1; w = 1.6; h = 0.6; }

    const topTex = createTopTextTexture(comp.name || comp.designator || 'R', '#111827', '#f8fafc');
    const bodyMats = [
      epoxyMat, epoxyMat,
      new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.45, metalness: 0.1 }),
      epoxyMat, epoxyMat, epoxyMat,
    ];
    const body = new THREE.Mesh(new THREE.BoxGeometry(l * 0.74, h, w), bodyMats);
    body.position.y = h / 2;
    addPart(body);
    const capL = new THREE.Mesh(new THREE.BoxGeometry(l * 0.18, h * 1.04, w * 1.02), metalMat);
    capL.position.set(-l * 0.42, h / 2, 0);
    addPart(capL);
    const capR = new THREE.Mesh(new THREE.BoxGeometry(l * 0.18, h * 1.04, w * 1.02), metalMat);
    capR.position.set(l * 0.42, h / 2, 0);
    addPart(capR);
  }

  return group;
}
