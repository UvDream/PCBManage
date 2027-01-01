<template>
  <aside class="detail-panel">
    <div v-if="!component" class="empty-state">
      <div class="empty-icon"><Search :size="34" aria-hidden="true" /></div>
      <h3>选择元器件</h3>
      <p>点击电路板或左侧列表中的器件，查看实物图、封装和电气参数。</p>
      <div class="quick-tips">
        <div class="tip-item"><MousePointer2 :size="16" aria-hidden="true" /> 点击器件可定位并高亮同型号</div>
        <div class="tip-item"><ScanSearch :size="16" aria-hidden="true" /> 右键点击列表项可替换器件</div>
        <div class="tip-item"><CircleCheck :size="16" aria-hidden="true" /> 勾选已焊接会扣减库存</div>
      </div>
    </div>

    <div v-else class="detail-content">
      <!-- Header -->
      <div class="detail-header">
        <div class="header-top">
          <span class="badge-designator">{{ component.designator || component.name || '未知位号' }}</span>
          <span v-if="component.resolvedLcscCode" class="badge-lcsc">
            {{ component.resolvedLcscCode }}
          </span>
          <span v-else class="badge-nolcsc">通用阻容 / 无立创编号</span>
        </div>
        <h2 class="comp-title">{{ lcsc?.productModel || component.name || component.footprint }}</h2>
        <div class="comp-subtitle">
          <span>封装: <strong>{{ component.footprint || '-' }}</strong></span>
          <span v-if="component.manufacturer || lcsc?.brandName">
            · 品牌: <strong>{{ lcsc?.brandName || component.manufacturer }}</strong>
          </span>
          <span v-if="stockQty !== null" class="stock-inline" :class="{ empty: stockQty === 0 }">
            · 库存: <strong>{{ stockQty }} 个</strong>
          </span>
          <span v-else class="stock-inline unstocked">· 未入库</span>
        </div>
      </div>

      <!-- Action Bar -->
      <div class="action-bar">
        <button
          class="btn-solder"
          :class="{ soldered: isSoldered, locked: isBoardLocked }"
          @click="$emit('toggle-soldered', component.id)"
        >
          {{ isBoardLocked ? (isSoldered ? '已完工锁定 (已焊)' : '已完工锁定') : (isSoldered ? '已完成焊接 (点击取消)' : '标记为已焊接') }}
        </button>
        <button
          class="btn-highlight"
          :class="{ active: isSameHighlighted }"
          @click="$emit('highlight-same', component)"
          title="在 3D 板上高亮所有相同型号/规格的元器件"
        >
          高亮同型号 ({{ sameCount }})
        </button>
      </div>
      <button
        v-if="sameCount > 1 && !isBoardLocked"
        class="btn-batch-solder"
        @click="$emit('solder-same', component)"
      >
        <Zap :size="16" aria-hidden="true" /> 一键焊完同型号全部 {{ sameCount }} 个（批量扣库存）
      </button>

      <!-- Polarity / Orientation Alert Card -->
      <div class="polarity-card" :class="polarity.level">
        <div class="pol-title">{{ polarity.title }}</div>
        <div class="pol-guide">{{ polarity.guide }}</div>
        <div v-if="polarity.pinHints.length" class="pol-pins">
          <span v-for="(hint, idx) in polarity.pinHints" :key="idx" class="pol-pin-pill">{{ hint }}</span>
          <span class="pol-3d-tip">3D 板上红点标注 1 脚</span>
        </div>
      </div>

      <!-- LCSC Bag Sticker / Label Quick-Find Card -->
      <div v-if="component.resolvedLcscCode || lcsc" class="bag-label-card">
        <div class="bag-label-header">
          <span class="bag-label-title"><Tag :size="16" aria-hidden="true" /> 找货标签对照（订单 SO2612143394）</span>
          <div class="bag-pills">
            <span v-if="component.orderInfo?.qty" class="bag-order-pill">袋装 {{ component.orderInfo.qty }}</span>
            <span class="bag-qty-pill">本板需 {{ sameCount }} 个</span>
          </div>
        </div>

        <div class="sticker-paper">
          <div class="sticker-top-row">
            <span class="sticker-code">{{ component.resolvedLcscCode || lcsc?.productCode }}</span>
            <span class="sticker-category">{{ cnCategory }}</span>
          </div>

          <div class="sticker-body">
            <div class="sticker-lines">
              <div class="sticker-spec">{{ keySpecLine }}</div>
              <div class="sticker-line">{{ lcsc?.encapStandard || component.footprint }}</div>
              <div class="sticker-line strong">{{ lcsc?.productModel || component.name }}</div>
              <div class="sticker-line">{{ component.manufacturer || lcsc?.brandName || '-' }}</div>
            </div>

            <!-- Visual QR motif matching LCSC sticker layout -->
            <div class="sticker-qr" title="立创货袋二维码样式示意">
              <svg viewBox="0 0 36 36" width="54" height="54">
                <rect x="1" y="1" width="10" height="10" fill="none" stroke="#111827" stroke-width="2"/>
                <rect x="4" y="4" width="4" height="4" fill="#111827"/>
                <rect x="25" y="1" width="10" height="10" fill="none" stroke="#111827" stroke-width="2"/>
                <rect x="28" y="4" width="4" height="4" fill="#111827"/>
                <rect x="1" y="25" width="10" height="10" fill="none" stroke="#111827" stroke-width="2"/>
                <rect x="4" y="28" width="4" height="4" fill="#111827"/>
                <path d="M14 2h3v3h-3zm5 0h3v3h-3zm-5 5h5v3h-5zm7 2h2v4h-2zm-19 5h4v3H2zm7 0h3v5H9zm5 2h6v2h-6zm8 0h3v4h-3zm4 2h6v2h-6zm-12 4h3v5h-3zm5 2h4v3h-4zm6 0h3v5h-3zm5 3h4v2h-4zm-10 4h3v3h-3zm5 2h5v3h-5zm7 0h3v4h-3z" fill="#111827"/>
              </svg>
            </div>
          </div>

          <div class="sticker-footer">
            <div class="sticker-barcode" />
            <button class="copy-code-btn" @click="copyCode(component.resolvedLcscCode || lcsc?.productCode)">
              {{ copied ? '已复制 ✓' : '复制编号' }}
            </button>
          </div>
        </div>
      </div>

      <!-- LCSC Product Images -->
      <div class="section-card">
        <div class="section-title">
          <span>立创商城实物图</span>
          <span v-if="lcsc?.images?.length" class="img-count">{{ activeImgIdx + 1 }} / {{ lcsc.images.length }}</span>
        </div>

        <div v-if="lcsc?.images?.length" class="image-gallery">
          <div class="main-img-box">
            <img
              :src="lcsc.images[activeImgIdx]"
              :alt="lcsc.productModel || component.name"
              @error="onImgError"
            />
          </div>
          <div v-if="lcsc.images.length > 1" class="thumb-row">
            <button
              v-for="(img, idx) in lcsc.images"
              :key="img"
              class="thumb-btn"
              :class="{ active: idx === activeImgIdx }"
              @click="activeImgIdx = idx"
            >
              <img :src="img" alt="缩略图" />
            </button>
          </div>
        </div>

        <div v-else class="no-image-box">
          <div class="no-img-pkg">{{ component.footprint }}</div>
          <p>该元器件未绑定立创商城编号（常见于通用阻容 {{ component.name }}），请核对封装 <strong>{{ component.footprint }}</strong> 与标称值 <strong>{{ component.name || component.designator }}</strong>。</p>
        </div>
      </div>

      <!-- LCSC & EDA Parameters -->
      <div class="section-card">
        <div class="section-title">
          <span>元器件参数</span>
          <span v-if="lcsc?.catalogName" class="cat-tag">{{ lcsc.catalogName }}</span>
        </div>

        <div class="param-table">
          <div class="param-row">
            <span class="param-key">位号 / 标识</span>
            <span class="param-val">{{ component.designator || '-' }}</span>
          </div>
          <div class="param-row">
            <span class="param-key">器件值 / 型号</span>
            <span class="param-val">{{ component.name || lcsc?.productModel || '-' }}</span>
          </div>
          <div class="param-row">
            <span class="param-key">PCB 封装</span>
            <span class="param-val">{{ component.footprint || '-' }}</span>
          </div>
          <div class="param-row">
            <span class="param-key">坐标 / 旋转</span>
            <span class="param-val">
              ({{ (component.x * 0.0254).toFixed(2) }}mm, {{ (component.y * 0.0254).toFixed(2) }}mm) · {{ Math.round(component.rotation) }}°
            </span>
          </div>
          <div v-if="lcsc?.stockNumber !== undefined" class="param-row">
            <span class="param-key">立创参考库存</span>
            <span class="param-val highlight-stock">{{ lcsc.stockNumber.toLocaleString() }} pcs</span>
          </div>
          <template v-if="lcsc?.params?.length">
            <div v-for="p in lcsc.params" :key="p.name" class="param-row">
              <span class="param-key">{{ p.name }}</span>
              <span class="param-val">{{ p.value }}</span>
            </div>
          </template>
          <template v-else-if="edaOtherParams.length">
            <div v-for="[k, v] in edaOtherParams" :key="k" class="param-row">
              <span class="param-key">{{ k }}</span>
              <span class="param-val">{{ v }}</span>
            </div>
          </template>
        </div>
      </div>

      <!-- Links -->
      <div v-if="lcsc?.lcscUrl || lcsc?.pdfUrl || component.other?.Datasheet" class="links-row">
        <a
          v-if="lcsc?.lcscUrl"
          :href="lcsc.lcscUrl"
          class="link-btn primary"
          @click.prevent="openExternalUrl(lcsc.lcscUrl)"
        >
          打开立创商城商品页 ↗
        </a>
        <a
          v-if="lcsc?.pdfUrl || component.other?.Datasheet"
          :href="lcsc?.pdfUrl || component.other?.Datasheet"
          class="link-btn"
          @click.prevent="openExternalUrl(lcsc?.pdfUrl || component.other?.Datasheet)"
        >
          查看数据手册 (PDF) ↗
        </a>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { CircleCheck, Search, Zap, MousePointer2, ScanSearch, Tag } from 'lucide-vue-next';
import { ref, computed, watch } from 'vue';
import { getComponentPolarityInfo } from '../utils/polarityHelper.js';
import { openExternalUrl } from '../utils/openExternal.js';

const props = defineProps({
  component: { type: Object, default: null },
  isSoldered: { type: Boolean, default: false },
  sameCount: { type: Number, default: 1 },
  isSameHighlighted: { type: Boolean, default: false },
  stockQty: { type: Number, default: null },
  isBoardLocked: { type: Boolean, default: false },
});

defineEmits(['toggle-soldered', 'highlight-same', 'solder-same']);

const activeImgIdx = ref(0);
const copied = ref(false);

watch(() => props.component?.id, () => {
  activeImgIdx.value = 0;
  copied.value = false;
});

const lcsc = computed(() => props.component?.lcscDetail || null);
const polarity = computed(() => getComponentPolarityInfo(props.component));

const CATEGORY_CN_MAP = {
  'Chip Resistor - Surface Mount': '贴片电阻',
  'Ceramic Capacitors': '贴片电容 (MLCC)',
  'Aluminum Electrolytic Capacitors': '贴片电解电容',
  'Fixed Inductors': '一体成型电感',
  'Single Diodes': '开关/肖特基二极管',
  'Single FETs, MOSFETs': '场效应管 (MOSFET)',
  'Microcontrollers': '单片机 (MCU)',
  'NTC Thermistors': 'NTC 热敏电阻',
  'Voltage Regulators - Linear, Low Drop Out (LDO) Regulators': '线性稳压器 (LDO)',
  'Headers, Male Pins': '贴片针座 / 连接器',
};

const cnCategory = computed(() => {
  const cat = lcsc.value?.catalogName || '';
  return CATEGORY_CN_MAP[cat] || cat || '电子元器件';
});

const keySpecLine = computed(() => {
  const params = lcsc.value?.params || [];
  const findVal = (keys) => params.find((p) => keys.some((k) => p.name?.includes(k)))?.value;
  const parts = [
    findVal(['阻值', '容值', '电感值', '输出电压']),
    findVal(['精度']),
    findVal(['额定电压', '最大工作电压', '功率', '额定电流', '漏源电压', 'CPU最大主频']),
    findVal(['温度系数', 'B值']),
  ].filter((v) => v && v !== '-');
  return parts.slice(0, 3).join(' ') || props.component?.name || '-';
});

async function copyCode(code) {
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1500);
  } catch {
    // ignore
  }
}

const edaOtherParams = computed(() => {
  const other = props.component?.other || {};
  const skip = new Set(['3D Model', '3D Model Title', 'Origin Footprint', 'Footprint']);
  return Object.entries(other).filter(([k, v]) => v && !skip.has(k));
});

function onImgError(e) {
  const remote = lcsc.value?.remoteImages?.[activeImgIdx.value];
  if (remote && e.target.src !== remote) {
    e.target.src = remote;
  }
}
</script>

<style scoped>
.detail-panel {
  width: clamp(300px, 27vw, 390px);
  min-width: 300px;
  height: 100%;
  background: var(--bg-panel);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px 24px;
  text-align: center;
}

.empty-icon {
  font-size: 42px;
  margin-bottom: 14px;
}

.empty-state h3 {
  font-size: 16px;
  margin-bottom: 8px;
}

.empty-state p {
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin-bottom: 24px;
}

.quick-tips {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: left;
}

.tip-item {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 12px;
  color: var(--text-secondary);
}

.detail-content {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.detail-header {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.header-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.badge-designator {
  background: rgba(56, 189, 248, 0.18);
  color: var(--accent);
  border: 1px solid rgba(56, 189, 248, 0.4);
  font-weight: 700;
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
}

.badge-lcsc {
  background: rgba(34, 197, 94, 0.16);
  color: #4ade80;
  border: 1px solid rgba(34, 197, 94, 0.35);
  font-size: 12px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 6px;
}

.badge-nolcsc {
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-secondary);
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 6px;
}

.comp-title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
  word-break: break-word;
}

.comp-subtitle {
  font-size: 12px;
  color: var(--text-secondary);
}

.comp-subtitle strong {
  color: var(--text-primary);
  font-weight: 500;
}

.stock-inline strong {
  color: #4ade80;
}

.stock-inline.empty strong {
  color: #f87171;
}

.stock-inline.unstocked {
  color: #64748b;
}

.action-bar {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
}

.btn-solder {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #1e293b;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}

.btn-solder:hover {
  border-color: var(--success);
}

.btn-solder.soldered {
  background: rgba(34, 197, 94, 0.18);
  border-color: var(--success);
  color: #4ade80;
}

.btn-solder.locked {
  opacity: 0.65;
  cursor: not-allowed;
}

.btn-batch-solder {
  width: 100%;
  margin-top: -6px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px dashed rgba(56, 189, 248, 0.5);
  background: rgba(56, 189, 248, 0.08);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.btn-batch-solder:hover {
  background: rgba(56, 189, 248, 0.16);
}

.polarity-card {
  border-radius: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  background: #0f172a;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.polarity-card.polar {
  background: rgba(239, 68, 68, 0.11);
  border-color: rgba(239, 68, 68, 0.45);
}

.polarity-card.pin1 {
  background: rgba(56, 189, 248, 0.1);
  border-color: rgba(56, 189, 248, 0.38);
}

.polarity-card.nonpolar {
  background: rgba(148, 163, 184, 0.08);
  border-color: rgba(148, 163, 184, 0.2);
}

.pol-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-primary);
}

.polarity-card.polar .pol-title {
  color: #fca5a5;
}

.polarity-card.pin1 .pol-title {
  color: #7dd3fc;
}

.pol-guide {
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.pol-pins {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.pol-pin-pill {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid #334155;
  color: #e2e8f0;
}

.pol-3d-tip {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(239, 68, 68, 0.2);
  color: #fca5a5;
  font-weight: 600;
}

.btn-highlight {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #1e293b;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}

.btn-highlight:hover,
.btn-highlight.active {
  border-color: var(--warning);
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.15);
}

.section-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}

.section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 10px;
  color: var(--text-primary);
}

.img-count {
  font-size: 11px;
  color: var(--text-secondary);
  font-weight: 400;
}

.cat-tag {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
  background: #0f172a;
  color: var(--text-secondary);
  font-weight: 400;
}

.image-gallery {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.main-img-box {
  width: 100%;
  height: 210px;
  background: #ffffff;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 8px;
}

.main-img-box img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.thumb-row {
  display: flex;
  gap: 8px;
}

.thumb-btn {
  width: 48px;
  height: 48px;
  border-radius: 6px;
  border: 2px solid transparent;
  background: #ffffff;
  padding: 2px;
  cursor: pointer;
  overflow: hidden;
}

.thumb-btn.active {
  border-color: var(--accent);
}

.thumb-btn img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.no-image-box {
  background: #0f172a;
  border: 1px dashed #334155;
  border-radius: 8px;
  padding: 18px 14px;
  text-align: center;
}

.no-img-pkg {
  display: inline-block;
  font-family: monospace;
  font-size: 15px;
  font-weight: 700;
  color: var(--accent);
  background: rgba(56, 189, 248, 0.12);
  padding: 4px 10px;
  border-radius: 6px;
  margin-bottom: 8px;
}

.no-image-box p {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.55;
}

.param-table {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border);
}

.param-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding: 7px 0;
  border-bottom: 1px solid rgba(38, 49, 72, 0.65);
  font-size: 12px;
}

.param-key {
  color: var(--text-secondary);
  flex-shrink: 0;
  max-width: 45%;
}

.param-val {
  color: var(--text-primary);
  text-align: right;
  word-break: break-word;
  font-weight: 500;
}

.highlight-stock {
  color: #4ade80;
}

.links-row {
  display: flex;
  gap: 8px;
}

.link-btn {
  flex: 1;
  text-align: center;
  text-decoration: none;
  font-size: 12px;
  font-weight: 600;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: #1e293b;
  color: var(--text-primary);
  transition: all 0.15s;
}

.link-btn:hover {
  border-color: var(--accent);
}

.link-btn.primary {
  background: rgba(56, 189, 248, 0.16);
  border-color: rgba(56, 189, 248, 0.5);
  color: var(--accent);
}

/* LCSC Bag Sticker Card */
.bag-label-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px 12px;
}

.bag-label-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
}

.bag-label-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.bag-pills {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.bag-order-pill {
  font-size: 11px;
  font-weight: 600;
  color: #38bdf8;
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.35);
  padding: 1px 7px;
  border-radius: 99px;
}

.bag-qty-pill {
  font-size: 11px;
  font-weight: 700;
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.16);
  border: 1px solid rgba(245, 158, 11, 0.4);
  padding: 1px 8px;
  border-radius: 99px;
}

.sticker-paper {
  background: #f8fafc;
  color: #0f172a;
  border-radius: 8px;
  padding: 10px 12px;
  border-left: 4px solid #dc2626;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}

.sticker-top-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.sticker-code {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: #0f172a;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.sticker-category {
  font-size: 11px;
  font-weight: 600;
  color: #334155;
  text-align: right;
}

.sticker-body {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.sticker-lines {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.sticker-spec {
  font-size: 13px;
  font-weight: 700;
  color: #0369a1;
}

.sticker-line {
  font-size: 11px;
  color: #334155;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sticker-line.strong {
  font-weight: 700;
  color: #0f172a;
}

.sticker-qr {
  flex-shrink: 0;
  padding: 2px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
  display: flex;
}

.sticker-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed #cbd5e1;
}

.sticker-barcode {
  flex: 1;
  height: 14px;
  background: repeating-linear-gradient(
    90deg,
    #0f172a 0px,
    #0f172a 2px,
    transparent 2px,
    transparent 4px,
    #0f172a 4px,
    #0f172a 5px,
    transparent 5px,
    transparent 8px
  );
  opacity: 0.78;
}

.copy-code-btn {
  background: #0f172a;
  color: #f8fafc;
  border: none;
  border-radius: 5px;
  padding: 3px 9px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.copy-code-btn:hover {
  background: #1e293b;
}
</style>
