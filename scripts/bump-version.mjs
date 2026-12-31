import fs from 'node:fs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const positional = args.filter((a) => a !== '--dry-run');
const explicit = positional[0] || '';
const type = positional[1] || 'patch';

const pkgPath = 'package.json';
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const cur = String(pkg.version || '1.0.0').trim();

let next = explicit;
if (!next) {
  const m = cur.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) {
    console.error(`无法解析版本号: ${cur}`);
    process.exit(1);
  }
  let [maj, min, pat] = m.slice(1).map(Number);
  if (type === 'major') {
    maj++;
    min = 0;
    pat = 0;
  } else if (type === 'minor') {
    min++;
    pat = 0;
  } else if (type === 'patch') {
    pat++;
  } else {
    console.error(`不支持的 TYPE: ${type}（可选 patch / minor / major）`);
    process.exit(1);
  }
  next = `${maj}.${min}.${pat}`;
} else if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$/.test(next)) {
  console.error(`版本号格式不正确: ${next}`);
  process.exit(1);
}

const tauriConfPath = 'src-tauri/tauri.conf.json';
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
const cargoPath = 'src-tauri/Cargo.toml';
const cargo = fs.readFileSync(cargoPath, 'utf8');
const updatedCargo = cargo.replace(
  /(\[package\][\s\S]*?\nversion\s*=\s*")[^"]+(")/,
  `$1${next}$2`
);
if (updatedCargo === cargo) {
  console.error('未能在 src-tauri/Cargo.toml 中找到 [package] version');
  process.exit(1);
}

if (!dryRun) {
  pkg.version = next;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
  tauriConf.version = next;
  fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n');
  fs.writeFileSync(cargoPath, updatedCargo);
}

process.stdout.write(next);
