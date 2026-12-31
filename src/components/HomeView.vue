<template>
  <div class="home-shell">
    <div class="home-container">
      <header class="home-header">
        <div class="brand-pill">桌面端工作台</div>
        <h1 class="home-title">PCB 焊装管家</h1>
        <p class="home-subtitle">
          三维交互式电路板焊接辅助 + 立创商城订单自动入库与焊接实时扣减库存
        </p>
      </header>

      <!-- Quick Stats -->
      <section class="stats-row">
        <div class="stat-card">
          <div class="stat-label">可用方案 / 焊装板卡</div>
          <div class="stat-value">
            {{ schemeCount }} <span>套</span> · {{ completedBoardsCount }} <span>已完工</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">库存元器件种类</div>
          <div class="stat-value">{{ totalKinds }} <span>种</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-label">元器件总库存</div>
          <div class="stat-value accent">{{ totalPieces }} <span>个</span></div>
        </div>
        <div class="stat-card">
          <div class="stat-label">低库存预警</div>
          <div class="stat-value" :class="{ warn: lowStockCount > 0 }">
            {{ lowStockCount }} <span>种</span>
          </div>
        </div>
      </section>

      <!-- Three Main Entry Cards -->
      <section class="entry-grid">
        <button class="entry-card primary" @click="$emit('navigate', 'demo')">
          <div class="entry-icon">🔧</div>
          <div class="entry-body">
            <div class="entry-tag">功能入口 01</div>
            <h2 class="entry-title">电路板安装演示</h2>
            <p class="entry-desc">
              3D 交互式电路板预览，支持多方案切换、正反面元器件查看、同型号高亮、立创实物图与参数对照，标记「已焊接」自动扣减对应库存。
            </p>
          </div>
          <div class="entry-cta">进入安装演示 →</div>
        </button>

        <button class="entry-card secondary" @click="$emit('navigate', 'inventory')">
          <div class="entry-icon">📦</div>
          <div class="entry-body">
            <div class="entry-tag">功能入口 02</div>
            <h2 class="entry-title">元器件库存管理</h2>
            <p class="entry-desc">
              支持导入立创商城订单详情（.xls / .xlsx）一键入库，查看元器件完整电气参数与实物图，支持新增单个元器件、手动增减库存及查看流水。
            </p>
          </div>
          <div class="entry-cta">进入库存管理 →</div>
        </button>

        <button class="entry-card tertiary" @click="$emit('navigate', 'flash')">
          <div class="entry-icon">⚡</div>
          <div class="entry-body">
            <div class="entry-tag">功能入口 03</div>
            <h2 class="entry-title">芯片程序烧录</h2>
            <p class="entry-desc">
              选择目标芯片型号，查看烧录引脚定义、冷启动上电顺序与 3D 实物连线安装演示，直观核对 TTL 与烧录座接线，防止接反。
            </p>
          </div>
          <div class="entry-cta">进入芯片烧录 →</div>
        </button>

        <button class="entry-card quaternary" @click="$emit('navigate', 'bom-check')">
          <div class="entry-icon">📋</div>
          <div class="entry-body">
            <div class="entry-tag">功能入口 04</div>
            <h2 class="entry-title">新板 BOM 核对增购</h2>
            <p class="entry-desc">
              上传新设计的 PCB BOM 清单，自动核对现有元器件库存（低于 5 个均列入增购），一键生成并导出需增购的 BOM Excel。
            </p>
          </div>
          <div class="entry-cta">进入 BOM 核对 →</div>
        </button>
      </section>

      <!-- Recent Logs -->
      <section v-if="recentLogs.length" class="recent-logs">
        <div class="logs-header">最近库存动态</div>
        <div class="logs-list">
          <div v-for="log in recentLogs" :key="log.id" class="log-row">
            <span class="log-badge" :class="log.type">{{ logTypeLabel(log.type) }}</span>
            <span class="log-title">{{ log.title }}</span>
            <span class="log-detail">{{ log.detail }}</span>
            <span class="log-time">{{ formatTime(log.time) }}</span>
          </div>
        </div>
      </section>

      <footer class="home-footer">
        <UpdateNotice />
      </footer>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { SCHEMES } from '../data/schemes.js';
import { useInventoryStore } from '../store/inventoryStore.js';
import UpdateNotice from './UpdateNotice.vue';

defineEmits(['navigate']);

const { state, totalKinds, totalPieces, lowStockCount, completedBoardsCount } = useInventoryStore();
const schemeCount = SCHEMES.length;
const recentLogs = computed(() => state.logs.slice(0, 5));

function logTypeLabel(type) {
  const map = {
    import: '订单入库',
    add: '新增',
    edit: '编辑',
    in: '入库',
    out: '出库',
    delete: '删除',
    solder_deduct: '焊接扣减',
    solder_restore: '焊接退回',
    replace: '元件替换',
  };
  return map[type] || '记录';
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
</script>

<style scoped>
.home-shell {
  width: 100vw;
  height: 100vh;
  overflow-y: auto;
  background: radial-gradient(circle at top right, rgba(56, 189, 248, 0.12), transparent 45%),
    radial-gradient(circle at bottom left, rgba(34, 197, 94, 0.08), transparent 40%),
    var(--bg-dark);
  display: flex;
  justify-content: center;
  padding: 44px 28px;
}

.home-container {
  width: 100%;
  max-width: 1040px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.home-header {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.brand-pill {
  align-self: flex-start;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.3);
  padding: 4px 12px;
  border-radius: 99px;
}

.home-title {
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}

.home-subtitle {
  font-size: 14px;
  color: var(--text-secondary);
}

.stats-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
}

.stat-card {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px 18px;
}

.stat-label {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}

.stat-value {
  font-size: 26px;
  font-weight: 700;
  color: var(--text-primary);
}

.stat-value span {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
}

.stat-value.accent {
  color: var(--accent);
}

.stat-value.warn {
  color: var(--warning);
}

.entry-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 20px;
}

@media (max-width: 720px) {
  .entry-grid {
    grid-template-columns: 1fr;
  }
}

.entry-card {
  text-align: left;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 26px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  cursor: pointer;
  color: inherit;
  transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.entry-card:hover {
  transform: translateY(-3px);
}

.entry-card.primary:hover {
  border-color: rgba(56, 189, 248, 0.7);
  box-shadow: 0 14px 36px rgba(14, 165, 233, 0.16);
}

.entry-card.secondary:hover {
  border-color: rgba(34, 197, 94, 0.7);
  box-shadow: 0 14px 36px rgba(34, 197, 94, 0.14);
}

.entry-card.tertiary:hover {
  border-color: rgba(245, 158, 11, 0.7);
  box-shadow: 0 14px 36px rgba(245, 158, 11, 0.14);
}

.entry-card.quaternary:hover {
  border-color: rgba(168, 85, 247, 0.7);
  box-shadow: 0 14px 36px rgba(168, 85, 247, 0.14);
}

.entry-icon {
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: #1a2234;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 26px;
}

.entry-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.entry-tag {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.entry-title {
  font-size: 21px;
  font-weight: 700;
  color: var(--text-primary);
}

.entry-desc {
  font-size: 13px;
  line-height: 1.65;
  color: var(--text-secondary);
}

.entry-cta {
  font-size: 14px;
  font-weight: 600;
  color: var(--accent);
}

.entry-card.secondary .entry-cta {
  color: #4ade80;
}

.entry-card.tertiary .entry-cta {
  color: #fbbf24;
}

.entry-card.quaternary .entry-cta {
  color: #c084fc;
}

.recent-logs {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 16px 20px;
}

.logs-header {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 10px;
}

.logs-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.log-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  padding: 6px 10px;
  background: #0f172a;
  border-radius: 8px;
}

.log-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(56, 189, 248, 0.16);
  color: var(--accent);
  flex-shrink: 0;
}

.log-badge.solder_deduct,
.log-badge.out,
.log-badge.delete {
  background: rgba(245, 158, 11, 0.16);
  color: #fbbf24;
}

.log-badge.replace {
  background: rgba(168, 85, 247, 0.16);
  color: #c084fc;
}

.log-badge.import,
.log-badge.add,
.log-badge.in {
  background: rgba(34, 197, 94, 0.16);
  color: #4ade80;
}

.log-title {
  font-weight: 600;
  color: var(--text-primary);
}

.log-detail {
  flex: 1;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.log-time {
  color: #64748b;
  flex-shrink: 0;
}

.home-footer {
  display: flex;
  justify-content: center;
  align-items: center;
  padding-top: 6px;
}
</style>
