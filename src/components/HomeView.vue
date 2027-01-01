<template>
  <div class="home-shell">
    <main class="workspace">
      <header>
        <span class="logo"><CircuitBoard :size="26" /></span>
        <h1>PCB 焊装管家</h1>
        <span class="crumb">工作台</span>
      </header>

      <section class="metrics" aria-label="焊装与库存概览">
        <div v-for="item in metrics" :key="item.name" :class="{ warn: item.warn }">
          <span><component :is="item.icon" :size="16" />{{ item.name }}</span>
          <strong>{{ item.value.toLocaleString('zh-CN') }}</strong>{{ item.unit }}
        </div>
      </section>

      <button class="feature" @click="$emit('navigate', 'demo')">
        <BoardArtwork class="art" />
        <span class="eyebrow"><Box :size="17" />3D 安装演示</span>
        <strong>{{ scheme }}</strong>
        <span class="summary">{{ board?.label || '当前方案' }} · 已焊 {{ board?.solderedIds.length || 0 }} / {{ total }} 个元器件</span>
        <span class="launch">{{ board?.status === 'completed' ? '查看已完工板卡' : board?.solderedIds.length ? '继续焊接' : '进入安装演示' }}<ArrowRight :size="17" /></span>
      </button>

      <nav aria-label="常用工具">
        <button v-for="tool in entries" :key="tool.page" :class="tool.page" @click="$emit('navigate', tool.page)">
          <span class="tile"><component :is="tool.icon" :size="22" /></span>
          <span><strong>{{ tool.title }}</strong>{{ tool.description }}</span>
          <ChevronRight class="arrow" :size="18" />
        </button>
      </nav>

      <section class="recent">
        <h2><History :size="18"/>最近库存动态</h2>
        <div v-for="log in recentLogs" :key="log.id" class="log-row">
          <span class="badge" :class="log.type">{{ logTypeLabel(log.type) }}</span>
          <strong :title="log.title">{{ log.title }}</strong>
          <span :title="log.detail">{{ log.detail }}</span>
          <time>{{ formatTime(log.time) }}</time>
        </div>
        <p v-if="!recentLogs.length">暂无记录。导入订单或标记焊接后，可在这里查看库存变化。</p>
      </section>
      <footer><UpdateNotice /></footer>
    </main>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { SCHEMES } from '../data/schemes.js';
import { useInventoryStore } from '../store/inventoryStore.js';
import UpdateNotice from './UpdateNotice.vue';

import BoardArtwork from './BoardArtwork.vue';
import { ArrowRight, Box, Boxes, ChevronRight, CircuitBoard, Cpu, FileCheck2, History,
  Layers, Package, PackageCheck, TriangleAlert } from 'lucide-vue-next';

defineProps({ scheme: String, board: Object, total: Number });
defineEmits(['navigate']);

const { state, totalKinds, totalPieces, lowStockCount, completedBoardsCount } = useInventoryStore();
const schemeCount = SCHEMES.length;
const recentLogs = computed(() => state.logs.slice(0, 5));

const metrics = computed(() => [
  { name: '可用方案', value: schemeCount, unit: '套', icon: Layers },
  { name: '已完工', value: completedBoardsCount.value, unit: '块', icon: PackageCheck },
  { name: '器件种类', value: totalKinds.value, unit: '种', icon: Boxes },
  { name: '库存总量', value: totalPieces.value, unit: '个', icon: Package },
  { name: '低库存', value: lowStockCount.value, unit: '种', icon: TriangleAlert, warn: lowStockCount.value > 0 },
]);
const entries = [
  { page: 'inventory', title: '元器件库存管理', description: '订单入库、库存调整与流水', icon: Boxes },
  { page: 'bom-check', title: '新板 BOM 核对', description: '核对库存并导出增购清单', icon: FileCheck2 },
  { page: 'flash', title: '芯片程序烧录', description: '查看接线演示与烧录程序', icon: Cpu },
];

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
.home-shell { height:100vh; overflow:auto; background:var(--bg-dark); }
.workspace {
  width:min(1120px, 92%); margin:auto; min-height:100%;
  padding:clamp(20px,4vh,44px) 0 16px;
  display:flex; flex-direction:column; gap:clamp(14px,2.2vh,24px);
}
header, .logo, .tile, .metrics span, .eyebrow, .launch, nav button, h2 {
  display:flex; align-items:center; gap:10px;
}
.logo,.tile { justify-content:center; border-radius:11px; flex:none; width:42px; height:42px; }
.logo,.launch { background:#65d7fb; color:#082033; }
h1 { font-size:22px; letter-spacing:.02em; }
.crumb { margin-left:8px; border-left:1px solid var(--border); padding-left:18px; font-size:14px; }
.metrics, nav button, .recent, .feature {
  background:var(--bg-panel); border:1px solid var(--border); border-radius:16px;
}
.metrics, nav, .log-row { display:grid; align-items:center; }
.metrics { grid-template-columns:repeat(5,1fr); padding:18px 0; }
.metrics div { padding-left:clamp(18px,2vw,32px); }
.metrics div+div { border-left:1px solid var(--border); }
.metrics, .crumb, nav button, .log-row, .recent p { color:var(--text-secondary); font-size:13px; }
.metrics span { gap:7px; margin-bottom:5px; }
strong { color:var(--text-primary); font-weight:600; }
.metrics strong { font-size:26px; margin-right:7px; line-height:1.1; }
.warn, .warn strong { color:var(--warning); }
button { cursor:pointer; text-align:left; transition:background-color .16s,border-color .16s; }
.feature {
  position:relative; overflow:hidden; isolation:isolate; padding:clamp(22px,3.5vh,36px) 3%;
  background:#0f2335; border-color:#24506a;
}
.feature::before {
  content:''; position:absolute; inset:0; z-index:-2;
  background:radial-gradient(#35708a 1px,transparent 1px) center/17px 17px;
  mask-image:linear-gradient(90deg,transparent 25%,#0009);
}
.art { position:absolute; right:1%; top:3%; width:48%; height:94%; z-index:-1; }
.eyebrow { color:#81dffd; font-weight:600; font-size:14px; gap:7px; }
.feature strong { display:block; font-size:clamp(26px,2.4vw,34px); margin:10px 0 4px; }
.summary { display:block; max-width:52%; font-size:14px; color:#bbcfde; }
.launch { margin-top:22px; border-radius:9px; padding:0 18px; width:fit-content; height:40px; font-size:14px; font-weight:650; }
nav { grid-template-columns:repeat(3,1fr); gap:16px; }
nav button { padding:22px 18px; gap:14px; }
nav strong { display:block; font-size:16px; margin-bottom:5px; }
.inventory { --tone:#54e3b1; }
.bom-check { --tone:#b3a4ff; }
.flash { --tone:#ffbf69; }
.tile { color:var(--tone); background:color-mix(in srgb,var(--tone) 12%,transparent); }
.arrow { margin-left:auto; }
nav button:hover, .feature:hover { border-color:var(--tone,var(--accent)); background-color:#152b40; }
.recent { padding:0 22px 6px; }
h2 { font-size:15px; padding:16px 0; }
.log-row,.recent p { padding:11px 0; border-top:1px solid var(--border); }
.log-row { grid-template-columns:76px 1fr 2fr auto; gap:12px; }
.log-row>* { white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.badge { color:#82d7fc; background:#153249; font-size:12px; padding:3px 8px; border-radius:5px; justify-self:start; }
.in,.import,.solder_restore { color:#60e2b5; background:#11362f; }
.out,.delete,.solder_deduct { color:#ffc267; background:#392d1c; }
footer { margin-top:auto; display:flex; justify-content:center; }
@media (max-width:1080px) {
  nav button { padding:18px 12px; gap:10px; }
}
@media (max-width:940px) {
  nav { grid-template-columns:1fr; }
  .metrics { grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); row-gap:18px; }
}
@media (max-width:600px) {
  .art { display:none; }
  .summary { max-width:100%; }
  .log-row { grid-template-columns:68px 1fr auto; }
  .log-row span[title] { grid-column:2/-1; grid-row:2; }
}
</style>
