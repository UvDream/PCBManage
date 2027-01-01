<template>
  <div class="flash-shell">
    <!-- Top Header -->
    <header class="flash-header">
      <div class="header-left">
        <button
          v-if="show3D"
          class="back-btn"
          @click="show3D = false"
        >
          <ArrowLeft :size="16" aria-hidden="true" /> 返回上一级
        </button>
        <button
          v-else
          class="back-btn"
          @click="$emit('back')"
        >
          <ArrowLeft :size="16" aria-hidden="true" /> 首页
        </button>
        <div class="header-badge"><Cpu :size="16" aria-hidden="true" /> 芯片程序烧录</div>
        <span v-if="show3D" class="header-sub">
          当前演示：{{ selectedChip.name }} · {{ selectedMode.socketName }}
        </span>
      </div>
      <div class="header-right" />
    </header>

    <!-- Main Content: Setup & Pinout View OR 3D Demo View -->
    <div v-if="!show3D" class="setup-body">
      <div class="setup-container">
        <!-- Left Column: Chip Selection + "安装 3D 演示" Entry -->
        <section class="panel-card">
          <div class="section-title">1. 选择目标芯片</div>
          <div class="chip-list">
            <button
              v-for="chip in FLASH_CHIPS"
              :key="chip.id"
              class="chip-option"
              :class="{ active: selectedChipId === chip.id }"
              @click="selectChip(chip.id)"
            >
              <div class="chip-opt-top">
                <span class="chip-name">{{ chip.name }}</span>
                <span class="chip-pkg">{{ chip.package }}</span>
              </div>
              <div class="chip-desc">{{ chip.summary }}</div>
            </button>
          </div>

          <div class="section-title" style="margin-top: 18px">2. 选择烧录座规格</div>
          <div class="mode-list">
            <button
              v-for="m in selectedChip.socketModes"
              :key="m.id"
              class="mode-option"
              :class="{ active: selectedModeId === m.id }"
              @click="selectedModeId = m.id"
            >
              <div class="mode-label">{{ m.label }}</div>
              <div class="mode-note">{{ m.note }}</div>
            </button>
          </div>

          <!-- Prominent 3D Installation Demo Button right below Chip & Socket Selection -->
          <button class="demo-3d-btn" @click="show3D = true">
            <span class="demo-3d-icon"><Box :size="36" aria-hidden="true" /></span>
            <div class="demo-3d-text">
              <div class="demo-3d-title">安装 3D 演示</div>
              <div class="demo-3d-sub">查看 USB-TTL、烧录座背面排针与芯片 1 脚方向的 3D 实物连线</div>
            </div>
            <span class="demo-3d-arrow">进入 →</span>
          </button>
        </section>

        <!-- Right Column: Wiring Table & Cold-Start Guide -->
        <section class="panel-card">
          <div class="section-title">USB-TTL 接线对照表（防接错核对）</div>
          <div class="warn-banner">
            <TriangleAlert :size="16" aria-hidden="true" /> 接线前务必先拔掉 USB 下载器 <strong>TXD 与 RXD</strong> 之间的黄色回环跳线帽！
          </div>

          <table class="wire-table">
            <thead>
              <tr>
                <th>信号</th>
                <th>USB 模块引脚</th>
                <th>烧录座背面位置</th>
                <th>对应芯片引脚</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="w in selectedMode.wires" :key="w.id">
                <td>
                  <span class="wire-dot" :style="{ background: w.color }" />
                  <strong>{{ w.label }}</strong>
                </td>
                <td class="mono">{{ w.usbPin }} ({{ w.wireColorName }})</td>
                <td>{{ w.backPosText }}</td>
                <td class="mono">Pin {{ w.chipPin }} ({{ w.chipPinName }})</td>
              </tr>
            </tbody>
          </table>

          <div class="section-title" style="margin-top: 20px">STC 在线烧录控制台</div>
          <div class="flash-console-box">
            <div class="fc-row">
              <div class="fc-field">
                <label class="fc-label">串口设备</label>
                <div class="fc-port-row">
                  <n-select
                    v-model:value="selectedPort"
                    :options="portOptions"
                    placeholder="请选择串口..."
                    size="small"
                    style="flex: 1; min-width: 0"
                  />
                  <button class="fc-mini-btn" @click="refreshPorts" :disabled="isFlashing" title="刷新串口列表">
                    <RefreshCw :size="16" aria-hidden="true" /> 刷新
                  </button>
                </div>
              </div>
              <div class="fc-field fc-baud">
                <label class="fc-label">下载波特率</label>
                <n-select
                  v-model:value="selectedBaud"
                  :options="baudOptions"
                  :disabled="isFlashing"
                  size="small"
                />
              </div>
            </div>

            <div class="fc-field">
              <label class="fc-label">选择固件 (.hex)</label>
              <div class="fc-file-row">
                <label class="fc-file-btn">
                  选择 .hex 文件
                  <input type="file" accept=".hex,.ihx" hidden @change="onHexFileChange" :disabled="isFlashing" />
                </label>
                <span class="fc-file-name">
                  {{ hexFileName ? `${hexFileName} (${hexSizeLabel})` : '未选择固件文件' }}
                </span>
              </div>
            </div>

            <div class="fc-row">
              <div class="fc-field">
                <label class="fc-label">复位脚 P5.4 / RST（芯片硬件选项）</label>
                <n-select
                  v-model:value="resetPinMode"
                  :options="resetPinOptions"
                  :disabled="isFlashing"
                  size="small"
                />
              </div>
              <div class="fc-field">
                <label class="fc-label">IRC 主频</label>
                <n-select
                  v-model:value="ircFreq"
                  :options="ircFreqOptions"
                  :disabled="isFlashing"
                  size="small"
                />
              </div>
            </div>

            <div class="fc-engine-row">
              <template v-if="stcgalPath">
                <span class="fc-engine ok">✓ stcgal 已就绪</span>
                <span class="fc-engine-path" :title="stcgalPath">{{ stcgalPath }}</span>
              </template>
              <template v-else>
                <span class="fc-engine warn">
                  未安装 stcgal：修改复位脚选项、读取芯片选项都需要它
                </span>
                <button class="fc-mini-btn" @click="installStcgal" :disabled="isFlashing">
                  <Download :size="16" aria-hidden="true" /> 安装 stcgal
                </button>
              </template>
            </div>
            <div class="fc-hint">
              {{ engineHint }}
            </div>

            <div class="fc-actions">
              <button
                class="fc-btn primary"
                @click="startTask('flash')"
                :disabled="isFlashing || !selectedPort || !hexContent"
              >
                <Zap :size="16" aria-hidden="true" /> 开始烧录程序
              </button>
              <button
                class="fc-btn"
                @click="startTask('info')"
                :disabled="isFlashing || !selectedPort"
              >
                <Search :size="16" aria-hidden="true" /> 检测芯片
              </button>
              <button
                class="fc-btn"
                @click="startTask('options')"
                :disabled="isFlashing || !selectedPort || !stcgalPath"
                title="用 stcgal 读取复位脚等硬件选项（不烧录）"
              >
                <ClipboardList :size="16" aria-hidden="true" /> 读取芯片选项
              </button>
              <button
                class="fc-btn warn"
                @click="startTask('erase')"
                :disabled="isFlashing || !selectedPort"
              >
                <Eraser :size="16" aria-hidden="true" /> 擦除芯片
              </button>
              <button
                v-if="isFlashing"
                class="fc-btn stop"
                @click="cancelTask"
              >
                <Square :size="16" aria-hidden="true" /> 停止
              </button>
            </div>

            <div class="fc-log-box" ref="logBoxRef">
              <div v-if="flashLogs.length === 0" class="fc-log-empty">
                提示：点击“开始烧录程序”或“检测芯片”后，请将黄线 (5V/VCC) 拔下再插上，触发芯片冷启动。
              </div>
              <div
                v-for="(item, idx) in flashLogs"
                :key="idx"
                class="fc-log-line"
                :class="item.stream"
              >
                {{ item.line }}
              </div>
            </div>
          </div>

          <div class="section-title" style="margin-top: 20px">STC 冷启动烧录步骤</div>
          <ol class="step-list">
            <li v-for="(s, i) in selectedChip.steps" :key="i">{{ s }}</li>
          </ol>

          <div class="chip-meta-row">
            <span>工作电压：{{ selectedChip.voltage }}</span>
            <span>波特率建议：{{ selectedChip.baudHint }}</span>
          </div>
        </section>
      </div>
    </div>

    <!-- 3D Installation & Wiring Demo View -->
    <div v-else class="demo-3d-body">
      <aside class="demo-sidebar">
        <div class="sidebar-block">
          <div class="sb-label">已选芯片</div>
          <n-select
            v-model:value="selectedChipId"
            :options="chipOptions"
            size="small"
            @update:value="onChipSelectChange"
          />
        </div>

        <div class="sidebar-block">
          <div class="sb-label">烧录座规格</div>
          <n-select
            v-model:value="selectedModeId"
            :options="modeOptions"
            size="small"
          />
          <p class="sb-note">{{ selectedMode.note }}</p>
        </div>

        <div class="sidebar-block">
          <div class="sb-label">4 根杜邦线对应关系</div>
          <div class="sb-wire-list">
            <div v-for="w in selectedMode.wires" :key="w.id" class="sb-wire-item">
              <div class="sb-wire-head">
                <span class="wire-dot" :style="{ background: w.color }" />
                <span>USB <strong>{{ w.usbPin }}</strong> ({{ w.wireColorName }})</span>
                <span class="arrow">→</span>
                <span>Pin {{ w.chipPin }} ({{ w.chipPinName }})</span>
              </div>
              <div class="sb-wire-pos">{{ w.backPosText }}</div>
            </div>
          </div>
        </div>
      </aside>

      <main class="demo-viewport">
        <Flash3DViewer :chip="selectedChip" :socket-mode="selectedMode" />
      </main>
    </div>
  </div>
</template>

<script setup>
import { ArrowLeft, ClipboardList, RefreshCw, Search, Zap, Eraser, Box, TriangleAlert, Cpu, Download, Square } from 'lucide-vue-next';
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { NSelect } from 'naive-ui';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { FLASH_CHIPS } from '../data/flashChips.js';
import Flash3DViewer from './Flash3DViewer.vue';

defineEmits(['back']);

const selectedChipId = ref(FLASH_CHIPS[0].id);
const selectedModeId = ref(FLASH_CHIPS[0].socketModes[0].id);
const show3D = ref(false);

const serialPorts = ref([]);
const selectedPort = ref(null);
const selectedBaud = ref(115200);

const portOptions = computed(() => serialPorts.value.map((p) => ({ label: p, value: p })));
const baudOptions = [
  { label: '115200 (稳妥)', value: 115200 },
  { label: '230400', value: 230400 },
  { label: '460800', value: 460800 },
  { label: '921600', value: 921600 },
  { label: '1152000 (高速)', value: 1152000 },
];
const chipOptions = computed(() => FLASH_CHIPS.map((c) => ({ label: c.name, value: c.id })));
const modeOptions = computed(() =>
  selectedChip.value.socketModes.map((m) => ({ label: m.socketName, value: m.id }))
);
// 复位脚选项：io = 用作普通 I/O（写入 reset_pin_enabled=false），rst = 用作复位脚，keep = 不修改
const resetPinMode = ref('io');
const resetPinOptions = [
  { label: '用作 I/O 口（推荐，用 stcgal 烧录）', value: 'io' },
  { label: '用作复位脚 RST（用 stcgal 烧录）', value: 'rst' },
  { label: '不修改（沿用芯片原设置，用 stc8prog 烧录）', value: 'keep' },
];
// 0 表示保持芯片当前频率
const ircFreq = ref(0);
const ircFreqOptions = [
  { label: '保持芯片当前频率', value: 0 },
  { label: '11.0592 MHz', value: 11059200 },
  { label: '12 MHz', value: 12000000 },
  { label: '22.1184 MHz', value: 22118400 },
  { label: '24 MHz', value: 24000000 },
  { label: '27 MHz', value: 27000000 },
  { label: '30 MHz', value: 30000000 },
  { label: '33.1776 MHz', value: 33177600 },
  { label: '35 MHz', value: 35000000 },
];
const stcgalPath = ref(null);
const engineHint = computed(() => {
  const freq = ircFreq.value ? '，并把 IRC 校准到所选频率' : '，IRC 频率保持不变';
  if (resetPinMode.value === 'keep') {
    return `烧录引擎：stc8prog。只写程序${freq}；复位脚保持芯片原设置（若原来是 RST，P5.4 不受程序控制）。`;
  }
  const pin = resetPinMode.value === 'io' ? 'P5.4 设为普通 I/O' : 'P5.4 设为复位脚 RST';
  return `烧录引擎：stcgal。写程序，同时把${pin}${freq}。`;
});
const hexFileName = ref('');
const hexContent = ref('');
const isFlashing = ref(false);
const flashLogs = ref([]);
const logBoxRef = ref(null);

let unlistenLog = null;
let unlistenDone = null;

const isTauriEnv = () => typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);

const hexSizeLabel = computed(() => {
  const bytes = new Blob([hexContent.value]).size;
  return bytes > 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
});

function appendLog(stream, line) {
  const cleanLine = String(line).replace(/\x1b\[[0-9;]*m/g, '');
  flashLogs.value.push({ stream, line: cleanLine });
  nextTick(() => {
    if (logBoxRef.value) {
      logBoxRef.value.scrollTop = logBoxRef.value.scrollHeight;
    }
  });
}

async function refreshPorts() {
  if (!isTauriEnv()) {
    appendLog('stderr', '当前为浏览器预览模式，串口烧录需在 Tauri 桌面端中运行。');
    return;
  }
  try {
    const ports = await invoke('list_serial_ports');
    serialPorts.value = ports || [];
    if (ports.length > 0 && !ports.includes(selectedPort.value)) {
      selectedPort.value = ports[0];
    }
  } catch (err) {
    appendLog('stderr', `获取串口失败: ${err}`);
  }
}

function onHexFileChange(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  hexFileName.value = file.name;
  const reader = new FileReader();
  reader.onload = () => {
    hexContent.value = String(reader.result || '');
  };
  reader.readAsText(file);
}

async function startTask(action) {
  if (!isTauriEnv()) {
    appendLog('stderr', '请在 Tauri 桌面端运行以使用串口烧录功能。');
    return;
  }
  const useStcgal = action === 'options' || (action === 'flash' && resetPinMode.value !== 'keep');
  if (useStcgal && !stcgalPath.value) {
    appendLog('stderr', '需要 stcgal 才能设置复位脚选项，请先点击“安装 stcgal”，或把复位脚选为“不修改”。');
    return;
  }
  flashLogs.value = [];
  isFlashing.value = true;
  const actionLabel =
    { flash: '烧录固件', erase: '擦除芯片', info: '检测芯片', options: '读取芯片选项' }[action] || action;
  appendLog(
    'status',
    `>>> 开始${actionLabel} (${selectedPort.value} @ ${selectedBaud.value}，引擎：${useStcgal ? 'stcgal' : 'stc8prog'})...`
  );
  if (action === 'flash') appendLog('status', `>>> ${engineHint.value}`);
  appendLog('status', '>>> 请拔插 VCC (黄线) 触发冷启动，等待芯片握手...');

  try {
    await invoke('run_stc_task', {
      port: selectedPort.value,
      baud: selectedBaud.value,
      action,
      hexContent: action === 'flash' ? hexContent.value : null,
      ircFreq: action === 'flash' && ircFreq.value ? ircFreq.value : null,
      resetPin: action === 'flash' ? resetPinMode.value : null,
      protocol: selectedChip.value.stcgalProtocol || 'auto',
    });
  } catch (err) {
    isFlashing.value = false;
    appendLog('stderr', `启动失败: ${err}`);
  }
}

async function refreshStcgal() {
  if (!isTauriEnv()) return;
  try {
    stcgalPath.value = (await invoke('stcgal_status')) || null;
  } catch {
    stcgalPath.value = null;
  }
}

async function installStcgal() {
  if (!isTauriEnv()) {
    appendLog('stderr', '请在 Tauri 桌面端运行以安装 stcgal。');
    return;
  }
  flashLogs.value = [];
  isFlashing.value = true;
  installingStcgal = true;
  appendLog('status', '>>> 正在安装 stcgal（需要联网，约 10–30 秒）...');
  try {
    await invoke('install_stcgal');
  } catch (err) {
    isFlashing.value = false;
    installingStcgal = false;
    appendLog('stderr', `安装失败: ${err}`);
  }
}

let installingStcgal = false;

async function cancelTask() {
  if (!isTauriEnv()) return;
  try {
    await invoke('cancel_stc_task');
  } catch (err) {
    appendLog('stderr', `取消失败: ${err}`);
  }
}

onMounted(async () => {
  await refreshPorts();
  await refreshStcgal();
  if (isTauriEnv()) {
    unlistenLog = await listen('flash-log', (event) => {
      const { stream, line } = event.payload || {};
      if (line) appendLog(stream || 'stdout', line);
    });
    unlistenDone = await listen('flash-done', (event) => {
      const { success, message } = event.payload || {};
      isFlashing.value = false;
      appendLog(success ? 'success' : 'stderr', `>>> ${message || (success ? '完成' : '失败')}`);
      if (installingStcgal) {
        installingStcgal = false;
        refreshStcgal().then(() => {
          appendLog(
            stcgalPath.value ? 'success' : 'stderr',
            stcgalPath.value ? `>>> stcgal 已安装: ${stcgalPath.value}` : '>>> 未检测到 stcgal，请查看上方日志'
          );
        });
      }
    });
  }
});

onBeforeUnmount(() => {
  if (unlistenLog) unlistenLog();
  if (unlistenDone) unlistenDone();
  if (isFlashing.value && isTauriEnv()) {
    invoke('cancel_stc_task').catch(() => {});
  }
});

const selectedChip = computed(
  () => FLASH_CHIPS.find((c) => c.id === selectedChipId.value) || FLASH_CHIPS[0]
);

const selectedMode = computed(
  () =>
    selectedChip.value.socketModes.find((m) => m.id === selectedModeId.value) ||
    selectedChip.value.socketModes[0]
);

function selectChip(id) {
  selectedChipId.value = id;
  const chip = FLASH_CHIPS.find((c) => c.id === id);
  if (chip && chip.socketModes.length > 0) {
    selectedModeId.value = chip.socketModes[0].id;
  }
}

function onChipSelectChange() {
  selectChip(selectedChipId.value);
}
</script>

<style scoped>
.flash-shell {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-dark);
  color: var(--text-primary);
  overflow: hidden;
}

.flash-header {
  height: 64px;
  padding: 0 20px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.back-btn,
.mode-switch-btn {
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: 13px;
  padding: 6px 12px;
  border-radius: 8px;
  cursor: pointer;
}

.back-btn:hover,
.mode-switch-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.header-badge { font-size: 16px; font-weight: 700; }

.header-sub {
  font-size: 13px;
  color: var(--text-secondary);
}

.setup-body {
  flex: 1;
  overflow-y: auto;
  padding: 24px;
  display: flex;
  justify-content: center;
}

.setup-container {
  width: 100%;
  max-width: 1120px;
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 20px;
  align-items: start;
}

@media (max-width: 900px) {
  .setup-container {
    grid-template-columns: 1fr;
  }
}

.panel-card {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 20px;
}

.section-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 12px;
}

.chip-list,
.mode-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.chip-option,
.mode-option {
  text-align: left;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  cursor: pointer;
  color: inherit;
  transition: border-color 0.15s, background 0.15s;
}

.chip-option.active,
.mode-option.active {
  border-color: var(--accent);
  background: rgba(56, 189, 248, 0.1);
}

.chip-opt-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.chip-name {
  font-size: 15px;
  font-weight: 700;
}

.chip-pkg {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 99px;
  background: rgba(56, 189, 248, 0.16);
  color: var(--accent);
}

.chip-desc,
.mode-note {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.mode-label {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 4px;
}

.demo-3d-btn {
  margin-top: 18px;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  background: linear-gradient(135deg, rgba(56, 189, 248, 0.2), rgba(245, 158, 11, 0.18));
  border: 1px solid rgba(56, 189, 248, 0.6);
  border-radius: 12px;
  padding: 14px 16px;
  cursor: pointer;
  color: inherit;
  transition: transform 0.15s, box-shadow 0.15s;
}

.demo-3d-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 26px rgba(56, 189, 248, 0.2);
}

.demo-3d-icon {
  font-size: 28px;
}

.demo-3d-text {
  flex: 1;
}

.demo-3d-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--text-primary);
}

.demo-3d-sub {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
}

.demo-3d-arrow {
  font-size: 14px;
  font-weight: 700;
  color: var(--accent);
}

.warn-banner {
  font-size: 12px;
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.35);
  color: #fde68a;
  padding: 8px 12px;
  border-radius: 8px;
  margin-bottom: 12px;
}

.wire-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.wire-table th,
.wire-table td {
  text-align: left;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
}

.wire-table th {
  color: var(--text-secondary);
  font-weight: 600;
}

.wire-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-right: 6px;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.step-list {
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.75;
  color: var(--text-secondary);
}

.chip-meta-row {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 12px;
  color: var(--text-secondary);
}

/* 3D View Layout */
.demo-3d-body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.demo-sidebar {
  width: 300px;
  flex-shrink: 0;
  background: var(--bg-panel);
  border-right: 1px solid var(--border);
  padding: 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.sidebar-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sb-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary);
}

.sb-select {
  width: 100%;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: 13px;
  padding: 7px 10px;
  border-radius: 8px;
}

.sb-note {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.sb-wire-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sb-wire-item {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
}

.sb-wire-head {
  display: flex;
  align-items: center;
  gap: 4px;
}

.sb-wire-head .arrow {
  color: var(--text-secondary);
}

.sb-wire-pos {
  margin-top: 3px;
  font-size: 11px;
  color: var(--accent);
}

.demo-viewport {
  flex: 1;
  min-width: 0;
  height: 100%;
}

/* Flash Console Box */
.flash-console-box {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.fc-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.fc-field {
  flex: 1;
  min-width: 180px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fc-baud {
  flex: 0 0 160px;
  min-width: 140px;
}

.fc-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}

.fc-port-row,
.fc-file-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.fc-select {
  flex: 1;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: 12px;
  padding: 7px 10px;
  border-radius: 6px;
}

.fc-mini-btn,
.fc-file-btn {
  border: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text-primary);
  font-size: 12px;
  padding: 7px 10px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
}

.fc-mini-btn:hover,
.fc-file-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.fc-file-name {
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fc-engine-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  min-width: 0;
}

.fc-engine.ok {
  color: #4ade80;
  white-space: nowrap;
}

.fc-engine.warn {
  color: #fbbf24;
}

.fc-engine-path {
  color: var(--text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fc-hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
  margin-top: -4px;
}

.fc-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.fc-btn {
  border: 1px solid var(--border);
  background: var(--bg-panel);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
  padding: 8px 14px;
  border-radius: 8px;
  cursor: pointer;
}

.fc-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.fc-btn.primary {
  background: rgba(56, 189, 248, 0.2);
  border-color: rgba(56, 189, 248, 0.65);
  color: var(--accent);
}

.fc-btn.warn {
  border-color: rgba(245, 158, 11, 0.45);
  color: #fbbf24;
}

.fc-btn.stop {
  background: rgba(239, 68, 68, 0.2);
  border-color: rgba(239, 68, 68, 0.6);
  color: #fca5a5;
}

.fc-log-box {
  background: #090d14;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  height: 145px;
  overflow-y: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.6;
}

.fc-log-empty {
  color: #64748b;
}

.fc-log-line.stdout {
  color: #cbd5e1;
}

.fc-log-line.stderr {
  color: #fca5a5;
}

.fc-log-line.status {
  color: #38bdf8;
}

.fc-log-line.success {
  color: #4ade80;
  font-weight: 700;
}
</style>
