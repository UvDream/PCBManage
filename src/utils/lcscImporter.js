import * as XLSX from 'xlsx';

function parseQty(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  const m = String(val || '').match(/\d+/);
  return m ? parseInt(m[0], 10) : 0;
}

/**
 * Parse LCSC order detail (.xls/.xlsx) or LCSC BOM (.xlsx) into normalized inventory import rows.
 */
export function parseLcscExcel(arrayBuffer, fileName = '') {
  const wb = XLSX.read(arrayBuffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('表格中没有找到有效的工作表');
  }
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  // Extract order number if present (e.g., ["订单编号：", "SO2612143394"])
  let orderNo = '';
  let orderDate = '';
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const row = rows[i];
    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] || '').trim();
      if (cell.includes('订单编号') && row[c + 1]) {
        orderNo = String(row[c + 1]).trim();
      }
      if (cell.includes('下单日期') && row[c + 1]) {
        orderDate = String(row[c + 1]).trim();
      }
    }
  }
  if (!orderNo && fileName) {
    const m = fileName.match(/SO\d+/i);
    if (m) orderNo = m[0].toUpperCase();
  }

  // Locate header row containing "商品编号"
  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const normalized = rows[i].map((c) => String(c || '').trim());
    if (normalized.some((c) => c === '商品编号')) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    throw new Error('未识别到“商品编号”列，请确认导入的是立创商城订单详情或立创BOM表格');
  }

  const headers = rows[headerIdx].map((c) => String(c || '').trim());
  const col = (candidates) => {
    for (const key of candidates) {
      const idx = headers.findIndex((h) => h === key || h.includes(key));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxCode = col(['商品编号']);
  const idxBrand = col(['品牌']);
  const idxModel = col(['厂家型号', '型号']);
  const idxFootprint = col(['封装']);
  const idxName = col(['商品名称', '参数/规格']);
  const idxCategory = col(['分类']);
  const idxShipQty = col(['发货数量']);
  const idxOrderQty = col(['订购数量', '单套用量']);
  const idxRealPrice = col(['实付单价']);
  const idxPrice = col(['商品单价']);
  const idxNoShip = col(['是否不发此货']);

  const items = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const lcscCode = String(r[idxCode] || '').trim().toUpperCase();
    if (!lcscCode || !/^C\d+$/i.test(lcscCode)) continue;

    if (idxNoShip !== -1 && String(r[idxNoShip] || '').includes('是')) {
      continue;
    }

    const shipQty = idxShipQty !== -1 ? parseQty(r[idxShipQty]) : 0;
    const orderQty = idxOrderQty !== -1 ? parseQty(r[idxOrderQty]) : 0;
    const quantity = shipQty > 0 ? shipQty : orderQty;
    if (quantity <= 0) continue;

    const unitPrice =
      (idxRealPrice !== -1 && String(r[idxRealPrice] || '').trim()) ||
      (idxPrice !== -1 && String(r[idxPrice] || '').trim()) ||
      '';

    items.push({
      lcscCode,
      brand: idxBrand !== -1 ? String(r[idxBrand] || '').trim() : '',
      model: idxModel !== -1 ? String(r[idxModel] || '').trim() : '',
      footprint: idxFootprint !== -1 ? String(r[idxFootprint] || '').trim() : '',
      name: idxName !== -1 ? String(r[idxName] || '').trim() : '',
      category: idxCategory !== -1 ? String(r[idxCategory] || '').trim() : '',
      quantity,
      unitPrice,
    });
  }

  if (items.length === 0) {
    throw new Error('表格中未解析到有效的元器件明细行');
  }

  return {
    orderNo: orderNo || fileName || '手动导入',
    orderDate,
    items,
  };
}
