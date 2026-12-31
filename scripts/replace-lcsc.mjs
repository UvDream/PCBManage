// 把方案数据里的某个立创编号整体替换为新编号（重新拉取立创详情与图片）
// 用法: node scripts/replace-lcsc.mjs --scheme src/data/schemes/80w-claude.json --from C501379 --to C10212
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchLcscDetail } from './extract-pcb.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const getArg = (flag) => {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : '';
};

const schemePath = path.resolve(ROOT_DIR, getArg('--scheme'));
const from = getArg('--from').trim().toUpperCase();
const to = getArg('--to').trim().toUpperCase();
if (!fs.existsSync(schemePath) || !/^C\d+$/.test(from) || !/^C\d+$/.test(to)) {
  console.error('用法: node scripts/replace-lcsc.mjs --scheme <方案json> --from C旧编号 --to C新编号');
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(schemePath, 'utf-8'));
const targets = data.components.filter((c) => (c.resolvedLcscCode || '').toUpperCase() === from);
if (!targets.length) {
  console.error(`方案中没有使用 ${from} 的元器件`);
  process.exit(1);
}

fs.mkdirSync(path.join(ROOT_DIR, 'public', 'lcsc-images'), { recursive: true });
const detail = await fetchLcscDetail(to);
if (!detail) {
  console.error(`获取 ${to} 立创详情失败`);
  process.exit(1);
}

for (const c of targets) {
  c.resolvedLcscCode = to;
  c.supplierId = to;
  c.lcscDetail = detail;
  if (detail.brandName) c.manufacturer = detail.brandName;
  if (detail.productModel) c.manufacturerId = detail.productModel;
  delete c.orderInfo;
}
fs.writeFileSync(schemePath, JSON.stringify(data, null, 2), 'utf-8');
console.log(`已替换 ${targets.map((c) => c.designator).join(', ')}: ${from} → ${to} (${detail.brandName} ${detail.productModel})`);
