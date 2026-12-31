<template>
  <div v-if="isTauri" class="update-wrap">
    <button
      class="update-check-btn"
      :class="{ 'has-update': Boolean(availableUpdate) }"
      :disabled="checking || installing"
      @click="availableUpdate ? (showModal = true) : checkForUpdates(true)"
    >
      <span v-if="currentVersion" class="ver-tag">v{{ currentVersion }}</span>
      <span v-if="installing">更新中 {{ progressText }}</span>
      <span v-else-if="checking">检查中...</span>
      <span v-else-if="availableUpdate">发现新版本 v{{ availableUpdate.version }}</span>
      <span v-else>检查更新</span>
    </button>

    <div v-if="statusMsg" class="update-tip" :class="statusType">
      {{ statusMsg }}
    </div>

    <div v-if="showModal && availableUpdate" class="update-mask" @click.self="!installing && (showModal = false)">
      <div class="update-card">
        <div class="update-head">
          <h3>发现新版本 v{{ availableUpdate.version }}</h3>
          <button v-if="!installing" class="update-close" @click="showModal = false">✕</button>
        </div>
        <div class="update-body">
          <p class="update-meta">当前版本：v{{ currentVersion }} → 最新版本：v{{ availableUpdate.version }}</p>
          <div v-if="availableUpdate.body" class="update-notes">{{ availableUpdate.body }}</div>
          <div v-if="installing" class="update-progress-wrap">
            <div class="update-progress-bar">
              <div class="update-progress-fill" :style="{ width: progressPct + '%' }" />
            </div>
            <div class="update-progress-text">正在下载并安装更新… {{ progressText }}</div>
          </div>
          <p v-if="errorMsg" class="update-error">{{ errorMsg }}</p>
        </div>
        <div class="update-footer">
          <button class="u-btn secondary" :disabled="installing" @click="showModal = false">稍后再说</button>
          <button class="u-btn primary" :disabled="installing" @click="installUpdate">
            {{ installing ? '下载安装中...' : '立即下载并重启更新' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, shallowRef, computed, onMounted } from 'vue';
import { getVersion } from '@tauri-apps/api/app';
import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';

const isTauri = typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);

const currentVersion = ref('');
const checking = ref(false);
const installing = ref(false);
const availableUpdate = shallowRef(null);
let rawUpdate = null;
const showModal = ref(false);
const statusMsg = ref('');
const statusType = ref('info');
const errorMsg = ref('');
const downloadedBytes = ref(0);
const totalBytes = ref(0);

const progressPct = computed(() => {
  if (!totalBytes.value) return 100;
  return Math.min(100, Math.round((downloadedBytes.value / totalBytes.value) * 100));
});

const progressText = computed(() => {
  if (!totalBytes.value) return downloadedBytes.value ? `${(downloadedBytes.value / 1024 / 1024).toFixed(1)} MB` : '';
  return `${progressPct.value}%`;
});

function showTempStatus(msg, type = 'info') {
  statusMsg.value = msg;
  statusType.value = type;
  setTimeout(() => {
    if (statusMsg.value === msg) statusMsg.value = '';
  }, 4000);
}

async function checkForUpdates(manual = false) {
  if (!isTauri || checking.value || installing.value) return;
  checking.value = true;
  errorMsg.value = '';
  try {
    const update = await check();
    if (update) {
      rawUpdate = update;
      availableUpdate.value = {
        version: update.version,
        body: update.body,
      };
      if (manual) showModal.value = true;
    } else if (manual) {
      showTempStatus(`当前已是最新版本 (v${currentVersion.value})`, 'ok');
    }
  } catch (err) {
    if (manual) {
      const msg = String(err?.message || err || '检查更新失败');
      showTempStatus(msg.includes('REPLACE_WITH') || msg.includes('OWNER/REPO')
        ? '尚未配置更新地址与签名公钥（请先完成 tauri.conf.json 配置）'
        : `检查更新失败：${msg}`, 'err');
    }
  } finally {
    checking.value = false;
  }
}

async function installUpdate() {
  if (!rawUpdate || installing.value) return;
  installing.value = true;
  errorMsg.value = '';
  downloadedBytes.value = 0;
  totalBytes.value = 0;
  try {
    await rawUpdate.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        totalBytes.value = event.data.contentLength || 0;
      } else if (event.event === 'Progress') {
        downloadedBytes.value += event.data.chunkLength || 0;
      }
    });
    await relaunch();
  } catch (err) {
    errorMsg.value = `更新失败：${err?.message || err}`;
    installing.value = false;
  }
}

onMounted(async () => {
  if (!isTauri) return;
  try {
    currentVersion.value = await getVersion();
  } catch {
    currentVersion.value = '';
  }
  checkForUpdates(false);
});
</script>

<style scoped>
.update-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.update-check-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 99px;
  border: 1px solid #334155;
  background: rgba(15, 23, 42, 0.75);
  color: #cbd5e1;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.update-check-btn:hover:not(:disabled) {
  border-color: #38bdf8;
  color: #f8fafc;
}

.update-check-btn.has-update {
  border-color: rgba(34, 197, 94, 0.55);
  background: rgba(34, 197, 94, 0.16);
  color: #4ade80;
}

.update-check-btn:disabled {
  opacity: 0.65;
  cursor: wait;
}

.ver-tag {
  color: #38bdf8;
}

.update-tip {
  font-size: 11px;
}

.update-tip.ok {
  color: #4ade80;
}

.update-tip.err {
  color: #f87171;
}

.update-mask {
  position: fixed;
  inset: 0;
  z-index: 999;
  background: rgba(2, 6, 23, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.update-card {
  width: 100%;
  max-width: 440px;
  background: #111827;
  border: 1px solid #263148;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
  text-align: left;
}

.update-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid #263148;
}

.update-head h3 {
  font-size: 15px;
  font-weight: 700;
  color: #f8fafc;
}

.update-close {
  border: none;
  background: transparent;
  color: #94a3b8;
  font-size: 15px;
  cursor: pointer;
}

.update-body {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.update-meta {
  font-size: 12px;
  color: #94a3b8;
}

.update-notes {
  font-size: 12px;
  line-height: 1.55;
  color: #e2e8f0;
  background: #0b0f17;
  border: 1px solid #1e293b;
  border-radius: 8px;
  padding: 10px 12px;
  white-space: pre-wrap;
  max-height: 180px;
  overflow-y: auto;
}

.update-progress-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.update-progress-bar {
  height: 7px;
  border-radius: 99px;
  background: #1e293b;
  overflow: hidden;
}

.update-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #0ea5e9, #22c55e);
  transition: width 0.2s ease;
}

.update-progress-text {
  font-size: 12px;
  color: #7dd3fc;
}

.update-error {
  font-size: 12px;
  color: #f87171;
}

.update-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 12px 18px;
  border-top: 1px solid #263148;
}

.u-btn {
  padding: 7px 14px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid #334155;
}

.u-btn.secondary {
  background: #1a2234;
  color: #e2e8f0;
}

.u-btn.primary {
  background: #38bdf8;
  border-color: #38bdf8;
  color: #082f49;
}

.u-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
