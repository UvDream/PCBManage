<template>
  <n-config-provider :theme="darkTheme" :theme-overrides="naiveThemeOverrides">
  <HomeView v-if="currentPage === 'home'"
    :scheme="activeScheme.name" :board="activeBoard" :total="components.length" @navigate="bomReturnPage = 'home'; currentPage = $event" />

  <InventoryView
    v-else-if="currentPage === 'inventory'"
    @back="currentPage = 'home'"
    @open-bom-check="bomReturnPage = 'inventory'; currentPage = 'bom-check'"
  />

  <BomCheckView v-else-if="currentPage === 'bom-check'" @back="currentPage = bomReturnPage" />

  <FlashView v-else-if="currentPage === 'flash'" @back="currentPage = 'home'" />

  <div v-else class="app-shell">
    <!-- Left Sidebar: BOM & Soldering Progress -->
    <aside class="sidebar">
      <div class="sidebar-header">
        <div class="header-nav-row">
          <div class="header-nav-left">
            <button class="back-home-btn" @click="currentPage = 'home'"><ArrowLeft :size="16" aria-hidden="true" /> 首页</button>
            <button
              class="back-home-btn export-bom-btn"
              :title="readiness.ready ? '当前库存齐套，无需额外购买' : `导出焊接当前板卡除库存外还需购买的 ${readiness.missingCount} 种 BOM Excel`"
              @click="handleExportMissingBom"
            >
              <Download :size="16" aria-hidden="true" /> 导出 BOM
            </button>
          </div>
          <div class="project-badge">3D 安装演示</div>
        </div>
        <div class="scheme-select-wrap">
          <label class="scheme-label">当前方案</label>
          <n-select
            v-model:value="activeSchemeId"
            :options="schemeOptions"
            size="small"
          />
        </div>
        <div class="board-session-wrap">
          <div class="board-top-row">
            <label class="scheme-label">当前板卡</label>
            <button
              :disabled="readiness.ready"
              :aria-pressed="activeFilter === 'missing'"
              class="readiness-pill"
              :class="{ ready: readiness.ready, warn: !readiness.ready, active: activeFilter === 'missing' }"
              :title="readinessTooltip"
              @click="toggleMissingFilter"
            >
              {{ readiness.ready ? '齐套' : `缺 ${readiness.missingCount} 种` }}
            </button>
          </div>
          <div class="board-select-row">
            <n-select
              v-model:value="activeBoardId"
              :options="boardOptions"
              size="small"
              style="flex: 1; min-width: 0"
            />
            <button class="board-mini-btn" @click="handleNewBoard" title="新开一块板子焊接">+ 新焊</button>
            <button
              v-if="activeBoard && activeBoard.status !== 'completed'"
              class="board-mini-btn done"
              @click="handleCompleteBoard"
              title="标记当前板卡已全部焊接完毕并锁定"
            >
              完工
            </button>
            <button
              v-else-if="activeBoard"
              class="board-mini-btn"
              @click="handleReopenBoard"
              title="重新打开该板卡进行返修"
            >
              解锁
            </button>
          </div>
        </div>
        <div class="progress-wrap">
          <div class="progress-text">
            <span>焊接进度</span>
            <span>{{ solderedIds.length }} / {{ components.length }}</span>
          </div>
          <button
            class="verify-btn"
            :aria-pressed="verifying"
            title="按当前板卡的焊接记录，在 3D 板和列表中标红未焊器件"
            @click="toggleVerification"
          >
            <ScanSearch :size="16" aria-hidden="true" />
            {{ verifying ? '退出核验' : '核验未焊' }}
            <span aria-live="polite">{{ pendingCount ? '未焊 ' + pendingCount + ' 个' : '全部已焊' }}</span>
          </button>
          <div class="progress-bar">
            <div class="progress-fill" :style="{ width: progressPct + '%' }" />
          </div>
        </div>
      </div>

      <div class="filter-box">
        <input
          v-model="searchQuery"
          type="text"
          class="search-input" aria-label="搜索元器件"
          placeholder="搜索位号 / 型号 / 封装 / C编号..."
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

      <div class="comp-list" ref="componentList">
        <p v-if="!filteredComponents.length" class="no-results">{{ verifying && !pendingCount && activeFilter === 'todo' ? '按当前记录，所有元器件均已焊接' : '没有符合条件的元器件' }}</p>
        <div
          v-for="comp in filteredComponents"
          :key="comp.id"
          :ref="(el) => setCompItemRef(comp.id, el)"
          class="comp-item"
          :class="{
            selected: selectedComp?.id === comp.id,
            highlighted: highlightedIds.includes(comp.id),
            soldered: solderedSet.has(comp.id),
            pending: verifying && !solderedSet.has(comp.id),
            missing: !verifying && Boolean(getCompMissingInfo(comp)),
          }"
          @click="selectComponent(comp)"
          @contextmenu.prevent="openContextMenu($event, comp)"
        >
          <button
            class="check-circle"
            :class="{ checked: solderedSet.has(comp.id) }"
            @click.stop="toggleSoldered(comp.id)"
            :aria-pressed="solderedSet.has(comp.id)"
            :aria-label="`标记 ${comp.designator || comp.name} 已焊接`"
            title="标记已焊接"
          >
            <span v-if="solderedSet.has(comp.id)">✓</span>
          </button>
          <div class="item-info" tabindex="0" role="button"
            :aria-pressed="selectedComp?.id === comp.id"
            @keydown.enter.prevent="selectComponent(comp)"
            @keydown.space.prevent="selectComponent(comp)">
            <div class="item-top">
              <span class="item-des">{{ comp.designator || comp.name }}</span>
              <span
                v-if="getPolarity(comp).level !== 'nonpolar'"
                class="item-pol"
                :class="getPolarity(comp).level"
              >
                {{ getPolarity(comp).shortTag }}
              </span>
              <span
                v-if="getCompMissingInfo(comp)"
                class="item-stock missing"
                :title="getCompStock(comp) === null ? `库存中无记录（需 ${getCompMissingInfo(comp).need} 个）` : `库存不足（需 ${getCompMissingInfo(comp).need} / 现有 ${getCompMissingInfo(comp).have}）`"
              >
                缺 {{ getCompMissingInfo(comp).need - getCompMissingInfo(comp).have }}
                ({{ getCompMissingInfo(comp).have }}/{{ getCompMissingInfo(comp).need }})
              </span>
              <span v-else-if="getCompStock(comp) !== null" class="item-stock" :class="{ zero: getCompStock(comp) === 0 }">
                余 {{ getCompStock(comp) }}
              </span>
              <span
                v-if="comp.replacedFrom !== undefined"
                class="item-replaced"
                :title="`已替换：原 ${comp.replacedFrom || '无编号'} → ${comp.resolvedLcscCode}`"
              >换</span>
              <span v-if="comp.resolvedLcscCode" class="item-lcsc">{{ comp.resolvedLcscCode }}</span>
            </div>
            <div class="item-sub">
              <b v-if="verifying && !solderedSet.has(comp.id)">未焊 · </b>{{ comp.name || '-' }} · {{ comp.footprint }}
            </div>
          </div>
        </div>
      </div>
    </aside>

    <!-- Center: 3D Three.js Viewport -->
    <main class="viewport-area">
      <PcbViewer3D
        :key="activeSchemeId"
        :pcb-data="pcbData"
        :model-url="activeScheme?.modelUrl || ''"
        :components="components"
        :selected-id="selectedComp?.id || null"
        :highlighted-ids="highlightedIds"
        :soldered-ids="solderedIds"
        :verifying="verifying"
        @select="selectComponent"
      />
      <div v-if="solderToast" class="solder-toast">{{ solderToast }}</div>
    </main>

    <!-- Right Sidebar: LCSC Image & Parameters -->
    <ComponentDetailPanel
      :component="selectedComp"
      :is-soldered="selectedComp ? solderedSet.has(selectedComp.id) : false"
      :same-count="selectedSameIds.length"
      :is-same-highlighted="isSameGroupHighlighted"
      :stock-qty="selectedComp ? getCompStock(selectedComp) : null"
      :is-board-locked="activeBoard?.status === 'completed'"
      @toggle-soldered="toggleSoldered"
      @highlight-same="toggleHighlightSame"
      @solder-same="handleBatchSolderSame"
    />

    <!-- 右键菜单 -->
    <div
      v-if="ctxMenu"
      class="ctx-menu"
      :style="{ left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' }"
      @click.stop
      @contextmenu.prevent
    >
      <div class="ctx-title">{{ ctxMenu.comp.designator || ctxMenu.comp.name }} · {{ ctxMenu.comp.resolvedLcscCode || '无编号' }}</div>
      <button class="ctx-item" @click="openReplaceDialog(ctxMenu.comp)"><Repeat2 :size="16" aria-hidden="true" /> 替换元器件…</button>
      <button
        v-if="ctxMenu.comp.replacedFrom !== undefined"
        class="ctx-item"
        @click="handleRestore(ctxMenu.comp)"
      >
        ↩ 恢复原始（{{ ctxMenu.comp.replacedFrom || '无编号' }}）
      </button>
    </div>

    <!-- 替换对话框 -->
    <div v-if="replaceDlg" class="dlg-mask" @click.self="closeReplaceDialog">
      <div class="dlg">
        <div class="dlg-head">
          <span>替换元器件</span>
          <button class="dlg-close" aria-label="关闭" @click="closeReplaceDialog">✕</button>
        </div>
        <div class="dlg-body">
          <div class="dlg-cur">
            当前：<b>{{ replaceDlg.comp.designator }}</b>
            <span class="item-lcsc">{{ replaceDlg.comp.resolvedLcscCode || '无编号' }}</span>
            <span class="dlg-sub">{{ replaceDlg.comp.manufacturerId || replaceDlg.comp.name }} · {{ replaceDlg.comp.footprint }}</span>
          </div>
          <div class="dlg-row">
            <input
              ref="replaceInputRef"
              v-model="replaceDlg.code"
              class="search-input" aria-label="搜索元器件"
              placeholder="输入新的立创编号，例如 C10212"
              @keydown.enter="replaceDlg.detail ? confirmReplace() : queryReplaceCode()"
            />
            <button class="board-mini-btn" :disabled="replaceDlg.loading" @click="queryReplaceCode">
              {{ replaceDlg.loading ? '查询中…' : '查询' }}
            </button>
          </div>
          <div v-if="replaceDlg.error" class="dlg-error">{{ replaceDlg.error }}</div>
          <div v-if="replaceDlg.detail" class="dlg-preview">
            <img v-if="replaceDlg.detail.images?.[0]" :src="replaceDlg.detail.images[0]" alt="" />
            <div class="dlg-preview-info">
              <div><b>{{ replaceDlg.detail.productCode }}</b> {{ replaceDlg.detail.productModel || '' }}</div>
              <div class="dlg-sub">{{ replaceDlg.detail.brandName || '-' }} · {{ replaceDlg.detail.encapStandard || '-' }}</div>
              <div class="dlg-sub">{{ replaceDlg.detail.catalogName || '' }}</div>
            </div>
          </div>
          <label v-if="replaceDlgSameComps.length > 1" class="dlg-check">
            <input v-model="replaceDlg.applyAll" type="checkbox" />
            同时替换同型号全部 {{ replaceDlgSameComps.length }} 个（{{ replaceDlgSameComps.map((c) => c.designator).join('、') }}）
          </label>
          <div class="dlg-hint">替换只影响安装演示与库存匹配，已焊接的元器件不会自动调整库存。EDA 工程请自行同步修改。</div>
        </div>
        <div class="dlg-foot">
          <button class="board-mini-btn" @click="closeReplaceDialog">取消</button>
          <button class="board-mini-btn done" :disabled="!replaceDlg.detail" @click="confirmReplace">确认替换</button>
        </div>
      </div>
    </div>
  </div>
  </n-config-provider>
</template>

<script setup>
import { ArrowLeft, Download, Repeat2, ScanSearch } from 'lucide-vue-next';
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { NConfigProvider, NSelect, darkTheme } from 'naive-ui';
import { SCHEMES } from './data/schemes.js';
import HomeView from './components/HomeView.vue';
import InventoryView from './components/InventoryView.vue';
import BomCheckView from './components/BomCheckView.vue';
import FlashView from './components/FlashView.vue';
import PcbViewer3D from './components/PcbViewer3D.vue';
import ComponentDetailPanel from './components/ComponentDetailPanel.vue';
import {
  initInventoryStore,
  findInventoryItemForComponent,
  getBoardsForScheme,
  createBoardInstance,
  completeBoardInstance,
  reopenBoardInstance,
  toggleBoardComponentSoldered,
  batchSolderSameGroup,
  checkSchemeStockReadiness,
  getSchemeReplacements,
  replaceSchemeComponents,
  restoreSchemeComponents,
  lookupLcscDetail,
} from './store/inventoryStore.js';
import { getComponentPolarityInfo } from './utils/polarityHelper.js';
import { exportPurchaseBomExcel } from './utils/bomChecker.js';

const currentPage = ref('home');
const bomReturnPage = ref('home');
const solderToast = ref('');

const naiveThemeOverrides = {
  common: {
    primaryColor: '#38bdf8',
    primaryColorHover: '#7dd3fc',
    primaryColorPressed: '#0284c7',
    bodyColor: '#0b0f17',
    cardColor: '#111827',
    modalColor: '#111827',
    popoverColor: '#1a2234',
    inputColor: '#0b0f17',
    borderColor: '#263148',
    borderRadius: '8px',
  },
  Select: {
    peers: {
      InternalSelection: {
        color: '#0b0f17',
        border: '1px solid #263148',
        borderHover: '1px solid #38bdf8',
        borderFocus: '1px solid #38bdf8',
        borderActive: '1px solid #38bdf8',
        boxShadowFocus: '0 0 0 2px rgba(56, 189, 248, 0.2)',
        boxShadowActive: '0 0 0 2px rgba(56, 189, 248, 0.2)',
        textColor: '#f1f5f9',
      },
      InternalSelectMenu: {
        color: '#1a2234',
        optionTextColorActive: '#38bdf8',
        optionColorActive: 'rgba(56, 189, 248, 0.14)',
        optionColorPending: 'rgba(56, 189, 248, 0.1)',
      },
    },
  },
};

function showSolderToast(msg) {
  solderToast.value = msg;
  setTimeout(() => {
    if (solderToast.value === msg) solderToast.value = '';
  }, 3200);
}

function getCompStock(comp) {
  const item = findInventoryItemForComponent(comp);
  return item ? (item.quantity ?? 0) : null;
}

function getPolarity(comp) {
  return getComponentPolarityInfo(comp);
}

const SCHEME_STORAGE_KEY = 'pcb_active_scheme_v1';
const savedScheme = localStorage.getItem(SCHEME_STORAGE_KEY);
const initialSchemeId = SCHEMES.some((s) => s.id === savedScheme) ? savedScheme : '80w-claude';

const activeSchemeId = ref(initialSchemeId);
const activeBoardId = ref('');

const activeScheme = computed(() => {
  return SCHEMES.find((s) => s.id === activeSchemeId.value) || SCHEMES[0];
});

const pcbData = computed(() => activeScheme.value.data);

const schemeBoards = computed(() => getBoardsForScheme(activeSchemeId.value));
const schemeOptions = computed(() => SCHEMES.map((s) => ({ label: s.name, value: s.id })));
const boardOptions = computed(() =>
  schemeBoards.value.map((b) => ({
    label: `${b.label} · ${b.status === 'completed' ? '已完工' : `焊接中 ${b.solderedIds.length}/${components.value.length}`}`,
    value: b.id,
  }))
);
const activeBoard = computed(() => {
  return schemeBoards.value.find((b) => b.id === activeBoardId.value) || schemeBoards.value[0] || null;
});

// 应用用户在安装演示中做的元器件替换（原始数据不变，替换记录存于本地存储）
const components = computed(() => {
  const repl = getSchemeReplacements(activeSchemeId.value);
  return (pcbData.value.components || []).map((c) => {
    const r = repl[c.id];
    if (!r) return c;
    return {
      ...c,
      resolvedLcscCode: r.lcscCode,
      supplierId: r.lcscCode,
      lcscDetail: r.lcscDetail,
      manufacturer: r.manufacturer || c.manufacturer,
      manufacturerId: r.manufacturerId || c.manufacturerId,
      orderInfo: undefined,
      replacedFrom: r.fromCode,
    };
  });
});
const componentsById = computed(() => new Map(components.value.map((c) => [c.id, c])));
const selectedId = ref(null);
const selectedComp = computed(() => (selectedId.value ? componentsById.value.get(selectedId.value) || null : null));
const searchQuery = ref('');
const activeFilter = ref('all');
const solderedIds = computed(() => activeBoard.value?.solderedIds || []);
const highlightedIds = ref([]);
const compItemRefs = new Map();

function setCompItemRef(id, el) {
  if (el) compItemRefs.set(id, el);
  else compItemRefs.delete(id);
}

async function scrollSelectedCompIntoView(comp) {
  if (!comp) return;
  await nextTick();
  requestAnimationFrame(() => {
    compItemRefs.get(comp.id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

const readiness = computed(() => checkSchemeStockReadiness({ components: components.value }));
const missingMap = computed(() => new Map(readiness.value.missingItems.map((m) => [m.key, m])));

function getCompReadinessKey(comp) {
  const item = findInventoryItemForComponent(comp);
  return item ? item.id : (comp.resolvedLcscCode || `${comp.name}_${comp.footprint}`);
}

function getCompMissingInfo(comp) {
  return missingMap.value.get(getCompReadinessKey(comp)) || null;
}

function toggleMissingFilter() {
  if (readiness.value.ready) return;
  activeFilter.value = activeFilter.value === 'missing' ? 'all' : 'missing';
}

async function handleExportMissingBom() {
  if (readiness.value.ready) {
    showSolderToast('✅ 当前库存齐套，焊接该板无需额外购买元器件');
    return;
  }

  const groupMap = new Map();
  for (const comp of components.value) {
    const matchedItem = findInventoryItemForComponent(comp);
    const key = matchedItem ? matchedItem.id : (comp.resolvedLcscCode || `${comp.name}_${comp.footprint}`);
    if (!groupMap.has(key)) {
      const spec =
        matchedItem?.name ||
        comp.lcscDetail?.productNameEn ||
        comp.other?.Description ||
        '';
      groupMap.set(key, {
        lcscCode: comp.resolvedLcscCode || matchedItem?.lcscCode || '',
        model: matchedItem?.model || comp.lcscDetail?.productModel || comp.manufacturerId || comp.name || '',
        brand: matchedItem?.brand || comp.lcscDetail?.brandName || comp.manufacturer || '',
        footprint: comp.footprint || matchedItem?.footprint || '',
        spec,
        matchedItem,
        designators: [],
        qtyPerBoard: 0,
      });
    }
    const entry = groupMap.get(key);
    entry.qtyPerBoard += 1;
    if (comp.designator) {
      entry.designators.push(comp.designator);
    }
  }

  const rows = Array.from(groupMap.values()).map((entry, idx) => {
    const totalNeed = entry.qtyPerBoard;
    const currentStock = entry.matchedItem ? Math.max(0, Number(entry.matchedItem.quantity) || 0) : 0;
    const remainingAfter = currentStock - totalNeed;
    const shortage = Math.max(0, totalNeed - currentStock);
    const needsPurchase = !entry.matchedItem || shortage > 0;
    const reason = !entry.matchedItem
      ? '库存无此料'
      : shortage > 0
        ? `库存不足（缺 ${shortage} 个）`
        : '库存充足';

    return {
      index: idx + 1,
      lcscCode: entry.lcscCode,
      model: entry.model,
      brand: entry.brand,
      footprint: entry.footprint,
      spec: entry.spec,
      designator: entry.designators.join(', '),
      qtyPerBoard: entry.qtyPerBoard,
      totalNeed,
      matchedItem: entry.matchedItem,
      currentStock,
      remainingAfter,
      needsPurchase,
      reason,
      suggestedPurchaseQty: shortage,
      purchaseQty: shortage,
    };
  });

  try {
    const saved = await exportPurchaseBomExcel(rows, {
      fileName: `${activeScheme.value.name}_需购BOM`,
    });
    if (!saved) return;
    showSolderToast(`📥 已导出需购买 BOM：${saved}`);
  } catch (err) {
    showSolderToast(`导出失败：${err?.message || err}`);
  }
}

const readinessTooltip = computed(() => {
  if (readiness.value.ready) return '当前库存足够焊接一整块该方案电路板';
  return (
    '点击筛选缺料器件\n缺料清单：\n' +
    readiness.value.missingItems
      .map((m) => `${m.name}: 需 ${m.need} / 现有 ${m.have}`)
      .join('\n')
  );
});

onMounted(async () => {
  await initInventoryStore();
  if (!activeBoardId.value && schemeBoards.value.length > 0) {
    const inProg = schemeBoards.value.find((b) => b.status !== 'completed');
    activeBoardId.value = (inProg || schemeBoards.value[0]).id;
  }
});

watch(activeSchemeId, (newId) => {
  localStorage.setItem(SCHEME_STORAGE_KEY, newId);
  selectedId.value = null;
  highlightedIds.value = [];
  searchQuery.value = '';
  const boards = getBoardsForScheme(newId);
  const inProg = boards.find((b) => b.status !== 'completed');
  activeBoardId.value = (inProg || boards[0])?.id || '';
});

watch(activeBoardId, () => {
  selectedId.value = null;
  highlightedIds.value = [];
});

const solderedSet = computed(() => new Set(solderedIds.value));

const componentList = ref(null);
const pendingCount = computed(() =>
  components.value.filter(c => !solderedSet.value.has(c.id)).length
);
const previousFilters = ref(null);
const verifying = computed(() => previousFilters.value !== null);

function toggleVerification() {
  if (verifying.value) {
    searchQuery.value = previousFilters.value.query;
    activeFilter.value = previousFilters.value.filter;
    previousFilters.value = null;
  } else {
    previousFilters.value = { query: searchQuery.value, filter: activeFilter.value };
    searchQuery.value = '';
    activeFilter.value = 'todo';
    selectComponent(null);
  }
  nextTick(() => componentList.value?.scrollTo(0, 0));
}

watch([activeSchemeId, activeBoardId, currentPage], () => {
  if (verifying.value) {
    previousFilters.value = null;
    activeFilter.value = 'all';
    searchQuery.value = '';
  }
});

const progressPct = computed(() => {
  if (!components.value.length) return 0;
  return Math.round((solderedIds.value.length / components.value.length) * 100);
});

const filterTabs = computed(() => {
  const tabs = [
    { key: 'all', label: '全部' },
    { key: 'todo', label: '待焊' },
    { key: 'done', label: '已焊' },
    { key: 'polar', label: '极性' },
  ];
  if (readiness.value.missingCount > 0 || activeFilter.value === 'missing') {
    tabs.push({
      key: 'missing',
      label: readiness.value.missingCount > 0 ? `缺料(${readiness.value.missingCount})` : '缺料',
    });
  }
  return tabs;
});

const filteredComponents = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return components.value.filter((c) => {
    if (activeFilter.value === 'todo' && solderedSet.value.has(c.id)) return false;
    if (activeFilter.value === 'done' && !solderedSet.value.has(c.id)) return false;
    if (activeFilter.value === 'polar' && getPolarity(c).level === 'nonpolar') return false;
    if (activeFilter.value === 'missing' && !getCompMissingInfo(c)) return false;
    if (!q) return true;
    return [
      c.designator,
      c.name,
      c.footprint,
      c.resolvedLcscCode,
      c.manufacturer,
      c.manufacturerId,
      c.lcscDetail?.productModel,
      c.lcscDetail?.brandName,
      c.other?.Description,
    ]
      .filter(Boolean)
      .some((v) => v.toLowerCase().includes(q));
  });
});

function getGroupKey(c) {
  return `${c.name || ''}__${c.footprint || ''}__${c.resolvedLcscCode || ''}`;
}

const selectedSameIds = computed(() => {
  if (!selectedComp.value) return [];
  const key = getGroupKey(selectedComp.value);
  return components.value.filter((c) => getGroupKey(c) === key).map((c) => c.id);
});

const isSameGroupHighlighted = computed(() => {
  if (!selectedSameIds.value.length || !highlightedIds.value.length) return false;
  return selectedSameIds.value.every((id) => highlightedIds.value.includes(id));
});

function selectComponent(comp) {
  selectedId.value = comp?.id || null;
  if (!comp) {
    highlightedIds.value = [];
    return;
  }
  if (!filteredComponents.value.some((item) => item.id === comp.id)) {
    searchQuery.value = '';
    activeFilter.value = 'all';
  }
  scrollSelectedCompIntoView(comp);
  const key = getGroupKey(comp);
  const sameIds = components.value.filter((c) => getGroupKey(c) === key).map((c) => c.id);
  highlightedIds.value = !verifying.value && sameIds.length > 1 ? sameIds : [];
}

// ---------- 右键菜单 & 替换 ----------
const ctxMenu = ref(null);
const replaceDlg = ref(null);
const replaceInputRef = ref(null);

function openContextMenu(e, comp) {
  const menuW = 230;
  const menuH = 110;
  ctxMenu.value = {
    comp,
    x: Math.min(e.clientX, window.innerWidth - menuW - 8),
    y: Math.min(e.clientY, window.innerHeight - menuH - 8),
  };
}

function closeContextMenu() {
  ctxMenu.value = null;
}

function onGlobalKeydown(e) {
  if (e.key !== 'Escape') return;
  if (replaceDlg.value) closeReplaceDialog();
  else closeContextMenu();
}

onMounted(() => {
  window.addEventListener('click', closeContextMenu);
  window.addEventListener('keydown', onGlobalKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('click', closeContextMenu);
  window.removeEventListener('keydown', onGlobalKeydown);
});

const replaceDlgSameComps = computed(() => {
  if (!replaceDlg.value) return [];
  const key = getGroupKey(replaceDlg.value.comp);
  return components.value.filter((c) => getGroupKey(c) === key);
});

async function openReplaceDialog(comp) {
  closeContextMenu();
  replaceDlg.value = { comp, code: '', detail: null, loading: false, error: '', applyAll: true };
  await nextTick();
  replaceInputRef.value?.focus();
}

function closeReplaceDialog() {
  replaceDlg.value = null;
}

async function queryReplaceCode() {
  const dlg = replaceDlg.value;
  if (!dlg || dlg.loading) return;
  const code = dlg.code.trim().toUpperCase();
  dlg.error = '';
  dlg.detail = null;
  if (code && code === (dlg.comp.resolvedLcscCode || '').toUpperCase()) {
    dlg.error = '新编号与当前编号相同';
    return;
  }
  dlg.loading = true;
  try {
    const detail = await lookupLcscDetail(code);
    if (replaceDlg.value === dlg) dlg.detail = detail;
  } catch (err) {
    if (replaceDlg.value === dlg) dlg.error = err.message || String(err);
  } finally {
    dlg.loading = false;
  }
}

function confirmReplace() {
  const dlg = replaceDlg.value;
  if (!dlg?.detail) return;
  const targets = dlg.applyAll ? replaceDlgSameComps.value : [dlg.comp];
  const fromCode = dlg.comp.resolvedLcscCode || '无编号';
  const n = replaceSchemeComponents(activeSchemeId.value, targets, dlg.detail);
  closeReplaceDialog();
  showSolderToast(`🔁 已替换 ${n} 个：${fromCode} → ${dlg.detail.productCode}`);
}

function handleRestore(comp) {
  closeContextMenu();
  const n = restoreSchemeComponents(activeSchemeId.value, [comp]);
  if (n) showSolderToast(`↩ ${comp.designator} 已恢复为 ${comp.replacedFrom || '原始元器件'}`);
}

function handleNewBoard() {
  const board = createBoardInstance(activeSchemeId.value);
  activeBoardId.value = board.id;
  if (readiness.value.ready) {
    showSolderToast(`已开焊新板卡 ${board.label}（当前库存齐套 ✅）`);
  } else {
    showSolderToast(`已开焊新板卡 ${board.label}（⚠️ 有 ${readiness.value.missingCount} 种器件库存不足）`);
  }
}

function handleCompleteBoard() {
  if (!activeBoard.value) return;
  completeBoardInstance(activeBoard.value.id);
  showSolderToast(`✅ 板卡 ${activeBoard.value.label} 已完工归档并锁定`);
}

function handleReopenBoard() {
  if (!activeBoard.value) return;
  reopenBoardInstance(activeBoard.value.id);
  showSolderToast(`🔓 已重新打开板卡 ${activeBoard.value.label}，可继续返修`);
}

function toggleSoldered(id) {
  if (!activeBoard.value) return;
  const comp = components.value.find((c) => c.id === id);
  if (!comp) return;
  const schemeName = SCHEMES.find((s) => s.id === activeSchemeId.value)?.name || '';
  const res = toggleBoardComponentSoldered(activeBoard.value.id, comp, schemeName);
  if (res.status === 'locked') {
    showSolderToast(`🔒 ${res.message}`);
    return;
  }
  if (res.action === 'unsoldered') {
    if (res.status === 'restored') {
      showSolderToast(`已取消焊接，退回库存 +1（当前剩余 ${res.remaining} 个）`);
    }
  } else if (res.action === 'soldered') {
    if (res.status === 'deducted') {
      showSolderToast(`已焊接扣减库存 -1（${res.item.model || res.item.lcscCode} 剩余 ${res.remaining} 个）`);
    } else if (res.status === 'empty') {
      showSolderToast(`⚠️ ${res.message}（仅标记焊接状态）`);
    } else {
      showSolderToast(`已标记焊接（库存中暂无 ${comp.resolvedLcscCode || comp.name}）`);
    }
  }
}

function handleBatchSolderSame(comp) {
  if (!activeBoard.value) return;
  const key = getGroupKey(comp);
  const groupComps = components.value.filter((c) => getGroupKey(c) === key);
  const schemeName = SCHEMES.find((s) => s.id === activeSchemeId.value)?.name || '';
  const res = batchSolderSameGroup(activeBoard.value.id, groupComps, schemeName);
  if (res.status === 'locked') {
    showSolderToast(`🔒 ${res.message}`);
  } else if (res.status === 'already_done') {
    showSolderToast('该型号元器件在本板已全部焊接完成');
  } else if (res.status === 'ok') {
    showSolderToast(`⚡ 批量标记 ${res.count} 个已焊接（成功扣减库存 ${res.deducted} 个）`);
  }
}

function toggleHighlightSame(comp) {
  const key = getGroupKey(comp);
  const ids = components.value.filter((c) => getGroupKey(c) === key).map((c) => c.id);
  if (isSameGroupHighlighted.value) {
    highlightedIds.value = [];
  } else {
    highlightedIds.value = ids;
  }
}
</script>

<style scoped>
.app-shell {
  display: flex;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--bg-dark);
}

.sidebar {
  flex-shrink: 0;
  width: clamp(292px, 24vw, 344px);
  min-width: 260px;
  height: 100%;
  background: var(--bg-panel);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
}

.sidebar-header {
  padding: 14px 14px 12px;
  border-bottom: 1px solid var(--border);
}

.header-nav-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
}

.header-nav-left {
  display: flex;
  align-items: center;
  gap: 6px;
}

.back-home-btn {
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid #334155;
  background: #0f172a;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}

.export-bom-btn {
  color: #7dd3fc;
  border-color: rgba(56, 189, 248, 0.35);
  background: rgba(56, 189, 248, 0.1);
}

.export-bom-btn:hover {
  background: rgba(56, 189, 248, 0.18);
  border-color: var(--accent);
  color: #e0f2fe;
}

.back-home-btn:hover {
  border-color: var(--accent);
  color: var(--text-primary);
}

.project-badge {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
  background: rgba(56, 189, 248, 0.14);
  padding: 2px 8px;
  border-radius: 99px;
}

.scheme-select-wrap {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 12px;
}

.scheme-label {
  font-size: 11px;
  color: var(--text-secondary);
}

.scheme-select {
  width: 100%;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #0f172a;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
  outline: none;
  cursor: pointer;
  transition: border-color 0.15s;
}

.scheme-select:hover,
.scheme-select:focus {
  border-color: var(--accent);
}

.board-session-wrap {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 10px;
}

.board-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.readiness-pill {
  border: 0;
  min-height: 24px;
  font-size: 12px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  cursor: help;
}

.readiness-pill.ready {
  background: rgba(34, 197, 94, 0.14);
  color: #4ade80;
}

.readiness-pill.warn {
  background: rgba(245, 158, 11, 0.14);
  color: #fbbf24;
  cursor: pointer;
}

.readiness-pill.warn:hover,
.readiness-pill.warn.active {
  background: rgba(245, 158, 11, 0.28);
  outline: 1px solid rgba(245, 158, 11, 0.6);
}

.board-select-row {
  display: flex;
  gap: 5px;
}

.board-select {
  flex: 1;
  min-width: 0;
  padding: 5px 7px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #0f172a;
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
  cursor: pointer;
}

.board-mini-btn {
  padding: 5px 7px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #1a2234;
  color: var(--text-primary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.board-mini-btn:hover {
  border-color: var(--accent);
}

.board-mini-btn.done {
  background: rgba(34, 197, 94, 0.15);
  border-color: rgba(34, 197, 94, 0.45);
  color: #4ade80;
}

.progress-wrap {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.progress-text {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary);
}

.verify-btn {
  order: 1;
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 5px;
  padding: 7px 10px;
  border: 1px solid #455773;
  border-radius: 8px;
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
}
.verify-btn span { margin-left: auto; font-size: 12px; color: var(--text-secondary); }
.verify-btn:hover { border-color: var(--accent); }
.verify-btn[aria-pressed="true"] { background: #451e2c; border-color: #f87171; }
.verify-btn[aria-pressed="true"] span { color: #ffb0b0; }
.comp-item.pending {
  background: #391e2b;
  border-color: #903649;
  border-left: 3px solid #ff6275;
}
.comp-item.pending:hover { background: #502536; }
.comp-item.pending .item-des, .comp-item.pending b { color: #ffabb4; }
.comp-item.pending .check-circle { border-color: #ff7888; }
.comp-item.pending.selected { outline: 2px solid var(--accent); outline-offset: -2px; }

.progress-bar {
  height: 6px;
  background: #1e293b;
  border-radius: 99px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #0ea5e9, #22c55e);
  transition: width 0.25s ease;
}

.filter-box {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.search-input {
  width: 100%;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #0f172a;
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.search-input:focus {
  border-color: var(--accent);
}

.filter-tabs {
  display: flex;
  gap: 4px;
}

.tab-btn {
  white-space: nowrap;
  flex: 1 0 auto;
  padding: 5px 4px;
  font-size: 11px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: #1a2234;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.tab-btn.active {
  background: rgba(56, 189, 248, 0.18);
  border-color: rgba(56, 189, 248, 0.45);
  color: var(--accent);
  font-weight: 600;
}

.comp-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.comp-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: all 0.15s;
}

.comp-item:hover {
  background: #1a2234;
}

.comp-item.selected {
  background: rgba(56, 189, 248, 0.14);
  border-color: rgba(56, 189, 248, 0.5);
}

.comp-item.highlighted {
  border-color: rgba(245, 158, 11, 0.65);
  background: rgba(245, 158, 11, 0.1);
}

.comp-item.missing:not(.selected):not(.highlighted) {
  border-left: 2.5px solid #f59e0b;
  background: rgba(245, 158, 11, 0.06);
}

.comp-item.missing:not(.selected):not(.highlighted):hover {
  background: rgba(245, 158, 11, 0.12);
}

.comp-item.soldered .item-des,
.comp-item.soldered .item-sub {
  opacity: 0.55;
  text-decoration: line-through;
}

.check-circle {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1.5px solid #475569;
  background: transparent;
  color: #ffffff;
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
}

.check-circle.checked {
  background: var(--success);
  border-color: var(--success);
}

.item-info {
  min-width: 0;
  flex: 1;
}

.item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.item-des {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-replaced {
  font-size: 10px;
  color: #c084fc;
  background: rgba(168, 85, 247, 0.16);
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
}

.item-lcsc {
  font-size: 10px;
  color: #4ade80;
  background: rgba(34, 197, 94, 0.12);
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
}

.item-stock {
  font-size: 10px;
  color: #38bdf8;
  background: rgba(56, 189, 248, 0.12);
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
  margin-left: auto;
}

.item-stock.zero {
  color: #f87171;
  background: rgba(239, 68, 68, 0.14);
}

.item-stock.missing {
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.18);
  border: 1px solid rgba(245, 158, 11, 0.35);
  font-weight: 600;
}

.item-pol {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
}

.item-pol.polar {
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.22);
  border: 1px solid rgba(239, 68, 68, 0.45);
}

.item-pol.pin1 {
  color: #7dd3fc;
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.32);
}

.item-sub {
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
}

.viewport-area {
  flex: 1;
  min-width: 0;
  height: 100%;
  position: relative;
}

.solder-toast {
  position: absolute;
  top: 56px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 20;
  padding: 8px 16px;
  border-radius: 9px;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(56, 189, 248, 0.5);
  color: #e2e8f0;
  font-size: 12px;
  font-weight: 600;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  pointer-events: none;
}
.ctx-menu {
  position: fixed;
  z-index: 1000;
  min-width: 210px;
  padding: 6px;
  border-radius: 9px;
  background: #1a2234;
  border: 1px solid var(--border);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
}

.ctx-title {
  padding: 4px 8px 6px;
  font-size: 11px;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
}

.ctx-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 7px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
}

.ctx-item:hover {
  background: rgba(56, 189, 248, 0.14);
}

.dlg-mask {
  position: fixed;
  inset: 0;
  z-index: 1001;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
}

.dlg {
  width: 440px;
  max-width: calc(100vw - 32px);
  border-radius: 12px;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
  color: var(--text-primary);
}

.dlg-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  font-weight: 700;
  border-bottom: 1px solid var(--border);
}

.dlg-close {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 14px;
}

.dlg-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  font-size: 13px;
}

.dlg-cur {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.dlg-sub {
  color: var(--text-secondary);
  font-size: 12px;
}

.dlg-row {
  display: flex;
  gap: 8px;
}

.dlg-row .search-input {
  flex: 1;
}

.dlg-error {
  color: #f87171;
  font-size: 12px;
}

.dlg-preview {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 8px;
  border-radius: 8px;
  background: var(--bg-card);
  border: 1px solid var(--border);
}

.dlg-preview img {
  width: 64px;
  height: 64px;
  object-fit: contain;
  border-radius: 6px;
  background: #fff;
}

.dlg-preview-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.dlg-check {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  font-size: 12px;
  cursor: pointer;
}

.dlg-hint {
  font-size: 11px;
  color: var(--text-secondary);
}

.dlg-foot {  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px 14px;
}
.no-results { padding: 24px 0; text-align:center; font-size:13px; color:var(--text-secondary); }
.header-nav-left button, .board-mini-btn, .tab-btn { font-size:12px; min-height:30px; }
.item-info { border-radius:4px; }
.comp-item.selected { box-shadow:inset 3px 0 var(--accent); }
</style>
