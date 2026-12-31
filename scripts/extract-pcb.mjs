import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const OUT_DATA_PATH = path.resolve(ROOT_DIR, getArg('--out', 'src/data/pcb-data.json'));
const OVERRIDE_PROJECT_NAME = getArg('--name', '');
const IMG_DIR = path.join(ROOT_DIR, 'public', 'lcsc-images');

async function findBridgePort() {
  for (let port = 49620; port <= 49629; port++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) {
        const data = await res.json();
        if (data.service === 'easyeda-bridge') {
          return port;
        }
      }
    } catch {
      // ignore
    }
  }
  throw new Error('未找到运行中的 EasyEDA Bridge 服务 (端口 49620-49629)');
}

async function execEda(port, code) {
  const res = await fetch(`http://127.0.0.1:${port}/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  const data = await res.json();
  if (!data.success) {
    throw new Error(`EDA 执行失败: ${data.error}`);
  }
  return data.result;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Accept': 'application/json',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  return await res.json();
}

async function downloadImage(url, destPath) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);
    return true;
  } catch {
    return false;
  }
}

const ORDER_LCSC_OVERRIDE = {
  'R2512|0.02': { code: 'C46961755', qty: '5个', spec: '20mΩ 3W 2512 ±1% 编带' },
  'TSOT-23-6_L2.9-W1.6-P0.95-LS2.8-BR|': { code: 'C2988400', qty: '5个', spec: '高端电流检测降压LED恒流驱动器 编带' },
  'C0603|100NF': { code: 'C1591', qty: '100个', spec: '100nF ±10% 50V 编带' },
  'C0805|10UF': { code: 'C15850', qty: '20个', spec: '10uF ±10% 25V 编带' },
  'R0603|100K': { code: 'C25803', qty: '100个', spec: '厚膜电阻 100kΩ ±1% 100mW 编带' },
  'R0603|20K': { code: 'C4184', qty: '100个', spec: '厚膜电阻 20kΩ ±1% 100mW 编带' },
  'R0603|10K': { code: 'C25804', qty: '100个', spec: '厚膜电阻 10kΩ ±1% 100mW 编带' },
  'R0603|1K': { code: 'C21190', qty: '100个', spec: '厚膜电阻 1kΩ ±1% 100mW 编带' },
  'R0603|0': { code: 'C2906974', qty: '100个', spec: '厚膜电阻 0Ω ±1% 100mW 编带' },
  'R1206|0': { code: 'C2907406', qty: '100个', spec: '厚膜电阻 0Ω ±5% 250mW 编带' },
  'R1206|10K': { code: 'C17902', qty: '100个', spec: '厚膜电阻 10kΩ ±1% 250mW 编带' },
};

const ORDER_QTY_BY_CODE = {
  C46961755: { qty: '5个', spec: '20mΩ 3W 2512 ±1% 编带' },
  C46961760: { qty: '5个', spec: '100mΩ 3W 2512 ±1% 编带' },
  C2988400: { qty: '5个', spec: '高端电流检测降压LED恒流驱动器 编带' },
  C5449127: { qty: '5个', spec: '电压:45V 电流:20A 编带' },
  C2829466: { qty: '10个', spec: '5V 100mA 40V 编带' },
  C4747976: { qty: '10个', spec: '220uF ±20% 35V 编带' },
  C2901876: { qty: '3个', spec: '8051单片机 管装' },
  C108901: { qty: '5个', spec: '1个N沟道 耐压:30V 电流:80A 编带' },
  C2892547: { qty: '20个', spec: '10kΩ 3950K 100mW 编带' },
  C7420318: { qty: '50个', spec: '100V 150mA 编带' },
  C149539: { qty: '5个', spec: '3.3uH ±20% 18A 编带' },
};

async function resolveLcscCode(comp) {
  const fpKey = `${(comp.footprint || '').trim().toUpperCase()}|${(comp.name || '').trim().toUpperCase()}`;
  if (ORDER_LCSC_OVERRIDE[fpKey]) {
    return ORDER_LCSC_OVERRIDE[fpKey].code;
  }
  if (comp.supplierId && /^C\d+$/i.test(comp.supplierId.trim())) {
    return comp.supplierId.trim().toUpperCase();
  }
  const query = comp.manufacturerId || comp.name;
  if (!query || ['100nF', '10uf', '10K', '10k', '1k', '0', '20k', '100k'].includes(query.trim())) {
    return null;
  }
  try {
    const searchRes = await fetchJson(`https://jlcsearch.tscircuit.com/api/search?q=${encodeURIComponent(query)}`);
    const first = searchRes?.components?.[0];
    if (first?.lcsc) {
      return `C${first.lcsc}`;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function fetchLcscDetail(lcscCode) {
  try {
    const json = await fetchJson(`https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=${encodeURIComponent(lcscCode)}`);
    if (!json || json.code !== 200 || !json.result) return null;
    const r = json.result;

    const localImages = [];
    const remoteImages = Array.isArray(r.productImages) ? r.productImages.slice(0, 4) : [];
    for (let i = 0; i < remoteImages.length; i++) {
      const imgUrl = remoteImages[i];
      const ext = path.extname(new URL(imgUrl).pathname) || '.jpg';
      const fileName = `${lcscCode}_${i}${ext}`;
      const destPath = path.join(IMG_DIR, fileName);
      if (!fs.existsSync(destPath)) {
        const ok = await downloadImage(imgUrl, destPath);
        if (ok) {
          localImages.push(`/lcsc-images/${fileName}`);
        } else {
          localImages.push(imgUrl);
        }
      } else {
        localImages.push(`/lcsc-images/${fileName}`);
      }
    }

    const params = Array.isArray(r.paramVOList)
      ? r.paramVOList.map((p) => ({
          name: p.paramName || p.paramNameEn,
          nameEn: p.paramNameEn,
          value: p.paramValue || p.paramValueEn,
          isMain: Boolean(p.isMain),
        }))
      : [];

    const priceTiers = Array.isArray(r.productPriceList)
      ? r.productPriceList.slice(0, 4).map((p) => ({
          qty: p.ladder,
          price: p.currencyPrice ?? p.productPrice,
          symbol: p.currencySymbol || '$',
        }))
      : [];

    return {
      productCode: r.productCode,
      productId: r.productId,
      productModel: r.productModel,
      brandName: r.brandNameEn,
      catalogName: r.catalogName,
      encapStandard: r.encapStandard,
      stockNumber: r.stockNumber,
      pdfUrl: r.pdfUrl || null,
      lcscUrl: r.productId ? `https://item.szlcsc.com/${r.productId}.html` : `https://so.szlcsc.com/global.html?k=${r.productCode}`,
      images: localImages,
      remoteImages,
      params,
      priceTiers,
    };
  } catch (err) {
    console.warn(`获取 ${lcscCode} 详情失败:`, err.message);
    return null;
  }
}

async function main() {
  fs.mkdirSync(path.dirname(OUT_DATA_PATH), { recursive: true });
  fs.mkdirSync(IMG_DIR, { recursive: true });

  const port = await findBridgePort();
  console.log(`已连接 EasyEDA Bridge (端口 ${port})`);

  const pcbRaw = await execEda(
    port,
    `
    const proj = await eda.dmt_Project.getCurrentProjectInfo();
    let doc = await eda.dmt_SelectControl.getCurrentDocumentInfo();
    if (doc?.documentType !== 3) {
      const boards = await eda.dmt_Board.getAllBoardsInfo();
      const target = boards?.find(b => doc?.uuid?.includes(b.pcb?.uuid)) || boards?.[0];
      if (target?.pcb?.uuid) {
        await eda.dmt_EditorControl.openDocument(target.pcb.uuid);
        doc = await eda.dmt_SelectControl.getCurrentDocumentInfo();
      }
    }

    const comps = await eda.pcb_PrimitiveComponent.getAll() || [];
    const components = [];
    for (const c of comps) {
      const pins = (await c.getAllPins()) || [];
      const rawName = c.getState_Name() || '';
      const other = c.getState_OtherProperty() || {};
      const resolvedName = (!rawName || rawName.startsWith('='))
        ? (other.Value || other['LCSC Part Name'] || c.getState_ManufacturerId() || rawName)
        : rawName;
      components.push({
        id: c.getState_PrimitiveId(),
        designator: c.getState_Designator() || '',
        name: resolvedName,
        footprint: c.getState_Footprint()?.name || other?.Footprint || '',
        x: c.getState_X(),
        y: c.getState_Y(),
        rotation: c.getState_Rotation() || 0,
        layer: c.getState_Layer(),
        manufacturer: c.getState_Manufacturer() || '',
        manufacturerId: c.getState_ManufacturerId() || '',
        supplier: typeof c.getState_Supplier === 'function' ? (c.getState_Supplier() || '') : '',
        supplierId: typeof c.getState_SupplierId === 'function' ? (c.getState_SupplierId() || '') : '',
        other,
        pins: pins.map(p => ({
          id: p.getState_PrimitiveId(),
          num: p.getState_PadNumber(),
          x: p.getState_X(),
          y: p.getState_Y(),
          rot: p.getState_Rotation() || 0,
          pad: p.getState_Pad(),
          hole: p.getState_Hole(),
          net: p.getState_Net() || '',
          layer: p.getState_Layer(),
        }))
      });
    }

    const pads = (await eda.pcb_PrimitivePad.getAll() || []).map(p => ({
      id: p.getState_PrimitiveId(),
      num: p.getState_PadNumber(),
      x: p.getState_X(),
      y: p.getState_Y(),
      rot: p.getState_Rotation() || 0,
      layer: p.getState_Layer(),
      pad: p.getState_Pad(),
      hole: p.getState_Hole(),
      net: p.getState_Net() || '',
    }));

    const lines = (await eda.pcb_PrimitiveLine.getAll() || []).map(l => ({
      sx: l.getState_StartX(),
      sy: l.getState_StartY(),
      ex: l.getState_EndX(),
      ey: l.getState_EndY(),
      lw: l.getState_LineWidth() || 10,
      layer: l.getState_Layer(),
      net: l.getState_Net() || '',
    }));

    const arcs = (await eda.pcb_PrimitiveArc.getAll() || []).map(a => ({
      sx: a.getState_StartX ? a.getState_StartX() : 0,
      sy: a.getState_StartY ? a.getState_StartY() : 0,
      ex: a.getState_EndX ? a.getState_EndX() : 0,
      ey: a.getState_EndY ? a.getState_EndY() : 0,
      cx: a.getState_CenterX ? a.getState_CenterX() : 0,
      cy: a.getState_CenterY ? a.getState_CenterY() : 0,
      lw: a.getState_LineWidth ? a.getState_LineWidth() : 10,
      layer: a.getState_Layer(),
    }));

    const polys = (await eda.pcb_PrimitivePolyline.getAll() || []).map(p => ({
      layer: p.getState_Layer(),
      lw: p.getState_LineWidth ? p.getState_LineWidth() : 8,
      polygon: p.getState_Polygon ? p.getState_Polygon()?.polygon : null,
    }));

    const strings = (await eda.pcb_PrimitiveString.getAll() || []).map(s => ({
      text: s.getState_Text(),
      x: s.getState_X(),
      y: s.getState_Y(),
      layer: s.getState_Layer(),
      size: s.getState_FontSize ? s.getState_FontSize() : 50,
      rot: s.getState_Rotation() || 0,
    }));

    const fills = (await eda.pcb_PrimitiveFill.getAll() || []).map(f => ({
      layer: f.getState_Layer(),
      polygon: f.getState_ComplexPolygon ? f.getState_ComplexPolygon()?.polygon : null,
    }));

    return {
      projectName: proj?.friendlyName || proj?.name || 'EasyEDA PCB',
      documentUuid: doc?.uuid || '',
      components,
      pads,
      lines,
      arcs,
      polys,
      fills,
      strings,
    };
    `
  );

  console.log(`提取成功: ${pcbRaw.components.length} 个元器件, ${pcbRaw.pads.length} 个焊盘, ${pcbRaw.lines.length} 条走线`);
  if (OVERRIDE_PROJECT_NAME) {
    pcbRaw.projectName = OVERRIDE_PROJECT_NAME;
  }
  if (pcbRaw.components.length === 0) {
    throw new Error('当前打开的 EasyEDA 文档没有元器件，请先打开目标 PCB 文档后再运行同步！');
  }

  // Enrich with LCSC details (deduplicated by LCSC code)
  const lcscCache = new Map();
  for (const comp of pcbRaw.components) {
    const code = await resolveLcscCode(comp);
    if (code) {
      comp.resolvedLcscCode = code;
      if (!lcscCache.has(code)) {
        console.log(`正在获取立创商城数据: ${code} (${comp.name || comp.designator})...`);
        const detail = await fetchLcscDetail(code);
        lcscCache.set(code, detail);
      }
      comp.lcscDetail = lcscCache.get(code);
      if (ORDER_QTY_BY_CODE[code]) {
        comp.orderInfo = ORDER_QTY_BY_CODE[code];
      } else {
        const fpKey = `${(comp.footprint || '').trim().toUpperCase()}|${(comp.name || '').trim().toUpperCase()}`;
        if (ORDER_LCSC_OVERRIDE[fpKey]) {
          comp.orderInfo = { qty: ORDER_LCSC_OVERRIDE[fpKey].qty, spec: ORDER_LCSC_OVERRIDE[fpKey].spec };
        }
      }
    } else {
      comp.resolvedLcscCode = null;
      comp.lcscDetail = null;
    }
  }

  fs.writeFileSync(OUT_DATA_PATH, JSON.stringify(pcbRaw, null, 2), 'utf-8');
  console.log(`已保存完整 PCB + 立创商城数据至: ${OUT_DATA_PATH}`);
}

// 仅在直接运行本脚本时执行同步（被其他脚本 import 复用 fetchLcscDetail 时不执行）
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
