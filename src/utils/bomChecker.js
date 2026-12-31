import * as XLSX from 'xlsx';
import { invoke } from '@tauri-apps/api/core';

function isTauriEnv() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

function parseQty(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  const m = String(val || '').match(/\d+/);
  return m ? parseInt(m[0], 10) : 0;
}

function normalizeFp(fp) {
  return String(fp || '')
    .trim()
    .toUpperCase()
    .replace(/^[RC](?=\d{4}$)/, '') // R0603 -> 0603, C0805 -> 0805
    .replace(/[\s_-]+/g, '');
}

/**
 * Parse a new PCB BOM (.xls/.xlsx/.csv) from LCSC, EasyEDA / JLCPCB EDA, KiCad, etc.
 */
export function parseBomExcel(arrayBuffer, fileName = '') {
  const wb = XLSX.read(arrayBuffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('表格中没有找到有效的工作表');
  }
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  // Locate header row by checking common BOM column keywords
  const headerKeywords = [
    '商品编号',
    'supplier part',
    'lcsc',
    '立创编号',
    '型号',
    'manufacturer part',
    'comment',
    '设计位号',
    '位号',
    'designator',
    '封装',
    'footprint',
    '单套用量',
    'quantity',
  ];

  let headerIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const normalized = rows[i].map((c) => String(c || '').trim().toLowerCase());
    let score = 0;
    for (const kw of headerKeywords) {
      if (normalized.some((cell) => cell === kw || cell.includes(kw))) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  if (headerIdx === -1 || bestScore < 2) {
    throw new Error('未识别到有效的 BOM 表头（需包含型号/位号/封装/用量/商品编号等列）');
  }

  const headers = rows[headerIdx].map((c) => String(c || '').trim());
  const col = (candidates) => {
    for (const key of candidates) {
      const exact = headers.findIndex((h) => h.toLowerCase() === key.toLowerCase());
      if (exact !== -1) return exact;
    }
    for (const key of candidates) {
      const fuzzy = headers.findIndex((h) => h.toLowerCase().includes(key.toLowerCase()));
      if (fuzzy !== -1) return fuzzy;
    }
    return -1;
  };

  const idxCode = col(['商品编号', 'Supplier Part', '立创编号', 'LCSC', '供应商编号', '供应商料号']);
  const idxModel = col(['型号', 'Manufacturer Part', '厂家型号', 'MPN', '器件型号']);
  const idxComment = col(['Comment', '名称', '元件名']);
  const idxValue = col(['Value', '参数/规格', '参数', '规格', '商品名称', 'Description']);
  const idxFootprint = col(['封装', 'Footprint', 'Package']);
  const idxQty = col(['单套用量', 'Quantity', 'Qty', '用量', '数量']);
  const idxBrand = col(['品牌', 'Manufacturer', '制造商', '厂家']);
  const idxCategory = col(['分类', 'Category']);
  const idxDesignator = col(['位号', 'Designator', 'RefDes', 'Reference']);

  const mergedMap = new Map();
  const rawItems = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((c) => String(c || '').trim() === '')) continue;

    const rawCode = idxCode !== -1 ? String(r[idxCode] || '').trim().toUpperCase() : '';
    const lcscCode = /^C\d+$/i.test(rawCode) ? rawCode : '';
    const model = idxModel !== -1 ? String(r[idxModel] || '').trim() : '';
    const comment = idxComment !== -1 ? String(r[idxComment] || '').trim() : '';
    const spec = idxValue !== -1 ? String(r[idxValue] || '').trim() : '';
    const footprint = idxFootprint !== -1 ? String(r[idxFootprint] || '').trim() : '';
    const brand = idxBrand !== -1 ? String(r[idxBrand] || '').trim() : '';
    const category = idxCategory !== -1 ? String(r[idxCategory] || '').trim() : '';
    const designator = idxDesignator !== -1 ? String(r[idxDesignator] || '').trim() : '';

    const displayModel = model || comment || spec;
    if (!lcscCode && !displayModel && !designator) continue;

    let qty = idxQty !== -1 ? parseQty(r[idxQty]) : 0;
    if (qty <= 0 && designator) {
      // Fallback: count comma-separated designators
      const parts = designator.split(/[,，\s]+/).filter(Boolean);
      qty = parts.length || 1;
    }
    if (qty <= 0) qty = 1;

    const item = {
      lcscCode,
      model: displayModel,
      spec: spec && spec !== displayModel ? spec : comment && comment !== displayModel ? comment : spec,
      footprint,
      brand,
      category,
      qtyPerBoard: qty,
      designator,
    };

    // Merge identical parts (by LCSC code, or by model + normalized footprint)
    const mergeKey = lcscCode
      ? `CODE:${lcscCode}`
      : `MOD:${displayModel.toUpperCase()}__${normalizeFp(footprint)}`;

    if (mergedMap.has(mergeKey)) {
      const prev = mergedMap.get(mergeKey);
      prev.qtyPerBoard += item.qtyPerBoard;
      if (item.designator) {
        prev.designator = prev.designator ? `${prev.designator},${item.designator}` : item.designator;
      }
      if (!prev.brand && item.brand) prev.brand = item.brand;
      if (!prev.spec && item.spec) prev.spec = item.spec;
    } else {
      mergedMap.set(mergeKey, item);
      rawItems.push(item);
    }
  }

  if (rawItems.length === 0) {
    throw new Error('表格中未解析到有效的元器件行');
  }

  return {
    fileName,
    sheetName,
    items: rawItems,
  };
}

/**
 * Find matching inventory item for a BOM row.
 */
export function matchBomItemToInventory(bomItem, inventory) {
  if (!inventory || inventory.length === 0) return null;

  if (bomItem.lcscCode) {
    const code = bomItem.lcscCode.toUpperCase();
    const byCode = inventory.find((i) => (i.lcscCode || '').trim().toUpperCase() === code);
    if (byCode) return byCode;
  }

  const modelUpper = (bomItem.model || '').trim().toUpperCase();
  if (modelUpper) {
    const byModel = inventory.find((i) => (i.model || '').trim().toUpperCase() === modelUpper);
    if (byModel) return byModel;
  }

  // Fallback: match by spec/name + normalized footprint (for generic R/C parts without C-code)
  const fpNorm = normalizeFp(bomItem.footprint);
  const specUpper = (bomItem.spec || bomItem.model || '').trim().toUpperCase();
  if (fpNorm && specUpper) {
    const byFpAndSpec = inventory.find((i) => {
      const iFp = normalizeFp(i.footprint);
      const iText = `${i.model || ''} ${i.name || ''}`.toUpperCase();
      return iFp === fpNorm && iText.includes(specUpper);
    });
    if (byFpAndSpec) return byFpAndSpec;
  }

  return null;
}

/**
 * Compare parsed BOM items against current inventory.
 * Default rule: any component with remaining stock < 5 (or current stock < 5 / not found) needs purchase.
 */
export function checkBomAgainstInventory(bomItems, inventory, options = {}) {
  const boardCount = Math.max(1, Number(options.boardCount) || 1);
  const minThreshold = Math.max(1, Number(options.minThreshold) || 5);
  const mode = options.mode || 'after_deduct'; // 'after_deduct' | 'current_stock'

  return bomItems.map((row, idx) => {
    const matched = matchBomItemToInventory(row, inventory);
    const totalNeed = row.qtyPerBoard * boardCount;
    const currentStock = matched ? Math.max(0, Number(matched.quantity) || 0) : 0;
    const remainingAfter = currentStock - totalNeed;

    let reason = '';
    let needsPurchase = false;

    if (!matched) {
      needsPurchase = true;
      reason = '库存无此料';
    } else if (currentStock < totalNeed) {
      needsPurchase = true;
      reason = `库存不足（缺 ${totalNeed - currentStock} 个）`;
    } else if (mode === 'after_deduct' && remainingAfter < minThreshold) {
      needsPurchase = true;
      reason = `使用后余 ${remainingAfter} 个（低于 ${minThreshold}）`;
    } else if (mode === 'current_stock' && currentStock < minThreshold) {
      needsPurchase = true;
      reason = `当前库存 ${currentStock} 个（低于 ${minThreshold}）`;
    } else {
      needsPurchase = false;
      reason = '库存充足';
    }

    const suggestedPurchaseQty = needsPurchase
      ? Math.max(1, totalNeed + minThreshold - currentStock)
      : 0;

    return {
      index: idx + 1,
      ...row,
      lcscCode: row.lcscCode || matched?.lcscCode || '',
      brand: row.brand || matched?.brand || '',
      footprint: row.footprint || matched?.footprint || '',
      spec: row.spec || matched?.name || '',
      matchedItem: matched,
      totalNeed,
      currentStock,
      remainingAfter,
      needsPurchase,
      reason,
      suggestedPurchaseQty,
      purchaseQty: suggestedPurchaseQty,
    };
  });
}

/**
 * Export the purchase BOM + full check report to an Excel (.xlsx) file.
 * Prompts the user to choose the save location when supported.
 * Returns the saved path/filename, or null if the user cancelled.
 */
export async function exportPurchaseBomExcel(checkedRows, meta = {}) {
  const purchaseRows = checkedRows.filter((r) => (Number(r.purchaseQty) || 0) > 0);
  if (purchaseRows.length === 0) {
    throw new Error('当前没有需要增购的元器件');
  }

  const wb = XLSX.utils.book_new();

  // Sheet 1: 需增购清单 (LCSC-friendly & human-readable)
  const purchaseData = purchaseRows.map((r, i) => ({
    序号: i + 1,
    商品编号: r.lcscCode || '',
    型号: r.model || '',
    品牌: r.brand || '',
    封装: r.footprint || '',
    '参数/规格': r.spec || '',
    单套用量: r.qtyPerBoard,
    需求总量: r.totalNeed,
    当前库存: r.matchedItem ? r.currentStock : 0,
    预计剩余: r.matchedItem ? r.remainingAfter : -r.totalNeed,
    增购数量: Number(r.purchaseQty) || 0,
    增购原因: r.reason,
    位号: r.designator || '',
  }));

  const wsPurchase = XLSX.utils.json_to_sheet(purchaseData);
  wsPurchase['!cols'] = [
    { wch: 6 },
    { wch: 13 },
    { wch: 24 },
    { wch: 16 },
    { wch: 18 },
    { wch: 30 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 24 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPurchase, '需增购BOM');

  // Sheet 2: 全部BOM核对明细
  const fullData = checkedRows.map((r) => ({
    序号: r.index,
    状态: r.needsPurchase ? '需增购' : '充足',
    商品编号: r.lcscCode || '',
    型号: r.model || '',
    封装: r.footprint || '',
    '参数/规格': r.spec || '',
    单套用量: r.qtyPerBoard,
    需求总量: r.totalNeed,
    当前库存: r.matchedItem ? r.currentStock : '无记录',
    预计剩余: r.matchedItem ? r.remainingAfter : -r.totalNeed,
    增购数量: Number(r.purchaseQty) || 0,
    说明: r.reason,
    位号: r.designator || '',
  }));
  const wsFull = XLSX.utils.json_to_sheet(fullData);
  wsFull['!cols'] = [
    { wch: 6 },
    { wch: 10 },
    { wch: 13 },
    { wch: 24 },
    { wch: 18 },
    { wch: 30 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 24 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsFull, '完整核对明细');

  const baseName = (meta.fileName || '新板BOM').replace(/\.(xlsx|xls|csv)$/i, '');
  const dateStr = new Date().toISOString().slice(0, 10);
  const outName = `需增购_${baseName}_${dateStr}.xlsx`;
  const arrayBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const bytes = new Uint8Array(arrayBuf);

  if (isTauriEnv()) {
    const savedPath = await invoke('save_file_with_dialog', {
      defaultName: outName,
      data: Array.from(bytes),
    });
    return savedPath || null;
  }

  if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: outName,
        types: [
          {
            description: 'Excel 文件',
            accept: {
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
            },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
      return handle.name || outName;
    } catch (err) {
      if (err?.name === 'AbortError') return null;
      throw err;
    }
  }

  XLSX.writeFile(wb, outName);
  return outName;
}
