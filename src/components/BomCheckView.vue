<template>
  <div class="bom-shell">
    <!-- Topbar -->
    <header class="bom-topbar">
      <div class="topbar-left">
        <button class="btn-back" @click="$emit('back')"><ArrowLeft :size="16" aria-hidden="true" /> 返回</button>
        <h1 class="topbar-title"><ClipboardList :size="16" aria-hidden="true" /> 新板 BOM 核对与增购</h1>
        <div v-if="checkedRows.length" class="topbar-pills">
          <span class="pill">共 {{ checkedRows.length }} 种器件</span>
          <span class="pill ok">充足 {{ okCount }} 种</span>
          <span class="pill" :class="{ warn: purchaseCount > 0 }">需增购 {{ purchaseCount }} 种</span>
          <span v-if="totalPurchaseQty > 0" class="pill accent">合计增购 {{ totalPurchaseQty }} 个</span>
        </div>
      </div>

      <div class="topbar-actions">
        <input
          ref="fileInputRef"
          type="file"
          accept=".xls,.xlsx,.csv"
          class="hidden-file"
          @change="handleFileChange"
        />
        <button class="btn-secondary" @click="triggerUpload">
          <Upload :size="16" aria-hidden="true" /> {{ parsedBom ? '重新上传 BOM' : '上传新板 BOM' }}
        </button>
        <button
          class="btn-primary"
          :disabled="purchaseCount === 0"
          @click="handleExport"
        >
          <Download :size="16" aria-hidden="true" /> 导出增购 BOM
        </button>
      </div>
    </header>

    <div v-if="toastMsg" class="toast-banner" :class="toastType">
      {{ toastMsg }}
    </div>

    <!-- Config & Filter Bar -->
    <section class="config-bar">
      <div class="config-group">
        <label class="cfg-label">
          <span>制作套数</span>
          <input v-model.number="boardCount" type="number" min="1" max="999" class="cfg-input" />
        </label>
        <label class="cfg-label" title="库存或预计剩余低于该数量时自动列入增购清单">
          <span>安全库存下限（低于此数增购）</span>
          <input v-model.number="minThreshold" type="number" min="1" max="9999" class="cfg-input" />
        </label>
        <label class="cfg-label">
          <span>判定方式</span>
          <n-select
            v-model:value="checkMode"
            :options="checkModeOptions"
            size="small"
            style="width: 245px"
          />
        </label>
      </div>

      <div v-if="checkedRows.length" class="filter-group">
        <input
          v-model="searchQuery"
          type="text"
          class="search-input" aria-label="搜索元器件"
          placeholder="搜索 C编号 / 型号 / 封装 / 位号..."
        />
        <div class="filter-tabs">
          <button
            v-for="tab in filterTabs"
            :key="tab.key"
            class="tab-btn"
            :aria-pressed="activeFilter === tab.key"
            :class="{ active: activeFilter === tab.key }"
            @click="activeFilter = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>
      </div>
    </section>

    <!-- Main Content -->
    <main
      class="bom-main"
      :class="{ dragging: isDragging }"
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="handleDrop"
    >
      <!-- Empty / Upload Prompt -->
      <div v-if="!parsedBom" class="upload-empty">
        <div class="upload-card" @click="triggerUpload">
          <div class="upload-icon"><FileSpreadsheet :size="36" aria-hidden="true" /></div>
          <h2>上传新设计的 PCB BOM 清单</h2>
          <p>
            支持拖入或点击选择 <strong>.xlsx / .xls / .csv</strong> 文件<br />
            自动兼容「立创商城 BOM」与「嘉立创 EDA 导出 BOM」格式
          </p>
          <div class="rule-tip">
            将核对本地 {{ inventoryCount }} 种器件。库存不足或{{ checkMode === 'after_deduct' ? '焊接后剩余' : '当前库存' }}低于
            <strong>{{ minThreshold }} 个</strong> 的器件会列入增购清单。
          </div>
          <button class="btn-primary big-btn" type="button">选择 BOM 文件</button>
        </div>
      </div>

      <!-- Comparison Table -->
      <div v-else class="table-wrap">
        <div class="file-meta-bar">
          <span>当前文件：<strong>{{ parsedBom.fileName }}</strong>（工作表：{{ parsedBom.sheetName }}）</span>
          <span class="meta-hint">提示：可直接修改右侧「增购数量」，再点击右上角导出 Excel</span>
        </div>

        <div v-if="filteredRows.length === 0" class="no-match">
          当前筛选条件下没有匹配的元器件
        </div>

        <table v-else class="bom-table">
          <thead>
            <tr>
              <th>#</th>
              <th>元器件 / 型号</th>
              <th>C编号</th>
              <th>封装</th>
              <th>位号</th>
              <th class="num-col">单套用量</th>
              <th class="num-col">需求总量</th>
              <th class="num-col">当前库存</th>
              <th class="num-col">预计剩余</th>
              <th>核对状态</th>
              <th class="num-col">增购数量</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in filteredRows"
              :key="row.index"
              :class="{ 'row-buy': row.needsPurchase, 'row-ok': !row.needsPurchase }"
            >
              <td class="td-idx">{{ row.index }}</td>
              <td>
                <div class="td-model">{{ row.model || '-' }}</div>
                <div v-if="row.spec" class="td-spec" :title="row.spec">{{ row.spec }}</div>
              </td>
              <td>
                <span v-if="row.lcscCode" class="lcsc-tag">{{ row.lcscCode }}</span>
                <span v-else class="muted">-</span>
              </td>
              <td>
                <span class="fp-tag">{{ row.footprint || '-' }}</span>
              </td>
              <td class="td-des" :title="row.designator">{{ row.designator || '-' }}</td>
              <td class="num-col">{{ row.qtyPerBoard }}</td>
              <td class="num-col"><strong>{{ row.totalNeed }}</strong></td>
              <td class="num-col">
                <span v-if="row.matchedItem" :class="{ 'txt-warn': row.currentStock < minThreshold }">
                  {{ row.currentStock }}
                </span>
                <span v-else class="txt-missing">无记录</span>
              </td>
              <td class="num-col">
                <span
                  :class="{
                    'txt-danger': row.remainingAfter < 0,
                    'txt-warn': row.remainingAfter >= 0 && row.remainingAfter < minThreshold,
                    'txt-ok': row.remainingAfter >= minThreshold,
                  }"
                >
                  {{ row.matchedItem ? row.remainingAfter : -row.totalNeed }}
                </span>
              </td>
              <td>
                <span class="status-badge" :class="row.needsPurchase ? 'buy' : 'ok'">
                  {{ row.reason }}
                </span>
              </td>
              <td class="num-col">
                <input
                  v-model.number="row.purchaseQty"
                  type="number"
                  min="0"
                  class="qty-edit-input"
                  :class="{ active: row.purchaseQty > 0 }"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>
  </div>
</template>

<script setup>
import { ArrowLeft, Upload, Download, ClipboardList, FileSpreadsheet } from 'lucide-vue-next';
import { ref, computed, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { useInventoryStore } from '../store/inventoryStore.js';
import { parseBomExcel, checkBomAgainstInventory, exportPurchaseBomExcel } from '../utils/bomChecker.js';

defineEmits(['back']);

const { state } = useInventoryStore();
const inventoryCount = computed(() => state.inventory.length);

const fileInputRef = ref(null);
const isDragging = ref(false);
const parsedBom = ref(null);
const checkedRows = ref([]);

const boardCount = ref(1);
const minThreshold = ref(5);
const checkMode = ref('after_deduct');
const checkModeOptions = computed(() => [
  { label: `做完新板后剩余 < ${minThreshold.value} 个即增购`, value: 'after_deduct' },
  { label: `当前库存 < ${minThreshold.value} 个或不足即增购`, value: 'current_stock' },
]);
const searchQuery = ref('');
const activeFilter = ref('all');

const toastMsg = ref('');
const toastType = ref('info');

function showToast(msg, type = 'info') {
  toastMsg.value = msg;
  toastType.value = type;
  setTimeout(() => {
    if (toastMsg.value === msg) toastMsg.value = '';
  }, 3600);
}

function runCheck() {
  if (!parsedBom.value) {
    checkedRows.value = [];
    return;
  }
  checkedRows.value = checkBomAgainstInventory(parsedBom.value.items, state.inventory, {
    boardCount: boardCount.value,
    minThreshold: minThreshold.value,
    mode: checkMode.value,
  });
}

watch([boardCount, minThreshold, checkMode, () => state.inventory], runCheck, { deep: true });

function triggerUpload() {
  fileInputRef.value?.click();
}

async function processFile(file) {
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    parsedBom.value = parseBomExcel(buf, file.name);
    runCheck();
    activeFilter.value = 'all';
    showToast(`已解析 ${parsedBom.value.items.length} 种元器件，其中 ${purchaseCount.value} 种需要增购`, 'success');
  } catch (err) {
    showToast(err.message || '解析 BOM 失败，请检查文件格式', 'error');
  }
}

function handleFileChange(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  processFile(file);
}

function handleDrop(e) {
  isDragging.value = false;
  const file = e.dataTransfer?.files?.[0];
  if (file) processFile(file);
}

const okCount = computed(() => checkedRows.value.filter((r) => !r.needsPurchase).length);
const purchaseCount = computed(() => checkedRows.value.filter((r) => (Number(r.purchaseQty) || 0) > 0).length);
const totalPurchaseQty = computed(() =>
  checkedRows.value.reduce((sum, r) => sum + Math.max(0, Number(r.purchaseQty) || 0), 0)
);
const unmatchedCount = computed(() => checkedRows.value.filter((r) => !r.matchedItem).length);

const filterTabs = computed(() => [
  { key: 'all', label: `全部 (${checkedRows.value.length})` },
  { key: 'buy', label: `需增购 (${purchaseCount.value})` },
  { key: 'ok', label: `充足 (${okCount.value})` },
  { key: 'unmatched', label: `无库存记录 (${unmatchedCount.value})` },
]);

const filteredRows = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return checkedRows.value.filter((r) => {
    if (activeFilter.value === 'buy' && (Number(r.purchaseQty) || 0) <= 0) return false;
    if (activeFilter.value === 'ok' && r.needsPurchase) return false;
    if (activeFilter.value === 'unmatched' && r.matchedItem) return false;
    if (!q) return true;
    const text = `${r.lcscCode} ${r.model} ${r.spec} ${r.footprint} ${r.designator} ${r.brand}`.toLowerCase();
    return text.includes(q);
  });
});

async function handleExport() {
  try {
    const saved = await exportPurchaseBomExcel(checkedRows.value, {
      fileName: parsedBom.value?.fileName,
    });
    if (!saved) return;
    showToast(`已导出至：${saved}`, 'success');
  } catch (err) {
    showToast(err.message || '导出失败', 'error');
  }
}
</script>

<style scoped>
.bom-shell {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-dark);
  color: var(--text-primary);
  overflow: hidden;
}

.bom-topbar {
  flex-wrap:wrap;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 22px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.topbar-title {
  font-size: 18px;
  font-weight: 700;
}

.topbar-pills {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pill {
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 99px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}

.pill.ok {
  color: #4ade80;
  border-color: rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.12);
}

.pill.warn {
  color: #fbbf24;
  border-color: rgba(245, 158, 11, 0.4);
  background: rgba(245, 158, 11, 0.14);
}

.pill.accent {
  color: var(--accent);
  border-color: rgba(56, 189, 248, 0.35);
  background: rgba(56, 189, 248, 0.12);
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.hidden-file {
  display: none;
}

.btn-back,
.btn-secondary,
.btn-primary {
  border-radius: 8px;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid var(--border);
  transition: all 0.15s ease;
}

.btn-back,
.btn-secondary {
  background: var(--bg-card);
  color: var(--text-primary);
}

.btn-back:hover,
.btn-secondary:hover {
  border-color: var(--accent);
}

.btn-primary {
  background: var(--accent);
  color: #082f49;
  border-color: var(--accent);
}

.btn-primary:hover:not(:disabled) {
  filter: brightness(1.08);
}

.btn-primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.toast-banner {
  padding: 9px 22px;
  font-size: 13px;
  font-weight: 600;
  background: rgba(56, 189, 248, 0.15);
  border-bottom: 1px solid rgba(56, 189, 248, 0.35);
  color: var(--accent);
}

.toast-banner.success {
  background: rgba(34, 197, 94, 0.15);
  border-bottom-color: rgba(34, 197, 94, 0.35);
  color: #4ade80;
}

.toast-banner.error {
  background: rgba(239, 68, 68, 0.16);
  border-bottom-color: rgba(239, 68, 68, 0.4);
  color: #f87171;
}

.config-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 22px;
  background: rgba(17, 24, 39, 0.75);
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.config-group {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.cfg-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.cfg-input,
.cfg-select {
  background: var(--bg-dark);
  border: 1px solid var(--border);
  color: var(--text-primary);
  border-radius: 6px;
  padding: 5px 8px;
  font-size: 13px;
}

.cfg-input {
  width: 72px;
  text-align: center;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.search-input {
  width: 240px;
  background: var(--bg-dark);
  border: 1px solid var(--border);
  color: var(--text-primary);
  border-radius: 7px;
  padding: 6px 10px;
  font-size: 13px;
}

.filter-tabs {
  display: flex;
  gap: 6px;
}

.tab-btn {
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 12px;
  cursor: pointer;
}

.tab-btn.active {
  background: rgba(56, 189, 248, 0.18);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.bom-main {
  flex: 1;
  overflow: auto;
  padding: 18px 22px;
  transition: background 0.15s;
}

.bom-main.dragging {
  background: rgba(56, 189, 248, 0.08);
}

.upload-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.upload-card {
  max-width: 540px;
  width: 100%;
  background: var(--bg-panel);
  border: 2px dashed var(--border);
  border-radius: 16px;
  padding: 40px 32px;
  text-align: center;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  transition: border-color 0.15s, transform 0.15s;
}

.upload-card:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.upload-icon {
  font-size: 46px;
}

.upload-card h2 {
  font-size: 20px;
  color: var(--text-primary);
}

.upload-card p {
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
}

.rule-tip {
  font-size: 12px;
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.3);
  border-radius: 8px;
  padding: 10px 14px;
  line-height: 1.5;
}

.big-btn {
  padding: 10px 24px;
  font-size: 14px;
  margin-top: 6px;
}

.table-wrap {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
}

.file-meta-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 16px;
  background: var(--bg-card);
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-secondary);
}

.meta-hint {
  color: var(--accent);
}

.no-match {
  padding: 40px;
  text-align: center;
  color: var(--text-secondary);
  font-size: 14px;
}

.bom-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.bom-table th {
  text-align: left;
  padding: 10px 12px;
  background: rgba(26, 34, 52, 0.8);
  color: var(--text-secondary);
  font-weight: 600;
  font-size: 12px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}

.bom-table td {
  padding: 10px 12px;
  border-bottom: 1px solid rgba(38, 49, 72, 0.6);
  vertical-align: middle;
}

.bom-table tr.row-buy {
  background: rgba(245, 158, 11, 0.05);
}

.bom-table tr:hover {
  background: rgba(56, 189, 248, 0.06);
}

.num-col {
  text-align: right !important;
  white-space: nowrap;
}

.td-idx {
  color: var(--text-secondary);
  font-size: 12px;
}

.td-model {
  font-weight: 600;
  color: var(--text-primary);
}

.td-spec {
  font-size: 11px;
  color: var(--text-secondary);
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.td-des {
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-secondary);
}

.lcsc-tag {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(56, 189, 248, 0.14);
  color: var(--accent);
}

.fp-tag {
  display: inline-block;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-secondary);
}

.muted {
  color: #475569;
}

.txt-ok {
  color: #4ade80;
  font-weight: 600;
}

.txt-warn {
  color: #fbbf24;
  font-weight: 600;
}

.txt-danger,
.txt-missing {
  color: #f87171;
  font-weight: 600;
}

.status-badge {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 99px;
  white-space: nowrap;
}

.status-badge.ok {
  background: rgba(34, 197, 94, 0.14);
  color: #4ade80;
}

.status-badge.buy {
  background: rgba(245, 158, 11, 0.16);
  color: #fbbf24;
}

.qty-edit-input {
  width: 68px;
  text-align: center;
  padding: 4px 6px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg-dark);
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 600;
}

.qty-edit-input.active {
  border-color: rgba(245, 158, 11, 0.6);
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.1);
}
</style>
