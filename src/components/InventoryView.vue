<template>
  <div class="inv-shell">
    <!-- Top Header Bar -->
    <header class="inv-topbar">
      <div class="topbar-left">
        <button class="btn-back" @click="$emit('back')"><ArrowLeft :size="16" aria-hidden="true" /> 首页</button>
        <h1 class="topbar-title"><Boxes :size="16" aria-hidden="true" /> 元器件库存管理</h1>
        <div class="topbar-pills">
          <span class="pill">{{ totalKinds }} 种器件</span>
          <span class="pill accent">总计 {{ totalPieces }} 个</span>
          <span v-if="lowStockCount > 0" class="pill warn">{{ lowStockCount }} 项低库存</span>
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
        <button class="btn-primary" @click="triggerImport">
          <Upload :size="16" aria-hidden="true" /> 导入立创订单
        </button>
        <button class="btn-secondary" @click="$emit('open-bom-check')">
          <ClipboardList :size="16" aria-hidden="true" /> BOM 核对
        </button>
        <button class="btn-success" @click="openAddModal()">
          <Plus :size="16" aria-hidden="true" /> 新增元器件
        </button>
        <button
          class="btn-secondary"
          :class="{ active: showLogsDrawer }"
          @click="showLogsDrawer = !showLogsDrawer"
        >
          <History :size="16" aria-hidden="true" /> 出入库流水 ({{ state.logs.length }})
        </button>
      </div>
    </header>

    <!-- Toast Notification -->
    <div v-if="toastMsg" class="toast-banner" :class="toastType">
      {{ toastMsg }}
    </div>

    <!-- Main Body -->
    <div class="inv-body">
      <!-- Left/Center Inventory Table -->
      <div class="inv-main">
        <div class="toolbar">
          <input
            v-model="searchQuery"
            type="text"
            class="search-input" aria-label="搜索元器件"
            placeholder="搜索 C编号 / 型号 / 品牌 / 封装 / 规格 / 料盒位置 / 来源..."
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

        <div v-if="filteredItems.length === 0" class="empty-table">
          <div class="empty-icon"><PackageOpen :size="36" aria-hidden="true" /></div>
          <h3>{{ state.inventory.length === 0 ? '库存暂无元器件' : '未找到匹配的元器件' }}</h3>
          <p v-if="state.inventory.length === 0">
            导入立创订单批量入库，或手动添加元器件。
          </p>
          <button v-if="!state.inventory.length" class="btn-primary" @click="triggerImport">导入立创订单</button>
          <button v-else class="btn-secondary" @click="searchQuery = ''; activeFilter = 'all'">清除筛选</button>
        </div>

        <div v-else class="table-wrap">
          <table class="inv-table">
            <thead>
              <tr>
                <th>元器件</th>
                <th>封装</th>
                <th>规格描述</th>
                <th>来源</th>
                <th>位置</th>
                <th>库存数量</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in filteredItems"
                :key="item.id"
                :class="{
                  selected: selectedItem?.id === item.id,
                  low: (item.quantity || 0) <= (item.minStock ?? 5),
                }"
                tabindex="0"
                @keydown.enter.self="selectItem(item)"
                @click="selectItem(item)"
              >
                <td>
                  <div class="cell-comp">
                    <img
                      v-if="item.images?.length"
                      :src="item.images[0]"
                      class="thumb-img"
                      alt=""
                    />
                    <div v-else class="thumb-placeholder">件</div>
                    <div class="comp-meta">
                      <div class="comp-top">
                        <span class="comp-model" :title="item.model || item.name">{{ item.model || item.name || '-' }}</span>
                        <span v-if="item.lcscCode" class="lcsc-tag">{{ item.lcscCode }}</span>
                      </div>
                      <div class="comp-brand">{{ item.brand || '-' }}</div>
                    </div>
                  </div>
                </td>
                <td>
                  <span class="fp-tag">{{ item.footprint || '-' }}</span>
                </td>
                <td class="cell-spec" :title="item.name">{{ item.name || '-' }}</td>
                <td>
                  <span class="src-tag">{{ item.source || '-' }}</span>
                </td>
                <td>
                  <span class="loc-tag">{{ item.location || '未设置' }}</span>
                </td>
                <td @click.stop>
                  <div class="qty-control">
                    <button class="qty-btn" :aria-label="`${item.model || item.name} 出库 1 个`" @click="adjustStock(item.id, -1, '手动出库')">-</button>
                    <span
                      class="qty-num"
                      :class="{
                        zero: (item.quantity || 0) === 0,
                        low: (item.quantity || 0) > 0 && (item.quantity || 0) <= (item.minStock ?? 5),
                      }"
                    >
                      {{ item.quantity }}
                    </span>
                    <button class="qty-btn" :aria-label="`${item.model || item.name} 入库 1 个`" @click="adjustStock(item.id, 1, '手动入库')">+</button>
                  </div>
                </td>
                <td @click.stop>
                  <div class="row-actions">
                    <button class="act-btn" @click="openEditModal(item)">编辑</button>
                    <button class="act-btn danger" @click="confirmDelete(item)">删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Right Side: Selected Component Detail & Parameters OR Logs -->
      <aside v-if="selectedItem || showLogsDrawer" class="inv-detail">
        <template v-if="showLogsDrawer">
          <div class="detail-head">
            <h3><History :size="16" aria-hidden="true" /> 出入库流水记录</h3>
            <button class="close-btn" aria-label="关闭" @click="showLogsDrawer = false">关闭</button>
          </div>
          <div v-if="state.logs.length === 0" class="detail-empty">暂无出入库记录</div>
          <div v-else class="log-feed">
            <div v-for="log in state.logs" :key="log.id" class="log-item">
              <div class="log-item-top">
                <span class="log-item-title">{{ log.title }}</span>
                <span class="log-item-time">{{ formatTime(log.time) }}</span>
              </div>
              <div class="log-item-detail">{{ log.detail }}</div>
            </div>
          </div>
        </template>

        <template v-else-if="selectedItem">
          <div class="detail-head">
            <div>
              <div class="detail-badges">
                <span v-if="selectedItem.lcscCode" class="lcsc-tag">{{ selectedItem.lcscCode }}</span>
                <span v-if="selectedItem.category" class="cat-tag">{{ selectedItem.category }}</span>
              </div>
              <h3 class="detail-model">{{ selectedItem.model || selectedItem.name }}</h3>
              <div class="detail-sub">
                {{ selectedItem.brand || '-' }} · {{ selectedItem.footprint || '-' }}
              </div>
            </div>
            <div class="row-actions">
              <button class="act-btn" @click="openEditModal(selectedItem)">编辑</button>
              <button class="act-btn" aria-label="关闭详情" @click="selectedItem = null">关闭</button>
            </div>
          </div>

          <!-- Quick Stock Adjust -->
          <div class="stock-box">
            <div class="stock-row">
              <span>当前库存</span>
              <strong class="stock-big">{{ selectedItem.quantity }} {{ selectedItem.unit || '个' }}</strong>
            </div>
            <div class="quick-adjust-btns">
              <button @click="adjustStock(selectedItem.id, -5, '批量出库')">-5</button>
              <button @click="adjustStock(selectedItem.id, -1, '手动出库')">-1</button>
              <button @click="adjustStock(selectedItem.id, 1, '手动入库')">+1</button>
              <button @click="adjustStock(selectedItem.id, 5, '批量入库')">+5</button>
              <button @click="adjustStock(selectedItem.id, 10, '批量入库')">+10</button>
            </div>
            <div v-if="selectedItem.unitPrice || selectedItem.location || selectedItem.source" class="meta-line">
              <span v-if="selectedItem.source">来源: {{ selectedItem.source }}</span>
              <span v-if="selectedItem.unitPrice">单价: {{ selectedItem.unitPrice }}</span>
              <span v-if="selectedItem.location">位置: {{ selectedItem.location }}</span>
            </div>
          </div>

          <!-- Images -->
          <div v-if="selectedItem.images?.length" class="detail-card">
            <div class="card-title">实物图片</div>
            <div class="img-gallery">
              <img v-for="(img, idx) in selectedItem.images" :key="idx" :src="img" alt="" />
            </div>
          </div>

          <!-- Parameters -->
          <div class="detail-card">
            <div class="card-title">元器件参数</div>
            <div v-if="selectedItem.name" class="spec-summary">{{ selectedItem.name }}</div>
            <table v-if="selectedItem.params?.length" class="param-table">
              <tbody>
                <tr v-for="(p, idx) in selectedItem.params" :key="idx">
                  <td class="p-key">{{ p.name || p.nameEn }}</td>
                  <td class="p-val">{{ p.value }}</td>
                </tr>
              </tbody>
            </table>
            <div v-else class="no-params">
              暂无详细电气参数
              <button
                v-if="selectedItem.lcscCode || selectedItem.model"
                class="mini-btn"
                style="margin-left: 8px"
                @click="handleEnrichItem(selectedItem)"
              >
                <RefreshCw :size="16" aria-hidden="true" /> 获取立创详情
              </button>
            </div>
          </div>

          <!-- Orders -->
          <div v-if="selectedItem.orders?.length" class="detail-card">
            <div class="card-title">入库订单记录</div>
            <div v-for="(ord, idx) in selectedItem.orders" :key="idx" class="order-row">
              <span>{{ ord.orderNo }}</span>
              <span>+{{ ord.qty }} 个</span>
              <span class="ord-date">{{ ord.date }}</span>
            </div>
          </div>

          <div v-if="selectedItem.lcscUrl" class="detail-links">
            <a
              :href="selectedItem.lcscUrl"
              class="link-btn"
              @click.prevent="openExternalUrl(selectedItem.lcscUrl)"
            >
              <Link2 :size="16" aria-hidden="true" /> 在立创商城查看
            </a>
          </div>
        </template>

      </aside>
    </div>

    <!-- Add / Edit Modal -->
    <div v-if="showModal" class="modal-mask" @click.self="showModal = false">
      <div class="modal-card">
        <div class="modal-header">
          <h3>{{ form.id ? '编辑元器件信息' : '新增元器件' }}</h3>
          <button class="close-btn" aria-label="关闭" @click="showModal = false">✕</button>
        </div>
        <div class="modal-body">
          <div class="lcsc-import-box">
            <div class="lcsc-import-title"><Link2 :size="16" aria-hidden="true" /> 通过立创 C 编号 / 国际站链接 / 型号 自动录入参数</div>
            <div class="lcsc-import-row">
              <input
                v-model="lcscLinkInput"
                placeholder="输入 C1591、型号（如 CL10B104KB8NNNC）或 lcsc.com 链接"
                @keyup.enter="fillFromLcscLink"
              />
              <button
                type="button"
                class="mini-btn primary"
                :disabled="isFetchingLcsc"
                @click="fillFromLcscLink"
              >
                {{ isFetchingLcsc ? '获取中...' : '识别并填充' }}
              </button>
            </div>
            <div v-if="lcscFetchTip" class="lcsc-fetch-tip" :class="lcscFetchType">
              <img v-if="form.images?.length && lcscFetchType === 'ok'" :src="form.images[0]" class="lcsc-fetch-thumb" alt="" />
              <span>{{ lcscFetchTip }}</span>
            </div>
          </div>

          <div class="form-grid">
            <label class="form-field">
              <span>立创商品编号 (选填)</span>
              <div class="code-input-row">
                <input v-model="form.lcscCode" placeholder="例如 C1591" />
                <button type="button" class="mini-btn" @click="fillFromCatalog">匹配资料</button>
              </div>
            </label>
            <label class="form-field">
              <span>厂家型号 *</span>
              <input v-model="form.model" placeholder="例如 CL10B104KB8NNNC" />
            </label>
            <label class="form-field">
              <span>封装</span>
              <input v-model="form.footprint" placeholder="例如 0603 / SOP-16" />
            </label>
            <label class="form-field">
              <span>品牌</span>
              <input v-model="form.brand" placeholder="例如 SAMSUNG(三星)" />
            </label>
            <label class="form-field full">
              <span>规格 / 商品名称</span>
              <input v-model="form.name" placeholder="例如 100nF ±10% 50V 编带" />
            </label>
            <label class="form-field">
              <span>分类</span>
              <input v-model="form.category" placeholder="例如 贴片电容" />
            </label>
            <label class="form-field">
              <span>存放位置 / 料盒</span>
              <input v-model="form.location" placeholder="例如 A1-03" />
            </label>
            <label class="form-field">
              <span>来源</span>
              <input v-model="form.source" placeholder="例如 立创商城 / 淘宝 / 拆机" />
            </label>
            <label class="form-field">
              <span>库存数量 *</span>
              <input ref="qtyInputRef" v-model.number="form.quantity" type="number" min="0" />
            </label>
            <label class="form-field">
              <span>低库存预警值</span>
              <input v-model.number="form.minStock" type="number" min="0" />
            </label>
            <label class="form-field">
              <span>参考单价</span>
              <input v-model="form.unitPrice" placeholder="例如 ￥0.0243/个" />
            </label>
          </div>

          <div class="custom-params-box">
            <div class="cp-head">
              <span>自定义参数</span>
              <button type="button" class="mini-btn" @click="addParamRow">+ 添加参数</button>
            </div>
            <div v-for="(p, idx) in form.params" :key="idx" class="cp-row">
              <input v-model="p.name" placeholder="参数名 (如 耐压)" />
              <input v-model="p.value" placeholder="参数值 (如 50V)" />
              <button type="button" class="act-btn danger" @click="form.params.splice(idx, 1)">删</button>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-secondary" @click="showModal = false">取消</button>
          <button class="btn-success" @click="submitForm">保存</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ArrowLeft, Upload, ClipboardList, Boxes, Link2, Plus, History, RefreshCw, PackageOpen } from 'lucide-vue-next';
import { ref, computed, reactive, nextTick } from 'vue';
import {
  useInventoryStore,
  importOrderItems,
  upsertSingleItem,
  adjustStock,
  deleteInventoryItem,
  fetchLcscProductByInput,
  enrichInventoryItemFromLcsc,
} from '../store/inventoryStore.js';
import { parseLcscExcel } from '../utils/lcscImporter.js';
import { openExternalUrl } from '../utils/openExternal.js';

defineEmits(['back', 'open-bom-check']);

const { state, totalKinds, totalPieces, lowStockCount } = useInventoryStore();

const fileInputRef = ref(null);
const searchQuery = ref('');
const activeFilter = ref('all');
const selectedItem = ref(null);
function selectItem(item) {
  showLogsDrawer.value = false;
  selectedItem.value = item;
}
const showLogsDrawer = ref(false);
const toastMsg = ref('');
const toastType = ref('success');
const showModal = ref(false);

const form = reactive({
  id: '',
  lcscCode: '',
  model: '',
  footprint: '',
  brand: '',
  name: '',
  category: '',
  location: '',
  source: '',
  quantity: 0,
  minStock: 5,
  unitPrice: '',
  params: [],
  images: [],
  lcscUrl: '',
  pdfUrl: '',
});

const lcscLinkInput = ref('');
const isFetchingLcsc = ref(false);
const lcscFetchTip = ref('');
const lcscFetchType = ref('ok');
const qtyInputRef = ref(null);

const filterTabs = [
  { key: 'all', label: '全部' },
  { key: 'instock', label: '有库存' },
  { key: 'low', label: '低库存' },
  { key: 'empty', label: '已缺货' },
];

const filteredItems = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return state.inventory.filter((item) => {
    const qty = item.quantity || 0;
    const min = item.minStock ?? 5;
    if (activeFilter.value === 'instock' && qty <= 0) return false;
    if (activeFilter.value === 'low' && (qty === 0 || qty > min)) return false;
    if (activeFilter.value === 'empty' && qty > 0) return false;
    if (!q) return true;
    return [item.lcscCode, item.model, item.name, item.brand, item.footprint, item.category, item.location, item.source]
      .filter(Boolean)
      .some((v) => v.toLowerCase().includes(q));
  });
});

function showToast(msg, type = 'success') {
  toastMsg.value = msg;
  toastType.value = type;
  setTimeout(() => {
    if (toastMsg.value === msg) toastMsg.value = '';
  }, 4000);
}

function triggerImport() {
  fileInputRef.value?.click();
}

async function handleFileChange(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const parsed = parseLcscExcel(buf, file.name);
    const res = importOrderItems(parsed);
    showToast(
      `订单 ${parsed.orderNo} 导入成功：新增 ${res.addedCount} 种，累加 ${res.updatedCount} 种，共入库 ${res.totalQty} 个`,
      'success'
    );
  } catch (err) {
    showToast(err.message || '导入表格失败', 'error');
  }
}

function openAddModal() {
  Object.assign(form, {
    id: '',
    lcscCode: '',
    model: '',
    footprint: '',
    brand: '',
    name: '',
    category: '',
    location: '',
    source: '',
    quantity: 1,
    minStock: 5,
    unitPrice: '',
    params: [],
    images: [],
    lcscUrl: '',
    pdfUrl: '',
  });
  lcscLinkInput.value = '';
  lcscFetchTip.value = '';
  showModal.value = true;
}

function openEditModal(item) {
  Object.assign(form, {
    id: item.id,
    lcscCode: item.lcscCode || '',
    model: item.model || '',
    footprint: item.footprint || '',
    brand: item.brand || '',
    name: item.name || '',
    category: item.category || '',
    location: item.location || '',
    source: item.source || '',
    quantity: item.quantity ?? 0,
    minStock: item.minStock ?? 5,
    unitPrice: item.unitPrice || '',
    params: (item.params || []).map((p) => ({ name: p.name || p.nameEn || '', value: p.value || '' })),
    images: Array.isArray(item.images) ? [...item.images] : [],
    lcscUrl: item.lcscUrl || '',
    pdfUrl: item.pdfUrl || '',
  });
  lcscLinkInput.value = item.lcscCode || '';
  lcscFetchTip.value = '';
  showModal.value = true;
}

async function fillFromLcscLink() {
  const input = lcscLinkInput.value.trim();
  if (!input) {
    lcscFetchType.value = 'err';
    lcscFetchTip.value = '请先粘贴立创商城链接或 C 编号（例如 C1591）';
    return;
  }
  isFetchingLcsc.value = true;
  lcscFetchTip.value = '';
  try {
    const info = await fetchLcscProductByInput(input);
    form.lcscCode = info.lcscCode || form.lcscCode;
    form.model = info.model || form.model;
    form.brand = info.brand || form.brand;
    form.footprint = info.footprint || form.footprint;
    form.category = info.category || form.category;
    form.name = info.name || form.name;
    form.source = form.source || info.source || '立创商城';
    if (info.unitPrice) form.unitPrice = info.unitPrice;
    if (info.images?.length) form.images = info.images;
    if (info.lcscUrl) form.lcscUrl = info.lcscUrl;
    if (info.pdfUrl) form.pdfUrl = info.pdfUrl;
    if (info.params?.length) {
      form.params = info.params.map((p) => ({ name: p.name || p.nameEn || '', value: p.value || '' }));
    }
    lcscFetchType.value = 'ok';
    lcscFetchTip.value = `已识别 ${info.lcscCode}（${info.model || info.name}），自动填入 ${form.params.length} 项参数。请输入库存数量后保存。`;
    await nextTick();
    qtyInputRef.value?.focus();
    qtyInputRef.value?.select?.();
  } catch (err) {
    lcscFetchType.value = 'err';
    lcscFetchTip.value = err.message || '抓取立创参数失败';
  } finally {
    isFetchingLcsc.value = false;
  }
}

async function fillFromCatalog() {
  const input = form.lcscCode.trim();
  if (!input) {
    showToast('请先输入立创 C 编号或链接', 'error');
    return;
  }
  lcscLinkInput.value = input;
  await fillFromLcscLink();
  if (lcscFetchType.value === 'ok') {
    showToast(`已匹配 ${form.lcscCode} 参数`, 'success');
  } else {
    showToast(lcscFetchTip.value || '未找到该 C 编号资料', 'error');
  }
}

function addParamRow() {
  form.params.push({ name: '', value: '' });
}

function submitForm() {
  if (!form.model.trim() && !form.name.trim() && !form.lcscCode.trim()) {
    showToast('请至少填写厂家型号、规格名称或立创编号', 'error');
    return;
  }
  const cleanParams = form.params.filter((p) => p.name.trim() || p.value.trim());
  const saved = upsertSingleItem({ ...form, params: cleanParams });
  selectedItem.value = saved;
  showModal.value = false;
  showToast(form.id ? '已更新元器件信息' : '已新增元器件到库存', 'success');
}

async function handleEnrichItem(item) {
  const ok = await enrichInventoryItemFromLcsc(item);
  if (ok) {
    showToast(`已成功补全 ${item.lcscCode || item.model} 的立创图片与参数`, 'success');
  } else {
    showToast(`未能获取到 ${item.lcscCode || item.model} 的更多详情（需在桌面端联网环境运行）`, 'error');
  }
}

function confirmDelete(item) {
  deleteInventoryItem(item.id);
  if (selectedItem.value?.id === item.id) {
    selectedItem.value = null;
  }
  showToast(`已删除 ${item.model || item.lcscCode || item.name}`, 'success');
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
</script>

<style scoped>
.inv-shell {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-dark);
  overflow: hidden;
}

.inv-topbar {
  min-height: 64px;
  flex-wrap: wrap;
  padding: 12px 18px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.topbar-left,
.topbar-actions,
.topbar-pills {
  display: flex;
  align-items: center;
  gap: 10px;
}

.topbar-title {
  font-size: 16px;
  font-weight: 700;
}

.pill {
  font-size: 11px;
  padding: 3px 9px;
  border-radius: 99px;
  background: #1e293b;
  color: var(--text-secondary);
}

.pill.accent {
  background: rgba(56, 189, 248, 0.16);
  color: var(--accent);
}

.pill.warn {
  background: rgba(245, 158, 11, 0.16);
  color: #fbbf24;
}

.hidden-file {
  display: none;
}

.btn-back,
.btn-primary,
.btn-success,
.btn-secondary {
  padding: 7px 13px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #1a2234;
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}

.btn-back:hover,
.btn-secondary:hover {
  border-color: var(--accent);
}

.btn-secondary.active {
  background: rgba(56, 189, 248, 0.18);
  border-color: var(--accent);
  color: var(--accent);
}

.btn-primary {
  background: #0284c7;
  border-color: #0ea5e9;
  color: #ffffff;
}

.btn-primary:hover {
  background: #0369a1;
}

.btn-success {
  background: #16a34a;
  border-color: #22c55e;
  color: #ffffff;
}

.btn-success:hover {
  background: #15803d;
}

.toast-banner {
  padding: 9px 18px;
  font-size: 13px;
  font-weight: 500;
  background: rgba(34, 197, 94, 0.16);
  border-bottom: 1px solid rgba(34, 197, 94, 0.4);
  color: #4ade80;
}

.toast-banner.error {
  background: rgba(239, 68, 68, 0.16);
  border-bottom-color: rgba(239, 68, 68, 0.4);
  color: #f87171;
}

.inv-body {
  flex: 1;
  min-height: 0;
  display: flex;
}

.inv-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--border);
}

.toolbar {
  padding: 12px 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid var(--border);
  background: #101623;
}

.search-input {
  flex: 1;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #0f172a;
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}

.search-input:focus {
  border-color: var(--accent);
}

.filter-tabs {
  display: flex;
  gap: 6px;
}

.tab-btn {
  padding: 6px 12px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: #1a2234;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.tab-btn.active {
  background: rgba(56, 189, 248, 0.18);
  border-color: rgba(56, 189, 248, 0.45);
  color: var(--accent);
  font-weight: 600;
}

.empty-table {
  text-align: center;
  font-size: 14px;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-secondary);
  padding: 40px;
}

.empty-icon {
  font-size: 38px;
}

.table-wrap {
  container-type: inline-size;
  flex: 1;
  overflow: auto;
}

.inv-table {
  table-layout: fixed;
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.inv-table th {
  position: sticky;
  top: 0;
  background: #131b2b;
  color: var(--text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  z-index: 2;
}

.inv-table td {
  padding: 10px 12px;
  border-bottom: 1px solid #1a2234;
  vertical-align: middle;
}

.inv-table tbody tr {
  cursor: pointer;
  transition: background 0.12s;
}

.inv-table tbody tr:hover {
  background: #182133;
}

.inv-table tbody tr.selected {
  background: rgba(56, 189, 248, 0.12);
}

.cell-comp {
  display: flex;
  align-items: center;
  gap: 10px;
}

.thumb-img,
.thumb-placeholder {
  width: 36px;
  height: 36px;
  border-radius: 7px;
  object-fit: cover;
  background: #ffffff;
  flex-shrink: 0;
}

.thumb-placeholder {
  background: #1e293b;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
}

.comp-meta {
  min-width: 0;
}

.comp-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.comp-model {
  font-weight: 600;
  color: var(--text-primary);
}

.lcsc-tag {
  font-size: 10px;
  font-weight: 600;
  color: #4ade80;
  background: rgba(34, 197, 94, 0.14);
  padding: 2px 6px;
  border-radius: 4px;
}

.comp-brand {
  font-size: 11px;
  color: var(--text-secondary);
  margin-top: 2px;
}

.fp-tag,
.loc-tag {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 5px;
  background: #1e293b;
  color: #cbd5e1;
  font-size: 11px;
}

.src-tag {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(56, 189, 248, 0.12);
  color: #7dd3fc;
  font-size: 11px;
  white-space: nowrap;
}

.cell-spec {
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
}

.qty-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 7px;
  padding: 2px 5px;
}

.qty-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 5px;
  background: #1e293b;
  color: var(--text-primary);
  cursor: pointer;
  font-weight: 700;
}

.qty-btn:hover {
  background: #334155;
}

.qty-num {
  min-width: 28px;
  text-align: center;
  font-weight: 700;
  color: #4ade80;
}

.qty-num.low {
  color: #fbbf24;
}

.qty-num.zero {
  color: #f87171;
}

.row-actions {
  display: flex;
  gap: 6px;
}

.act-btn {
  white-space: nowrap;
  min-height: 28px;
  padding: 4px 8px;
  border-radius: 5px;
  border: 1px solid #334155;
  background: #1a2234;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
}

.act-btn:hover {
  color: var(--text-primary);
  border-color: var(--accent);
}

.act-btn.danger:hover {
  color: #f87171;
  border-color: #ef4444;
}

.inv-detail {
  width: clamp(320px, 26vw, 380px);
  min-width: 320px;
  background: var(--bg-panel);
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.detail-badges {
  display: flex;
  gap: 6px;
  margin-bottom: 6px;
}

.cat-tag {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(56, 189, 248, 0.14);
  color: var(--accent);
}

.detail-model {
  font-size: 16px;
  font-weight: 700;
}

.detail-sub {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
}

.stock-box {
  background: #0f172a;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.stock-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
}

.stock-big {
  font-size: 20px;
  color: #4ade80;
}

.quick-adjust-btns {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
}

.quick-adjust-btns button {
  padding: 5px 0;
  border-radius: 6px;
  border: 1px solid #334155;
  background: #1a2234;
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.quick-adjust-btns button:hover {
  border-color: var(--accent);
}

.meta-line {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--text-secondary);
}

.detail-card {
  background: #0f172a;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}

.card-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary);
  margin-bottom: 8px;
}

.img-gallery {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}

.img-gallery img {
  width: 100%;
  height: 92px;
  object-fit: contain;
  background: #ffffff;
  border-radius: 6px;
  padding: 4px;
}

.spec-summary {
  font-size: 12px;
  color: var(--text-primary);
  margin-bottom: 8px;
  line-height: 1.5;
}

.param-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}

.param-table td {
  padding: 5px 4px;
  border-bottom: 1px solid #1e293b;
}

.p-key {
  color: var(--text-secondary);
  width: 44%;
}

.p-val {
  color: var(--text-primary);
  font-weight: 500;
}

.no-params,
.detail-empty {
  color: var(--text-secondary);
  font-size: 12px;
  text-align: center;
  padding: 20px 10px;
}

.order-row {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  padding: 4px 0;
  border-bottom: 1px solid #1e293b;
}

.ord-date {
  color: var(--text-secondary);
}

.link-btn {
  display: block;
  text-align: center;
  padding: 9px;
  border-radius: 8px;
  background: rgba(56, 189, 248, 0.14);
  color: var(--accent);
  text-decoration: none;
  font-size: 12px;
  font-weight: 600;
}

.log-feed {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.log-item {
  background: #0f172a;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 10px;
}

.log-item-top {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
}

.log-item-time {
  font-size: 11px;
  font-weight: 400;
  color: #64748b;
}

.log-item-detail {
  font-size: 11px;
  color: var(--text-secondary);
  margin-top: 3px;
}

.close-btn {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 13px;
}

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
}

.modal-card {
  width: 560px;
  max-width: 92vw;
  max-height: 88vh;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 14px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-header,
.modal-footer {
  padding: 14px 18px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.modal-footer {
  border-bottom: none;
  border-top: 1px solid var(--border);
  justify-content: flex-end;
  gap: 10px;
}

.modal-body {
  padding: 16px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.lcsc-import-box {
  padding: 11px 12px;
  border-radius: 9px;
  background: rgba(56, 189, 248, 0.08);
  border: 1px solid rgba(56, 189, 248, 0.28);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lcsc-import-title {
  font-size: 12px;
  font-weight: 600;
  color: #7dd3fc;
}

.lcsc-import-row {
  display: flex;
  gap: 8px;
}

.lcsc-import-row input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #0f172a;
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.lcsc-import-row input:focus {
  border-color: var(--accent);
}

.mini-btn.primary {
  background: rgba(56, 189, 248, 0.18);
  border-color: rgba(56, 189, 248, 0.5);
  color: #7dd3fc;
  font-weight: 600;
  white-space: nowrap;
}

.mini-btn.primary:disabled {
  opacity: 0.6;
  cursor: wait;
}

.lcsc-fetch-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  line-height: 1.4;
}

.lcsc-fetch-tip.ok {
  color: #4ade80;
}

.lcsc-fetch-tip.err {
  color: #f87171;
}

.lcsc-fetch-thumb {
  width: 30px;
  height: 30px;
  border-radius: 5px;
  object-fit: contain;
  background: #fff;
  flex-shrink: 0;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--text-secondary);
}

.form-field.full {
  grid-column: 1 / -1;
}

.form-field input,
.cp-row input {
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #0f172a;
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.form-field input:focus,
.cp-row input:focus {
  border-color: var(--accent);
}

.code-input-row {
  display: flex;
  gap: 6px;
}

.code-input-row input {
  flex: 1;
}

.mini-btn {
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid #334155;
  background: #1a2234;
  color: var(--accent);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}

.custom-params-box {
  background: #0f172a;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cp-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
}

.cp-row {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 8px;
}
/* Keep quantity and row actions available beside the details panel. */
.inv-table th:first-child { width: 28%; }
.inv-table th:nth-child(6) { width: 148px; }
.inv-table th:last-child { width: 118px; }
.comp-model, .comp-brand, .src-tag, .loc-tag, .fp-tag {
  max-width:100%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis;
}
.lcsc-tag { flex:none; }
.detail-head > div:first-child { min-width:0; overflow-wrap:anywhere; }
@container (max-width: 930px) {
  .inv-table :is(th,td):nth-child(3), .inv-table :is(th,td):nth-child(4) { display:none; }
  .inv-table th:first-child { width:35%; }
  .inv-table :is(th,td) { padding-inline:7px; }
}
</style>
