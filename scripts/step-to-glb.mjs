import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import occtimportjs from 'occt-import-js';
import { Document, NodeIO } from '@gltf-transform/core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const TARGETS = [
  {
    id: 'qingge',
    stepPath: path.join(ROOT_DIR, 'other/庆哥方案/庆哥方案.step'),
    glbPath: path.join(ROOT_DIR, 'public/models/qingge.glb'),
  },
  {
    id: '80w-claude',
    stepPath: path.join(ROOT_DIR, 'other/80w 驱动 claude/80w 驱动 claude.step'),
    glbPath: path.join(ROOT_DIR, 'public/models/80w-claude.glb'),
  },
];

function inferComponentMaterialProps(nodeName, meshColor) {
  if (Array.isArray(meshColor) && meshColor.length >= 3) {
    const [r, g, b] = meshColor;
    // EasyEDA often exports [1, 1, 1] as untextured default; keep non-white explicit colors
    if (!(r > 0.98 && g > 0.98 && b > 0.98)) {
      return { baseColor: [r, g, b, 1], roughness: 0.45, metallic: 0.1 };
    }
  }

  const upper = (nodeName || '').toUpperCase();
  const des = upper.split('~')[0] || '';

  if (upper.includes('BOARD')) {
    return { baseColor: [0.02, 0.22, 0.48, 1], roughness: 0.42, metallic: 0.08 };
  }
  if (upper.includes('CONN') || upper.includes('HDR') || des.startsWith('CN') || des.startsWith('J')) {
    return { baseColor: [0.85, 0.83, 0.77, 1], roughness: 0.48, metallic: 0.05 };
  }
  if (upper.includes('CAP-SMD_BD') || upper.includes('CAP-TH_BD')) {
    return { baseColor: [0.78, 0.8, 0.84, 1], roughness: 0.25, metallic: 0.82 };
  }
  if (des.startsWith('C') && (upper.includes('C0') || upper.includes('C1'))) {
    return { baseColor: [0.72, 0.52, 0.29, 1], roughness: 0.38, metallic: 0.08 };
  }
  if (des.startsWith('L') || upper.includes('IND-')) {
    return { baseColor: [0.18, 0.2, 0.24, 1], roughness: 0.62, metallic: 0.15 };
  }
  if (des.startsWith('R')) {
    return { baseColor: [0.11, 0.13, 0.17, 1], roughness: 0.48, metallic: 0.12 };
  }
  if (des.startsWith('U') || des.startsWith('Q') || des.startsWith('D')) {
    return { baseColor: [0.12, 0.14, 0.17, 1], roughness: 0.5, metallic: 0.1 };
  }
  return { baseColor: [0.65, 0.68, 0.72, 1], roughness: 0.4, metallic: 0.35 };
}

async function convertStepToGlb(occt, stepPath, glbPath) {
  if (!fs.existsSync(stepPath)) {
    console.warn(`跳过不存在的文件: ${stepPath}`);
    return;
  }

  console.log(`正在解析 STEP: ${path.relative(ROOT_DIR, stepPath)} ...`);
  const fileContent = fs.readFileSync(stepPath);
  const result = occt.ReadStepFile(fileContent, {
    linearUnit: 'millimeter',
    linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: 0.0025,
    angularDeflection: 0.5,
  });

  if (!result.success) {
    throw new Error(`STEP 解析失败: ${stepPath}`);
  }

  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('Scene');
  const rootGroup = doc.createNode('PCB_Root');
  scene.addChild(rootGroup);

  const matCache = new Map();
  function getMaterial(props) {
    const key = `${props.baseColor.map((v) => v.toFixed(2)).join(',')}_${props.roughness}_${props.metallic}`;
    if (!matCache.has(key)) {
      const mat = doc
        .createMaterial(key)
        .setBaseColorFactor(props.baseColor)
        .setRoughnessFactor(props.roughness)
        .setMetallicFactor(props.metallic);
      matCache.set(key, mat);
    }
    return matCache.get(key);
  }

  let meshCount = 0;

  function processTreeNode(treeNode, parentGltfNode, inheritedLabel) {
    const rawName = treeNode.name || '';
    const isBoard = rawName.startsWith('Board~');
    const designator = isBoard ? '__BOARD__' : (rawName.split('~')[0] || inheritedLabel || '');

    let gltfNode = parentGltfNode;
    if (rawName && (isBoard || (designator && !rawName.startsWith('EasyEDA')))) {
      gltfNode = doc.createNode(designator);
      parentGltfNode.addChild(gltfNode);
    }

    if (Array.isArray(treeNode.meshes) && treeNode.meshes.length > 0) {
      const mesh = doc.createMesh(designator || 'Mesh');
      for (const meshIdx of treeNode.meshes) {
        const src = result.meshes[meshIdx];
        if (!src || !src.attributes?.position?.array?.length) continue;

        const posArr = new Float32Array(src.attributes.position.array);
        const normArr = src.attributes.normal?.array
          ? new Float32Array(src.attributes.normal.array)
          : null;
        const idxArr = src.index?.array ? new Uint32Array(src.index.array) : null;

        const posAcc = doc.createAccessor().setType('VEC3').setArray(posArr).setBuffer(buffer);
        const prim = doc.createPrimitive().setAttribute('POSITION', posAcc);

        if (normArr && normArr.length === posArr.length) {
          const normAcc = doc.createAccessor().setType('VEC3').setArray(normArr).setBuffer(buffer);
          prim.setAttribute('NORMAL', normAcc);
        }
        if (idxArr && idxArr.length > 0) {
          const idxAcc = doc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buffer);
          prim.setIndices(idxAcc);
        }

        const matProps = inferComponentMaterialProps(rawName || inheritedLabel, src.color);
        prim.setMaterial(getMaterial(matProps));
        mesh.addPrimitive(prim);
        meshCount++;
      }
      if (mesh.listPrimitives().length > 0) {
        gltfNode.setMesh(mesh);
      }
    }

    for (const child of treeNode.children || []) {
      processTreeNode(child, gltfNode, rawName || inheritedLabel);
    }
  }

  processTreeNode(result.root, rootGroup, '');

  fs.mkdirSync(path.dirname(glbPath), { recursive: true });
  const io = new NodeIO();
  await io.write(glbPath, doc);
  const sizeMb = (fs.statSync(glbPath).size / 1024 / 1024).toFixed(2);
  console.log(`已生成 GLB: ${path.relative(ROOT_DIR, glbPath)} (${meshCount} 个网格, ${sizeMb} MB)`);
}

async function main() {
  const args = process.argv.slice(2);
  const stepIdx = args.indexOf('--step');
  const outIdx = args.indexOf('--out');
  const occt = await occtimportjs();
  if (stepIdx !== -1 && outIdx !== -1 && args[stepIdx + 1] && args[outIdx + 1]) {
    await convertStepToGlb(occt, path.resolve(args[stepIdx + 1]), path.resolve(args[outIdx + 1]));
    return;
  }
  for (const t of TARGETS) {
    await convertStepToGlb(occt, t.stepPath, t.glbPath);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
