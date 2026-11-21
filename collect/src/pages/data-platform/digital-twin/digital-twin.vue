<!--
  数字孪生（数据中台 · 空间态势大屏）
  ============================================================================
  页内沉浸式大屏：顶部标题栏（实时时钟 + 全局指标）、左/中/右三栏、中央大 3D + HUD、
  底部告警滚动条、右上角全屏按钮。保留 3D ↔ 图表双向联动与状态同源着色。
-->
<template>
  <div ref="screenRef" class="dt-screen">
    <!-- 顶部标题栏 -->
    <header class="dt-topbar">
      <div class="dt-topbar__side dt-topbar__side--left">
        <span class="dt-topbar__chip"><i></i> 实时在线</span>
        <span class="dt-topbar__chip">{{ deviceCount }} 台设备</span>
      </div>

      <div class="dt-topbar__center">
        <span class="dt-topbar__wing dt-topbar__wing--l"></span>
        <div class="dt-topbar__titles">
          <h5 class="dt-topbar__title">数字孪生 · 厂区态势中心</h5>
          <span class="dt-topbar__sub">DIGITAL TWIN OPERATION CENTER</span>
        </div>
        <span class="dt-topbar__wing dt-topbar__wing--r"></span>
      </div>

      <div class="dt-topbar__side dt-topbar__side--right">
        <span class="dt-topbar__clock">{{ clock }}</span>
        <button type="button" class="dt-topbar__fs" :title="isFullscreen ? '退出全屏' : '全屏'" @click="toggleFullscreen">
          <el-icon v-if="isFullscreen"><Close /></el-icon>
          <el-icon v-else><FullScreen /></el-icon>
        </button>
      </div>
    </header>

    <!-- 顶部全局指标 -->
    <div class="dt-metrics">
      <div v-for="metric in metrics" :key="metric.label" class="dt-metric">
        <span class="dt-metric__label">{{ metric.label }}</span>
        <span class="dt-metric__value" :style="{ color: metric.color }">
          {{ metric.value }}<em>{{ metric.unit }}</em>
        </span>
        <span class="dt-metric__bar"><i :style="{ width: metric.percent, background: metric.color }"></i></span>
      </div>
    </div>

    <!-- 三栏主体 -->
    <div class="dt-body">
      <!-- 左栏：状态分布 + 设备列表 -->
      <aside class="dt-col dt-col--left">
        <section class="dt-panel">
          <header class="dt-panel__head"><span>设备状态分布</span><i class="dt-panel__line"></i></header>
          <div class="dt-status-grid">
            <div v-for="item in statusSummary" :key="item.status" class="dt-status-item">
              <span class="dt-status-item__num" :style="{ color: item.color }">{{ item.count }}</span>
              <span class="dt-status-item__label">{{ item.label }}</span>
              <i class="dt-status-item__dot" :style="{ background: item.color }"></i>
            </div>
          </div>
        </section>

        <section class="dt-panel dt-panel--grow">
          <header class="dt-panel__head"><span>设备台账</span><i class="dt-panel__line"></i></header>
          <ul class="dt-devices">
            <li
              v-for="device in devices"
              :key="device.id"
              :class="['dt-devices__item', { 'is-active': selectedId === device.id }]"
              @click="selectDevice(device.id)"
            >
              <i class="dt-dot" :style="{ background: statusColor(device.status) }"></i>
              <span class="dt-devices__name">{{ device.name }}</span>
              <span class="dt-devices__val">{{ device.value.toFixed(device.decimals) }}{{ device.unit }}</span>
            </li>
          </ul>
        </section>
      </aside>

      <!-- 中栏：3D 场景 -->
      <main class="dt-stage-wrap">
        <TwinScene class="dt-stage" :selected-id="selectedId" @select="selectDevice" />
      </main>

      <!-- 右栏：选中设备 + 趋势 + 占比 -->
      <aside class="dt-col dt-col--right">
        <section class="dt-panel dt-selected">
          <header class="dt-panel__head"><span>选中设备</span><i class="dt-panel__line"></i></header>
          <div class="dt-selected__name">
            <i class="dt-dot" :style="{ background: activeStatusColor }"></i>
            {{ activeDevice.name }}
            <span class="dt-selected__status" :style="{ color: activeStatusColor }">{{ statusLabel }}</span>
          </div>
          <div class="dt-selected__value">
            <span class="dt-selected__num">{{ activeValue }}</span>
            <span class="dt-selected__unit">{{ activeDevice.unit }}</span>
          </div>
          <footer class="dt-selected__meta">
            <span>{{ activeDevice.tagLabel }}</span>
            <span>占比 {{ activeDevice.share }}%</span>
            <span>{{ activeTagCount }} 数据点</span>
          </footer>
        </section>

        <section class="dt-panel dt-panel--grow">
          <TwinTrendChart :device="activeDevice" />
        </section>

        <section class="dt-panel dt-panel--grow">
          <TwinShareChart :selected-id="selectedId" @select="selectDevice" />
        </section>
      </aside>
    </div>

    <!-- 底部告警滚动 -->
    <footer class="dt-alarmbar">
      <span class="dt-alarmbar__tag"><i></i> 实时告警</span>
      <div class="dt-alarmbar__viewport">
        <ul class="dt-alarmbar__track" :style="{ animationDuration: `${alarmDuration}s` }">
          <template v-for="round in 2" :key="round">
            <li v-for="item in alarmList" :key="`${round}-${item.id}`" class="dt-alarmbar__item" @click="selectDevice(item.id)">
              <i class="dt-dot" :style="{ background: statusColor(item.status) }"></i>
              {{ item.name }} · {{ item.label }} {{ item.value }}{{ item.unit }}（阈值 {{ item.limit }}{{ item.unit }}）
              <span>定位 →</span>
            </li>
          </template>
        </ul>
      </div>
    </footer>
  </div>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Close, FullScreen } from '@element-plus/icons-vue';
import TwinScene from './components/TwinScene.vue';
import TwinTrendChart from './components/TwinTrendChart.vue';
import TwinShareChart from './components/TwinShareChart.vue';
import {
  STATUS_SUMMARY,
  TWIN_DEVICES,
  TWIN_STATUS_COLOR,
  TWIN_STATUS_LABEL,
  alarmList,
  deviceById,
  tagsOfDevice,
  type TwinStatus,
} from './twin-data';

defineOptions({ name: 'DigitalTwin' });

const screenRef = ref<HTMLElement | null>(null);
const selectedId = ref(TWIN_DEVICES[0].id);
const clock = ref('');
const isFullscreen = ref(false);
let clockTimer = 0;

const selectDevice = (id: string) => {
  selectedId.value = id;
};

const activeDevice = computed(() => deviceById(selectedId.value));
const activeStatusColor = computed(() => TWIN_STATUS_COLOR[activeDevice.value.status]);
const statusLabel = computed(() => TWIN_STATUS_LABEL[activeDevice.value.status]);
const activeValue = computed(() => activeDevice.value.value.toFixed(activeDevice.value.decimals));
const activeTagCount = computed(() => tagsOfDevice(activeDevice.value.id).length);
const statusColor = (status: TwinStatus) => TWIN_STATUS_COLOR[status];

const deviceCount = TWIN_DEVICES.length;
const devices = TWIN_DEVICES;
const statusSummary = STATUS_SUMMARY;
const alarmCount = alarmList.length;
const onlineCount = TWIN_DEVICES.filter((d) => d.status !== 'alarm').length;

const metrics = computed(() => [
  { label: '设备总数', value: deviceCount, unit: '台', color: '#3681ff', percent: '100%' },
  { label: '在线设备', value: onlineCount, unit: '台', color: '#38d39f', percent: `${(onlineCount / deviceCount) * 100}%` },
  { label: '活动告警', value: alarmCount, unit: '条', color: '#ff5a3c', percent: `${(alarmCount / deviceCount) * 100}%` },
  { label: '综合负荷', value: TWIN_DEVICES.reduce((a, d) => a + d.share, 0), unit: '%', color: '#7c5cff', percent: '100%' },
]);

/** 告警条滚动时长：条数越多越慢 */
const alarmDuration = Math.max(18, alarmList.length * 5);

const tick = () => {
  clock.value = new Date().toLocaleString('zh-CN', { hour12: false });
};

const onFullscreenChange = () => {
  isFullscreen.value = Boolean(document.fullscreenElement);
};

const toggleFullscreen = () => {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => undefined);
  } else {
    const req = screenRef.value?.requestFullscreen?.();
    req?.catch(() => undefined);
  }
};

onMounted(() => {
  tick();
  clockTimer = window.setInterval(tick, 1000);
  document.addEventListener('fullscreenchange', onFullscreenChange);
});

onBeforeUnmount(() => {
  window.clearInterval(clockTimer);
  document.removeEventListener('fullscreenchange', onFullscreenChange);
});
</script>

<style lang="less" scoped>
.dt-screen {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  padding: 16px 18px 14px;
  overflow: hidden;
  color: #cbd5e8;
  background:
    radial-gradient(1000px 420px at 50% -10%, rgb(54 94 180 / 22%), transparent 70%),
    radial-gradient(700px 500px at 100% 100%, rgb(124 92 255 / 12%), transparent 70%),
    #070b14;
}

// ── 顶部标题栏 ──────────────────────────────────────────
.dt-topbar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 12px;
  align-items: center;
  padding-bottom: 14px;
  border-bottom: 1px solid rgb(124 160 255 / 16%);

  &__side {
    display: flex;
    gap: 10px;
    align-items: center;

    &--right {
      justify-content: flex-end;
    }
  }

  &__chip {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    padding: 4px 10px;
    font-size: 11px;
    color: #9fb3d4;
    background: rgb(255 255 255 / 4%);
    border: 1px solid rgb(255 255 255 / 8%);
    border-radius: 4px;

    i {
      width: 6px;
      height: 6px;
      background: #38d39f;
      border-radius: 50%;
      box-shadow: 0 0 8px #38d39f;
      animation: dt-blink 2s ease-in-out infinite;
    }
  }

  &__center {
    display: flex;
    gap: 16px;
    align-items: center;
  }

  &__wing {
    width: 70px;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgb(124 160 255 / 60%));

    &--r {
      background: linear-gradient(90deg, rgb(124 160 255 / 60%), transparent);
    }
  }

  &__titles {
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  &__title {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: 0.14em;
    background: linear-gradient(180deg, #fff, #8fb6ff);
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
  }

  &__sub {
    margin-top: 3px;
    font-family: var(--ai-font-mono);
    font-size: 9px;
    letter-spacing: 0.32em;
    color: #5c7398;
  }

  &__clock {
    font-family: var(--ai-font-mono);
    font-size: 12px;
    color: #9fb3d4;
  }

  &__fs {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    font-size: 14px;
    color: #9fb3d4;
    cursor: pointer;
    background: rgb(255 255 255 / 4%);
    border: 1px solid rgb(255 255 255 / 10%);
    border-radius: 4px;

    &:hover {
      color: #fff;
      border-color: rgb(124 160 255 / 50%);
    }
  }
}

// ── 全局指标 ────────────────────────────────────────────
.dt-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 14px 0;

  @media (max-width: 900px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.dt-metric {
  padding: 10px 14px;
  background: linear-gradient(135deg, rgb(255 255 255 / 4%), rgb(255 255 255 / 1%));
  border: 1px solid rgb(255 255 255 / 7%);
  border-radius: 6px;

  &__label {
    font-size: 11px;
    color: #8095b8;
  }

  &__value {
    display: block;
    margin: 4px 0 6px;
    font-family: var(--ai-font-mono);
    font-size: 24px;
    font-weight: 600;
    line-height: 1;

    em {
      margin-left: 4px;
      font-size: 11px;
      font-style: normal;
      color: #8095b8;
    }
  }

  &__bar {
    display: block;
    height: 3px;
    overflow: hidden;
    background: rgb(255 255 255 / 6%);
    border-radius: 3px;

    i {
      display: block;
      height: 100%;
      border-radius: 3px;
      transition: width 0.4s ease;
    }
  }
}

// ── 三栏主体 ────────────────────────────────────────────
.dt-body {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(220px, 0.85fr) minmax(0, 2.2fr) minmax(240px, 0.95fr);
  gap: 12px;
  min-height: 0;
  overflow: hidden;
}

.dt-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: hidden;
}

.dt-stage-wrap {
  min-height: 0;
}

// ── 面板 ────────────────────────────────────────────────
.dt-panel {
  position: relative;
  padding: 12px 14px;
  background: rgb(12 20 36 / 72%);
  border: 1px solid rgb(124 160 255 / 14%);
  border-radius: 6px;
  backdrop-filter: blur(4px);

  &::before,
  &::after {
    position: absolute;
    width: 10px;
    height: 10px;
    content: '';
    border-color: rgb(124 160 255 / 55%);
    border-style: solid;
  }

  &::before {
    top: -1px;
    left: -1px;
    border-width: 1px 0 0 1px;
  }

  &::after {
    right: -1px;
    bottom: -1px;
    border-width: 0 1px 1px 0;
  }

  &--grow {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  &__head {
    display: flex;
    gap: 10px;
    align-items: center;
    margin-bottom: 10px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: #cfe0ff;
  }

  &__line {
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, rgb(124 160 255 / 35%), transparent);
  }
}

// ── 左栏状态 / 设备 ─────────────────────────────────────
.dt-status-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.dt-status-item {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  align-items: center;
  padding: 10px 4px;
  background: rgb(255 255 255 / 3%);
  border: 1px solid rgb(255 255 255 / 5%);
  border-radius: 4px;

  &__num {
    font-family: var(--ai-font-mono);
    font-size: 22px;
    font-weight: 600;
    line-height: 1;
  }

  &__label {
    font-size: 10px;
    color: #8095b8;
  }

  &__dot {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
  }
}

.dt-devices {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  padding: 0;
  margin: 0;
  overflow-y: auto;
  list-style: none;

  &__item {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 10px;
    font-size: 12px;
    cursor: pointer;
    background: rgb(255 255 255 / 2%);
    border: 1px solid transparent;
    border-radius: 4px;
    transition: background 0.15s ease, border-color 0.15s ease;

    &:hover {
      background: rgb(124 160 255 / 10%);
    }

    &.is-active {
      background: rgb(124 160 255 / 14%);
      border-color: rgb(124 160 255 / 40%);
      box-shadow: inset 2px 0 0 #7c9fff;
    }
  }

  &__name {
    flex: 1;
    color: #cbd5e8;
  }

  &__val {
    font-family: var(--ai-font-mono);
    font-size: 11px;
    color: #8095b8;
  }
}

.dt-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

// ── 右栏选中设备 ────────────────────────────────────────
.dt-selected {
  &__name {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 14px;
    font-weight: 600;
    color: #fff;
  }

  &__status {
    margin-left: auto;
    font-size: 11px;
    font-weight: 400;
  }

  &__value {
    display: flex;
    gap: 6px;
    align-items: baseline;
    margin: 10px 0 8px;
  }

  &__num {
    font-family: var(--ai-font-mono);
    font-size: 32px;
    font-weight: 600;
    line-height: 1;
    color: #fff;
  }

  &__unit {
    font-size: 12px;
    color: #8095b8;
  }

  &__meta {
    display: flex;
    gap: 12px;
    padding-top: 8px;
    font-size: 10px;
    color: #6f84a8;
    border-top: 1px dashed rgb(255 255 255 / 8%);
  }
}

// 面板内的图表组件改用透明背景，融入大屏；并且吃满面板剩余高度（不再固定 170/190）
.dt-col :deep(.twin-trend),
.dt-col :deep(.twin-share) {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 0;
  background: transparent;
  border: 0;
}

.dt-col .dt-panel--grow :deep(.twin-trend__chart),
.dt-col .dt-panel--grow :deep(.twin-share__chart) {
  flex: 1;
  height: auto;
  min-height: 100px;
}

// ── 底部告警滚动 ────────────────────────────────────────
.dt-alarmbar {
  display: flex;
  gap: 14px;
  align-items: center;
  height: 40px;
  padding: 0 14px;
  margin-top: 12px;
  overflow: hidden;
  background: rgb(12 20 36 / 80%);
  border: 1px solid rgb(124 160 255 / 14%);
  border-radius: 6px;

  &__tag {
    display: inline-flex;
    flex: 0 0 auto;
    gap: 7px;
    align-items: center;
    font-size: 11px;
    font-weight: 600;
    color: #ff8a70;

    i {
      width: 7px;
      height: 7px;
      background: #ff5a3c;
      border-radius: 50%;
      box-shadow: 0 0 8px #ff5a3c;
      animation: dt-blink 1.4s ease-in-out infinite;
    }
  }

  &__viewport {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    mask-image: linear-gradient(90deg, transparent, #000 3%, #000 97%, transparent);
  }

  &__track {
    display: flex;
    gap: 34px;
    width: max-content;
    padding: 0;
    margin: 0;
    list-style: none;
    animation: dt-marquee linear infinite;

    &:hover {
      animation-play-state: paused;
    }
  }

  &__item {
    display: flex;
    gap: 7px;
    align-items: center;
    font-size: 11px;
    white-space: nowrap;
    cursor: pointer;
    color: #9fb3d4;

    &:hover {
      color: #fff;
    }

    span {
      color: #7c9fff;
    }
  }
}

@keyframes dt-marquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}

@keyframes dt-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

/**
 * 降级策略（放在最后，确保覆盖上面的弹性规则）
 * - 窄屏：三栏挤不下 → 单列堆叠 + 页面滚动，3D 给固定高
 * - 矮屏：保持三栏（大屏语义），但允许整体滚动，右栏图表回到固定高
 * 阈值取 860：低于此高度时右栏「选中设备 + 趋势 + 占比」三块压在一屏内会挤坏图表。
 */
@media (max-width: 1180px) {
  .dt-screen {
    flex: 0 0 auto;
    height: auto;
    min-height: 100%;
    overflow: visible;
  }

  .dt-body {
    flex: 0 0 auto;
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    overflow: visible;
  }

  .dt-col {
    overflow: visible;
  }

  .dt-stage-wrap {
    height: 440px;
  }

  .dt-panel--grow,
  .dt-devices {
    flex: 0 0 auto;
  }

  .dt-col :deep(.twin-trend),
  .dt-col :deep(.twin-share) {
    flex: 0 0 auto;
  }
}

@media (max-height: 860px) {
  .dt-screen {
    flex: 0 0 auto;
    height: auto;
    min-height: 100%;
    overflow: visible;
  }

  .dt-body {
    flex: 0 0 auto;
    min-height: 0;
    overflow: visible;
  }

  .dt-col {
    overflow: visible;
  }

  .dt-panel--grow {
    flex: 0 0 auto;
  }

  .dt-stage-wrap {
    min-height: 460px;
  }

  .dt-col :deep(.twin-trend),
  .dt-col :deep(.twin-share) {
    flex: 0 0 auto;
  }

  .dt-col .dt-panel--grow :deep(.twin-trend__chart),
  .dt-col .dt-panel--grow :deep(.twin-share__chart) {
    flex: 0 0 auto;
    height: 150px;
    min-height: 0;
  }
}
</style>
