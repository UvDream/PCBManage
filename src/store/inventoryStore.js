import { reactive, computed } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { SCHEMES } from '../data/schemes.js';

const LOCAL_FALLBACK_KEY = 'pcb_workbench_store_v1';

// Build lookup catalog of LCSC details from bundled schemes so imported items get images & params immediately
const lcscCatalogMap = new Map();
for (const scheme of SCHEMES) {
  for (const comp of scheme.data?.components || []) {
    const code = (comp.resolvedLcscCode || '').trim().toUpperCase();
    if (!code || !comp.lcscDetail) continue;
    if (!lcscCatalogMap.has(code)) {
      lcscCatalogMap.set(code, {
        lcscDetail: comp.lcscDetail,
        manufacturer: comp.manufacturer || comp.lcscDetail.brandName || '',
        manufacturerId: comp.manufacturerId || comp.lcscDetail.productModel || '',
        footprint: comp.footprint || comp.lcscDetail.encapStandard || '',
        spec: comp.orderInfo?.spec || comp.other?.['LCSC Part Name'] || comp.name || '',
      });
    }
  }
}

export function getLcscCatalogInfo(lcscCode) {
  if (!lcscCode) return null;
  return lcscCatalogMap.get(String(lcscCode).trim().toUpperCase()) || null;
}

const state = reactive({
  loaded: false,
  inventory: [],
  logs: [],
  importedOrders: [],
  boardInstances: [],
  // 安装演示中的元器件替换记录: { [schemeId]: { [componentId]: { lcscCode, lcscDetail, manufacturer, manufacturerId, fromCode, replacedAt } } }
  componentReplacements: {},
});

function isTauriEnv() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

let saveTimer = null;
async function persistStore() {
  const payload = JSON.stringify({
    inventory: state.inventory,
    logs: state.logs.slice(0, 200),
    importedOrders: state.importedOrders,
    boardInstances: state.boardInstances,
    componentReplacements: state.componentReplacements,
  });
  try {
    localStorage.setItem(LOCAL_FALLBACK_KEY, payload);
  } catch {
    // ignore quota error
  }
  if (isTauriEnv()) {
    try {
      await invoke('save_store', { data: payload });
    } catch (err) {
      console.warn('Tauri save_store failed:', err);
    }
  }
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    persistStore();
  }, 120);
}

export async function initInventoryStore() {
  if (state.loaded) return;
  let raw = '';
  if (isTauriEnv()) {
    try {
      raw = await invoke('load_store');
    } catch (err) {
      console.warn('Tauri load_store failed, fallback to localStorage:', err);
    }
  }
  if (!raw || raw === '{}') {
    raw = localStorage.getItem(LOCAL_FALLBACK_KEY) || '{}';
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.inventory)) state.inventory = parsed.inventory;
    if (Array.isArray(parsed.logs)) state.logs = parsed.logs;
    if (Array.isArray(parsed.importedOrders)) state.importedOrders = parsed.importedOrders;
    if (Array.isArray(parsed.boardInstances)) state.boardInstances = parsed.boardInstances;
    if (parsed.componentReplacements && typeof parsed.componentReplacements === 'object') {
      state.componentReplacements = parsed.componentReplacements;
    }
  } catch {
    // ignore parse error
  }

  // Ensure every scheme has at least one board instance (#1) and migrate legacy solderedIds
  let migrated = false;
  for (const item of state.inventory) {
    if (!item.source && Array.isArray(item.orders) && item.orders.length > 0) {
      item.source = '立创商城';
      migrated = true;
    }
  }
  for (const scheme of SCHEMES) {
    const existing = state.boardInstances.filter((b) => b.schemeId === scheme.id);
    if (existing.length === 0) {
      let legacyIds = [];
      try {
        const legacyKey = scheme.id === 'qingge' ? 'pcb_soldered_ids_v1' : `pcb_soldered_ids_v1_${scheme.id}`;
        const rawLegacy = JSON.parse(localStorage.getItem(legacyKey) || '[]');
        if (Array.isArray(rawLegacy)) legacyIds = rawLegacy;
      } catch {
        // ignore
      }
      state.boardInstances.push({
        id: `${scheme.id}_board_1`,
        schemeId: scheme.id,
        label: '#1',
        status: 'in_progress',
        solderedIds: legacyIds,
        createdAt: new Date().toISOString(),
        completedAt: null,
      });
      migrated = true;
    }
  }
  state.loaded = true;
  if (migrated) scheduleSave();
  // Enrich any inventory items missing images/params in the background
  enrichMissingInventoryDetails();
}

function addLog(entry) {
  state.logs.unshift({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    time: new Date().toISOString(),
    ...entry,
  });
  if (state.logs.length > 200) state.logs.length = 200;
}

function enrichFromCatalog(item) {
  const cat = getLcscCatalogInfo(item.lcscCode);
  if (!cat) return item;
  const d = cat.lcscDetail;
  return {
    ...item,
    category: item.category || d.catalogName || '',
    brand: item.brand || d.brandName || cat.manufacturer || '',
    model: item.model || d.productModel || cat.manufacturerId || '',
    footprint: item.footprint || d.encapStandard || cat.footprint || '',
    images: item.images?.length ? item.images : d.images || [],
    params: item.params?.length ? item.params : d.params || [],
    lcscUrl: item.lcscUrl || d.lcscUrl || '',
    pdfUrl: item.pdfUrl || d.pdfUrl || '',
  };
}

async function checkLocalLcscImages(code) {
  if (typeof window === 'undefined' || !code) return [];
  const found = [];
  for (let i = 0; i < 3; i++) {
    const url = `/lcsc-images/${code}_${i}.jpg`;
    try {
      const res = await fetch(url, { method: 'HEAD' });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.startsWith('image/')) {
        found.push(url);
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  return found;
}

async function searchLcscCodeByModel(model, footprint = '') {
  const query = (model || '').trim();
  if (!query) return '';
  try {
    let json = null;
    if (isTauriEnv()) {
      const raw = await invoke('search_lcsc_by_keyword', { keyword: query });
      json = JSON.parse(raw);
    } else {
      const res = await fetch(`https://jlcsearch.tscircuit.com/api/search?q=${encodeURIComponent(query)}`);
      if (res.ok) json = await res.json();
    }
    const list = json?.components;
    if (!Array.isArray(list) || list.length === 0) return '';
    const fpUpper = (footprint || '').trim().toUpperCase();
    const matched =
      (fpUpper && list.find((c) => (c.package || '').toUpperCase().includes(fpUpper))) ||
      list.find((c) => (c.mfr || '').toUpperCase() === query.toUpperCase()) ||
      list[0];
    return matched?.lcsc ? `C${matched.lcsc}` : '';
  } catch (err) {
    console.warn(`按型号搜索 ${query} 失败:`, err);
    return '';
  }
}

export function extractLcscCodeFromInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return { code: '', productId: '' };

  if (/^C\d+$/i.test(raw)) {
    return { code: raw.toUpperCase(), productId: '' };
  }

  const queryMatch = raw.match(/[?&](?:productCode|lcscCode|lcsc|code|k)=(C\d{2,})/i);
  if (queryMatch) {
    return { code: queryMatch[1].toUpperCase(), productId: '' };
  }

  const pathMatch = raw.match(/(?:_|\/|-)(C\d{3,})(?:\.html|[/?#]|$)/i);
  if (pathMatch) {
    return { code: pathMatch[1].toUpperCase(), productId: '' };
  }

  const itemMatch = raw.match(/szlcsc\.com\/(?:product\/)?(\d+)\.html/i);
  if (itemMatch) {
    return { code: '', productId: itemMatch[1] };
  }

  const tokenMatch = raw.match(/\b(C\d{3,})\b/i);
  if (tokenMatch) {
    return { code: tokenMatch[1].toUpperCase(), productId: '' };
  }

  return { code: '', productId: '' };
}

export async function fetchLcscProductByInput(input) {
  const rawInput = String(input || '').trim();
  let { code, productId } = extractLcscCodeFromInput(rawInput);
  if (!code && productId) {
    throw new Error(
      `该链接只含立创数字 ID（${productId}），公开接口无法通过数字 ID 反查 C 编号；请直接复制页面上的「C 编号」（如 C1591）或「元件型号」粘贴到此输入框`
    );
  }
  if (!code && rawInput && !/^https?:\/\//i.test(rawInput)) {
    const foundCode = await searchLcscCodeByModel(rawInput);
    if (foundCode) {
      code = foundCode;
    }
  }
  if (!code) {
    throw new Error('未能识别出立创商品编号（请粘贴含 C 编号的链接、C 编号如 C1591，或元件型号）');
  }

  let data = null;

  const cat = getLcscCatalogInfo(code);
  if (cat?.lcscDetail) {
    const d = cat.lcscDetail;
    data = {
      lcscCode: code,
      model: d.productModel || cat.manufacturerId || '',
      brand: d.brandName || cat.manufacturer || '',
      footprint: d.encapStandard || cat.footprint || '',
      category: d.catalogName || '',
      name: cat.spec || d.productModel || '',
      unitPrice: '',
      images: Array.isArray(d.images) ? d.images.slice(0, 4) : [],
      pdfUrl: d.pdfUrl || '',
      lcscUrl: d.lcscUrl || `https://so.szlcsc.com/global.html?k=${code}`,
      params: Array.isArray(d.params)
        ? d.params.map((p) => ({
            name: p.name || p.nameEn || '',
            nameEn: p.nameEn || '',
            value: p.value || '',
            isMain: Boolean(p.isMain),
          }))
        : [],
      source: '立创商城',
    };
  }

  if (isTauriEnv()) {
    try {
      const raw = await invoke('fetch_lcsc_detail', { productCode: code });
      const json = JSON.parse(raw);
      const r = json?.result;
      if (json?.code === 200 && r) {
        const firstPrice = Array.isArray(r.productPriceList) ? r.productPriceList[0] : null;
        let unitPrice = data?.unitPrice || '';
        if (firstPrice?.productPrice) {
          unitPrice = `$${firstPrice.productPrice}/个`;
        }
        data = {
          lcscCode: r.productCode || code,
          model: r.productModel || data?.model || '',
          brand: r.brandNameEn || data?.brand || '',
          footprint: r.encapStandard || data?.footprint || '',
          category: r.catalogName || r.parentCatalogName || data?.category || '',
          name: data?.name || r.productNameEn || r.productKeyAttributes || '',
          unitPrice,
          images:
            Array.isArray(r.productImages) && r.productImages.length > 0
              ? r.productImages.slice(0, 4)
              : data?.images || [],
          pdfUrl: r.pdfUrl || data?.pdfUrl || '',
          lcscUrl: r.productId
            ? `https://item.szlcsc.com/${r.productId}.html`
            : data?.lcscUrl || `https://so.szlcsc.com/global.html?k=${code}`,
          params:
            Array.isArray(r.paramVOList) && r.paramVOList.length > 0
              ? r.paramVOList.map((p) => ({
                  name: p.paramName || p.paramNameEn || '',
                  nameEn: p.paramNameEn || '',
                  value: p.paramValue || p.paramValueEn || '',
                  isMain: Boolean(p.isMain),
                }))
              : data?.params || [],
          source: '立创商城',
        };
      }
    } catch (err) {
      if (!data) {
        throw new Error(`获取 ${code} 立创详情失败：${err.message || err}`);
      }
    }
  }

  if (!data) {
    throw new Error(
      isTauriEnv()
        ? `未查询到 ${code} 的立创商品信息，请检查编号或网络`
        : `当前为浏览器环境，本地资料库未收录 ${code}；请在桌面端使用在线自动抓取`
    );
  }

  return data;
}

export async function enrichInventoryItemFromLcsc(item) {
  if (!item) return false;

  const missingImages = !item.images || item.images.length === 0;
  const missingParams = !item.params || item.params.length === 0;
  if (!missingImages && !missingParams) return false;

  let code = (item.lcscCode || '').trim().toUpperCase();
  if (!/^C\d+$/.test(code)) {
    const query = (item.model || item.name || '').trim();
    if (!query) return false;
    code = await searchLcscCodeByModel(query, item.footprint);
    if (!/^C\d+$/.test(code)) return false;
  }

  let changed = false;

  // 0. Check local bundled catalog first
  const cat = getLcscCatalogInfo(code);
  if (cat?.lcscDetail) {
    const d = cat.lcscDetail;
    if (missingImages && d.images?.length) { item.images = d.images; changed = true; }
    if (missingParams && d.params?.length) { item.params = d.params; changed = true; }
    if (!item.pdfUrl && d.pdfUrl) { item.pdfUrl = d.pdfUrl; changed = true; }
    if (!item.lcscUrl && d.lcscUrl) { item.lcscUrl = d.lcscUrl; changed = true; }
  }

  // 1. Try Tauri backend LCSC API fetch
  if (isTauriEnv()) {
    try {
      const raw = await invoke('fetch_lcsc_detail', { productCode: code });
      const json = JSON.parse(raw);
      const r = json?.result;
      if (json?.code === 200 && r) {
        if (!item.brand && r.brandNameEn) { item.brand = r.brandNameEn; changed = true; }
        if (!item.model && r.productModel) { item.model = r.productModel; changed = true; }
        if (!item.footprint && r.encapStandard) { item.footprint = r.encapStandard; changed = true; }
        if (!item.category && r.catalogName) { item.category = r.catalogName; changed = true; }
        if (!item.pdfUrl && r.pdfUrl) { item.pdfUrl = r.pdfUrl; changed = true; }
        if (r.productId) {
          item.lcscUrl = `https://item.szlcsc.com/${r.productId}.html`;
          changed = true;
        }
        if (missingImages && Array.isArray(r.productImages) && r.productImages.length > 0) {
          item.images = r.productImages.slice(0, 4);
          changed = true;
        }
        if (missingParams && Array.isArray(r.paramVOList) && r.paramVOList.length > 0) {
          item.params = r.paramVOList.map((p) => ({
            name: p.paramName || p.paramNameEn,
            nameEn: p.paramNameEn,
            value: p.paramValue || p.paramValueEn,
            isMain: Boolean(p.isMain),
          }));
          changed = true;
        }
      }
    } catch (err) {
      console.warn(`获取 ${code} 立创详情失败:`, err);
    }
  }

  // 2. Fallback to bundled /lcsc-images/<code>_0.jpg if still no images
  if (!item.images || item.images.length === 0) {
    const localImgs = await checkLocalLcscImages(code);
    if (localImgs.length > 0) {
      item.images = localImgs;
      changed = true;
    }
  }

  if (changed) {
    item.updatedAt = new Date().toISOString();
    scheduleSave();
  }
  return changed;
}

let enrichingPromise = null;
export async function enrichMissingInventoryDetails() {
  if (enrichingPromise) return enrichingPromise;
  enrichingPromise = (async () => {
    const targets = state.inventory.filter(
      (i) =>
        (/^C\d+$/i.test((i.lcscCode || '').trim()) || Boolean((i.model || '').trim())) &&
        (!i.images?.length || !i.params?.length)
    );
    for (const item of targets) {
      await enrichInventoryItemFromLcsc(item);
    }
  })().finally(() => {
    enrichingPromise = null;
  });
  return enrichingPromise;
}

export function findInventoryItemForComponent(comp) {
  if (!comp) return null;
  const code = (comp.resolvedLcscCode || '').trim().toUpperCase();
  if (code) {
    const byCode = state.inventory.find((i) => (i.lcscCode || '').toUpperCase() === code);
    if (byCode) return byCode;
  }
  const mfgId = (comp.manufacturerId || '').trim().toUpperCase();
  if (mfgId) {
    const byModel = state.inventory.find((i) => (i.model || '').trim().toUpperCase() === mfgId);
    if (byModel) return byModel;
  }
  return null;
}

export function importOrderItems({ orderNo, orderDate, items }) {
  let addedCount = 0;
  let updatedCount = 0;
  let totalQty = 0;

  for (const row of items) {
    const code = (row.lcscCode || '').trim().toUpperCase();
    const existing = state.inventory.find((i) => (i.lcscCode || '').toUpperCase() === code);
    totalQty += row.quantity;

    if (existing) {
      existing.quantity = Math.max(0, (existing.quantity || 0) + row.quantity);
      if (row.unitPrice) existing.unitPrice = row.unitPrice;
      if (row.name && !existing.name) existing.name = row.name;
      if (row.footprint && !existing.footprint) existing.footprint = row.footprint;
      if (row.brand && !existing.brand) existing.brand = row.brand;
      if (row.model && !existing.model) existing.model = row.model;
      if (!existing.source) existing.source = '立创商城';
      existing.orders = existing.orders || [];
      existing.orders.unshift({ orderNo, qty: row.quantity, date: orderDate || new Date().toISOString().slice(0, 10) });
      existing.updatedAt = new Date().toISOString();
      Object.assign(existing, enrichFromCatalog(existing));
      updatedCount++;
    } else {
      const newItem = enrichFromCatalog({
        id: code || `PART_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        lcscCode: code,
        model: row.model || '',
        name: row.name || '',
        brand: row.brand || '',
        footprint: row.footprint || '',
        category: row.category || '',
        quantity: row.quantity,
        unit: '个',
        unitPrice: row.unitPrice || '',
        location: '',
        source: '立创商城',
        minStock: 5,
        orders: [{ orderNo, qty: row.quantity, date: orderDate || new Date().toISOString().slice(0, 10) }],
        images: [],
        params: [],
        lcscUrl: code ? `https://so.szlcsc.com/global.html?k=${code}` : '',
        pdfUrl: '',
        updatedAt: new Date().toISOString(),
      });
      state.inventory.unshift(newItem);
      addedCount++;
    }
  }

  if (orderNo && !state.importedOrders.some((o) => o.orderNo === orderNo)) {
    state.importedOrders.unshift({
      orderNo,
      orderDate,
      itemCount: items.length,
      totalQty,
      importedAt: new Date().toISOString(),
    });
  }

  addLog({
    type: 'import',
    title: `导入订单 ${orderNo}`,
    detail: `新增 ${addedCount} 种、累加 ${updatedCount} 种，共入库 ${totalQty} 个元器件`,
  });
  scheduleSave();
  enrichMissingInventoryDetails();

  return { addedCount, updatedCount, totalQty };
}

export function upsertSingleItem(form) {
  const code = (form.lcscCode || '').trim().toUpperCase();
  const existing = form.id
    ? state.inventory.find((i) => i.id === form.id)
    : code
      ? state.inventory.find((i) => (i.lcscCode || '').toUpperCase() === code)
      : null;

  if (existing && form.id) {
    Object.assign(existing, {
      lcscCode: code,
      model: form.model?.trim() || '',
      name: form.name?.trim() || '',
      brand: form.brand?.trim() || '',
      footprint: form.footprint?.trim() || '',
      category: form.category?.trim() || '',
      quantity: Math.max(0, Number(form.quantity) || 0),
      unit: form.unit?.trim() || '个',
      unitPrice: form.unitPrice?.trim() || '',
      location: form.location?.trim() || '',
      source: form.source?.trim() || '',
      minStock: Math.max(0, Number(form.minStock) || 0),
      params: Array.isArray(form.params) ? form.params : existing.params || [],
      images: Array.isArray(form.images) && form.images.length > 0 ? form.images : existing.images || [],
      lcscUrl: form.lcscUrl || existing.lcscUrl || '',
      pdfUrl: form.pdfUrl || existing.pdfUrl || '',
      updatedAt: new Date().toISOString(),
    });
    Object.assign(existing, enrichFromCatalog(existing));
    addLog({
      type: 'edit',
      title: `更新元器件 ${existing.model || existing.lcscCode || existing.name}`,
      detail: `当前库存: ${existing.quantity} ${existing.unit}`,
    });
    scheduleSave();
    enrichInventoryItemFromLcsc(existing);
    return existing;
  }

  const newItem = enrichFromCatalog({
    id: code && !existing ? code : `CUSTOM_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    lcscCode: code,
    model: form.model?.trim() || '',
    name: form.name?.trim() || '',
    brand: form.brand?.trim() || '',
    footprint: form.footprint?.trim() || '',
    category: form.category?.trim() || '',
    quantity: Math.max(0, Number(form.quantity) || 0),
    unit: form.unit?.trim() || '个',
    unitPrice: form.unitPrice?.trim() || '',
    location: form.location?.trim() || '',
    source: form.source?.trim() || '',
    minStock: Math.max(0, Number(form.minStock) ?? 5),
    orders: [],
    images: Array.isArray(form.images) ? form.images : [],
    params: Array.isArray(form.params) ? form.params : [],
    lcscUrl: form.lcscUrl || (code ? `https://so.szlcsc.com/global.html?k=${code}` : ''),
    pdfUrl: form.pdfUrl || '',
    updatedAt: new Date().toISOString(),
  });
  state.inventory.unshift(newItem);
  addLog({
    type: 'add',
    title: `新增元器件 ${newItem.model || newItem.lcscCode || newItem.name}`,
    detail: `初始入库 ${newItem.quantity} ${newItem.unit}`,
  });
  scheduleSave();
  enrichInventoryItemFromLcsc(newItem);
  return newItem;
}

export function adjustStock(id, delta, reason = '手动调整') {
  const item = state.inventory.find((i) => i.id === id);
  if (!item) return null;
  const prev = item.quantity || 0;
  item.quantity = Math.max(0, prev + delta);
  item.updatedAt = new Date().toISOString();
  addLog({
    type: delta >= 0 ? 'in' : 'out',
    title: `${item.model || item.lcscCode || item.name} (${delta >= 0 ? '+' : ''}${delta})`,
    detail: `${reason} · ${prev} → ${item.quantity}`,
  });
  scheduleSave();
  return item;
}

export function deleteInventoryItem(id) {
  const idx = state.inventory.findIndex((i) => i.id === id);
  if (idx === -1) return;
  const [removed] = state.inventory.splice(idx, 1);
  addLog({
    type: 'delete',
    title: `删除元器件 ${removed.model || removed.lcscCode || removed.name}`,
    detail: `原库存 ${removed.quantity}`,
  });
  scheduleSave();
}

export function deductForSoldered(comp, schemeLabel = '') {
  const item = findInventoryItemForComponent(comp);
  if (!item) {
    return { status: 'not_found', message: `库存中暂无 ${comp.resolvedLcscCode || comp.name}` };
  }
  if ((item.quantity || 0) <= 0) {
    return { status: 'empty', item, message: `${item.model || item.lcscCode} 库存已为 0` };
  }
  item.quantity -= 1;
  item.updatedAt = new Date().toISOString();
  addLog({
    type: 'solder_deduct',
    title: `焊接扣减 ${comp.designator || comp.name} (-1)`,
    detail: `${schemeLabel ? `[${schemeLabel}] ` : ''}${item.model || item.lcscCode} 剩余 ${item.quantity}`,
  });
  scheduleSave();
  return { status: 'deducted', item, remaining: item.quantity };
}

export function restoreForUnsoldered(comp, schemeLabel = '') {
  const item = findInventoryItemForComponent(comp);
  if (!item) return { status: 'not_found' };
  item.quantity = (item.quantity || 0) + 1;
  item.updatedAt = new Date().toISOString();
  addLog({
    type: 'solder_restore',
    title: `取消焊接退回 ${comp.designator || comp.name} (+1)`,
    detail: `${schemeLabel ? `[${schemeLabel}] ` : ''}${item.model || item.lcscCode} 剩余 ${item.quantity}`,
  });
  scheduleSave();
  return { status: 'restored', item, remaining: item.quantity };
}

export function getBoardsForScheme(schemeId) {
  return state.boardInstances.filter((b) => b.schemeId === schemeId);
}

export function createBoardInstance(schemeId, customLabel = '') {
  const existing = getBoardsForScheme(schemeId);
  const nextNum = existing.length + 1;
  const label = customLabel.trim() || `#${nextNum}`;
  const board = {
    id: `${schemeId}_board_${Date.now()}`,
    schemeId,
    label,
    status: 'in_progress',
    solderedIds: [],
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
  state.boardInstances.unshift(board);
  const schemeName = SCHEMES.find((s) => s.id === schemeId)?.name || schemeId;
  addLog({
    type: 'add',
    title: `开焊新板卡 ${schemeName} ${label}`,
    detail: '新建板卡焊接实例，进度 0%',
  });
  scheduleSave();
  return board;
}

export function completeBoardInstance(boardId) {
  const board = state.boardInstances.find((b) => b.id === boardId);
  if (!board) return null;
  board.status = 'completed';
  board.completedAt = new Date().toISOString();
  const schemeName = SCHEMES.find((s) => s.id === board.schemeId)?.name || board.schemeId;
  addLog({
    type: 'edit',
    title: `整板完工归档 ${schemeName} ${board.label}`,
    detail: `共完成 ${board.solderedIds.length} 个元器件焊接`,
  });
  scheduleSave();
  return board;
}

export function reopenBoardInstance(boardId) {
  const board = state.boardInstances.find((b) => b.id === boardId);
  if (!board) return null;
  board.status = 'in_progress';
  board.completedAt = null;
  scheduleSave();
  return board;
}

export function toggleBoardComponentSoldered(boardId, comp, schemeName = '') {
  const board = state.boardInstances.find((b) => b.id === boardId);
  if (!board) return { status: 'no_board' };
  if (board.status === 'completed') {
    return { status: 'locked', message: '该板卡已完工锁定，如需修改请先点击「重新打开」' };
  }
  const tag = `${schemeName} ${board.label}`.trim();
  const idx = board.solderedIds.indexOf(comp.id);
  if (idx >= 0) {
    board.solderedIds.splice(idx, 1);
    const res = restoreForUnsoldered(comp, tag);
    scheduleSave();
    return { action: 'unsoldered', ...res };
  } else {
    board.solderedIds.push(comp.id);
    const res = deductForSoldered(comp, tag);
    scheduleSave();
    return { action: 'soldered', ...res };
  }
}

export function batchSolderSameGroup(boardId, groupComps, schemeName = '') {
  const board = state.boardInstances.find((b) => b.id === boardId);
  if (!board) return { status: 'no_board' };
  if (board.status === 'completed') {
    return { status: 'locked', message: '该板卡已完工锁定，如需修改请先点击「重新打开」' };
  }
  const tag = `${schemeName} ${board.label}`.trim();
  const solderedSet = new Set(board.solderedIds);
  const targets = groupComps.filter((c) => !solderedSet.has(c.id));
  if (targets.length === 0) {
    return { status: 'already_done', count: 0 };
  }
  let deducted = 0;
  let emptyCount = 0;
  let notFoundCount = 0;
  for (const comp of targets) {
    board.solderedIds.push(comp.id);
    const res = deductForSoldered(comp, tag);
    if (res.status === 'deducted') deducted++;
    else if (res.status === 'empty') emptyCount++;
    else notFoundCount++;
  }
  scheduleSave();
  return { status: 'ok', count: targets.length, deducted, emptyCount, notFoundCount };
}

export function checkSchemeStockReadiness(schemeData) {
  const demandMap = new Map();
  for (const comp of schemeData?.components || []) {
    const item = findInventoryItemForComponent(comp);
    const key = item ? item.id : (comp.resolvedLcscCode || `${comp.name}_${comp.footprint}`);
    if (!demandMap.has(key)) {
      demandMap.set(key, {
        key,
        name: item?.model || comp.name || comp.designator,
        lcscCode: comp.resolvedLcscCode || '',
        need: 0,
        have: item ? (item.quantity || 0) : 0,
      });
    }
    demandMap.get(key).need += 1;
  }
  const missingItems = [];
  for (const entry of demandMap.values()) {
    if (entry.have < entry.need) {
      missingItems.push(entry);
    }
  }
  return {
    ready: missingItems.length === 0,
    missingCount: missingItems.length,
    missingItems,
  };
}

// ---------- 安装演示：元器件替换 ----------

function buildLcscDetailFromApi(r, localImages = []) {
  const remoteImages = Array.isArray(r.productImages) ? r.productImages.slice(0, 4) : [];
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
    images: localImages.length ? localImages : remoteImages,
    remoteImages,
    params: Array.isArray(r.paramVOList)
      ? r.paramVOList.map((p) => ({
          name: p.paramName || p.paramNameEn,
          nameEn: p.paramNameEn,
          value: p.paramValue || p.paramValueEn,
          isMain: Boolean(p.isMain),
        }))
      : [],
    priceTiers: Array.isArray(r.productPriceList)
      ? r.productPriceList.slice(0, 4).map((p) => ({
          qty: p.ladder,
          price: p.currencyPrice ?? p.productPrice,
          symbol: p.currencySymbol || '$',
        }))
      : [],
  };
}

// 查询立创编号详情：优先内置方案数据，其次立创接口，最后仅返回本地图片
export async function lookupLcscDetail(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!/^C\d+$/.test(c)) throw new Error('请输入有效的立创编号，例如 C10212');
  const cat = getLcscCatalogInfo(c);
  if (cat?.lcscDetail) return cat.lcscDetail;

  let json = null;
  try {
    if (isTauriEnv()) {
      json = JSON.parse(await invoke('fetch_lcsc_detail', { productCode: c }));
    } else {
      const res = await fetch(`https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=${c}`);
      if (res.ok) json = await res.json();
    }
  } catch (err) {
    console.warn(`查询 ${c} 立创详情失败:`, err);
  }
  const localImages = await checkLocalLcscImages(c);
  if (json?.code === 200 && json.result) return buildLcscDetailFromApi(json.result, localImages);
  if (localImages.length) {
    return { productCode: c, images: localImages, params: [], lcscUrl: `https://so.szlcsc.com/global.html?k=${c}` };
  }
  throw new Error(`未查询到 ${c} 的立创商城信息（请检查编号或网络）`);
}

export function getSchemeReplacements(schemeId) {
  return state.componentReplacements[schemeId] || {};
}

export function replaceSchemeComponents(schemeId, comps, detail) {
  if (!comps?.length || !detail?.productCode) return 0;
  const map = state.componentReplacements[schemeId] || (state.componentReplacements[schemeId] = {});
  const code = detail.productCode.toUpperCase();
  const fromCode = comps[0].resolvedLcscCode || '';
  for (const comp of comps) {
    const prev = map[comp.id];
    map[comp.id] = {
      lcscCode: code,
      lcscDetail: detail,
      manufacturer: detail.brandName || '',
      manufacturerId: detail.productModel || '',
      // 保留最初的原始编号，连续替换时仍能追溯
      fromCode: prev?.fromCode || comp.originalLcscCode || comp.resolvedLcscCode || '',
      replacedAt: new Date().toISOString(),
    };
  }
  addLog({
    type: 'replace',
    title: `元器件替换 ${fromCode || '-'} → ${code}`,
    detail: `${comps.map((c) => c.designator).join(', ')}（${detail.brandName || ''} ${detail.productModel || ''}）`,
  });
  scheduleSave();
  return comps.length;
}

export function restoreSchemeComponents(schemeId, comps) {
  const map = state.componentReplacements[schemeId];
  if (!map) return 0;
  let count = 0;
  for (const comp of comps) {
    if (map[comp.id]) {
      delete map[comp.id];
      count++;
    }
  }
  if (count) {
    addLog({
      type: 'replace',
      title: '恢复原始元器件',
      detail: comps.map((c) => c.designator).join(', '),
    });
    scheduleSave();
  }
  return count;
}

export function useInventoryStore() {
  const totalKinds = computed(() => state.inventory.length);
  const totalPieces = computed(() => state.inventory.reduce((sum, i) => sum + (i.quantity || 0), 0));
  const lowStockCount = computed(() =>
    state.inventory.filter((i) => (i.quantity || 0) <= (i.minStock ?? 5)).length
  );
  const completedBoardsCount = computed(() =>
    state.boardInstances.filter((b) => b.status === 'completed').length
  );
  const activeBoardsCount = computed(() =>
    state.boardInstances.filter((b) => b.status !== 'completed').length
  );

  return {
    state,
    totalKinds,
    totalPieces,
    lowStockCount,
    completedBoardsCount,
    activeBoardsCount,
  };
}
