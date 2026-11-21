<!--
  数字孪生 —— 3D 场景容器
  ============================================================================
  挂场景、转发选中事件、把外部选中同步成高亮。场景逻辑在 useTwinScene。
  大屏化：四角取景框、扫描线、坐标刻度、顶部操作条、选中设备提示卡。
-->
<template>
  <div class="twin-scene">
    <div ref="containerRef" class="twin-scene__canvas"></div>

    <!-- 取景装饰 -->
    <span class="twin-scene__corner twin-scene__corner--tl"></span>
    <span class="twin-scene__corner twin-scene__corner--tr"></span>
    <span class="twin-scene__corner twin-scene__corner--bl"></span>
    <span class="twin-scene__corner twin-scene__corner--br"></span>
    <div class="twin-scene__scanline"></div>
    <div class="twin-scene__grid-code">SEC-A / GRID 04 · 31°12′N 121°28′E</div>

    <div class="twin-scene__hud">
      <span class="twin-scene__hint">
        <i></i> 拖拽旋转 · 滚轮缩放 · 点击设备联动
      </span>
      <span class="twin-scene__view">PERSPECTIVE / LIVE</span>
      <button type="button" class="twin-scene__btn" @click="resetView">⟲ 重置视角</button>
    </div>

    <transition name="twin-tip">
      <div v-if="activeDevice" :key="activeDevice.id" class="twin-scene__tip">
        <span class="twin-scene__tip-name">
          <i :style="{ background: activeColor }"></i>
          {{ activeDevice.name }}
        </span>
        <b :style="{ color: activeColor }">{{ displayValue }}{{ activeDevice.unit }}</b>
        <span class="twin-scene__tip-tag">{{ activeDevice.tagLabel }}</span>
      </div>
    </transition>

    <ul class="twin-scene__legend">
      <li v-for="item in STATUS_SUMMARY" :key="item.status">
        <i :style="{ background: item.color, boxShadow: `0 0 6px ${item.color}` }"></i>
        {{ item.label }} {{ item.count }}
      </li>
    </ul>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useTwinScene } from '../useTwinScene';
import { STATUS_SUMMARY, TWIN_STATUS_COLOR, deviceById } from '../twin-data';

defineOptions({ name: 'TwinScene' });

const props = defineProps<{ selectedId: string }>();
const emit = defineEmits<{ (e: 'select', id: string): void }>();

const containerRef = ref<HTMLElement | null>(null);
const { focus, resetView } = useTwinScene(containerRef, {
  onSelect: (id) => emit('select', id),
});

watch(
  () => props.selectedId,
  (id) => focus(id),
);

const activeDevice = computed(() => deviceById(props.selectedId));
const activeColor = computed(() => TWIN_STATUS_COLOR[activeDevice.value.status]);
const displayValue = computed(() => activeDevice.value.value.toFixed(activeDevice.value.decimals));
</script>

<style lang="less" scoped>
.twin-scene {
  position: relative;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  border: 1px solid rgb(124 160 255 / 18%);
  border-radius: 6px;
  background: #070b14;

  &__canvas {
    position: absolute;
    inset: 0;
  }

  &__corner {
    position: absolute;
    z-index: 2;
    width: 22px;
    height: 22px;
    pointer-events: none;
    border-color: rgb(124 176 255 / 70%);
    border-style: solid;

    &--tl { top: 8px; left: 8px; border-width: 2px 0 0 2px; }
    &--tr { top: 8px; right: 8px; border-width: 2px 2px 0 0; }
    &--bl { bottom: 8px; left: 8px; border-width: 0 0 2px 2px; }
    &--br { right: 8px; bottom: 8px; border-width: 0 2px 2px 0; }
  }

  &__scanline {
    position: absolute;
    z-index: 1;
    top: 0;
    right: 0;
    left: 0;
    height: 80px;
    pointer-events: none;
    background: linear-gradient(180deg, transparent, rgb(90 150 255 / 6%), transparent);
    animation: twin-scan 7s linear infinite;
  }

  &__grid-code {
    position: absolute;
    bottom: 12px;
    left: 14px;
    z-index: 2;
    font-family: var(--ai-font-mono);
    font-size: 9px;
    letter-spacing: 0.1em;
    pointer-events: none;
    color: rgb(124 160 255 / 45%);
  }

  &__hud {
    position: absolute;
    z-index: 3;
    top: 14px;
    right: 16px;
    left: 16px;
    display: flex;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    pointer-events: none;
  }

  &__hint {
    display: inline-flex;
    gap: 7px;
    align-items: center;
    padding: 5px 11px;
    font-size: 11px;
    color: #9fb3d4;
    background: rgb(8 12 22 / 72%);
    border: 1px solid rgb(255 255 255 / 8%);
    border-radius: 999px;
    backdrop-filter: blur(6px);

    i {
      width: 6px;
      height: 6px;
      background: #38d39f;
      border-radius: 50%;
      box-shadow: 0 0 6px #38d39f;
    }
  }

  &__view {
    font-family: var(--ai-font-mono);
    font-size: 9px;
    letter-spacing: 0.14em;
    color: rgb(124 160 255 / 55%);
  }

  &__btn {
    padding: 5px 12px;
    font-size: 11px;
    color: #dbe6fa;
    cursor: pointer;
    pointer-events: auto;
    background: rgb(8 12 22 / 72%);
    border: 1px solid rgb(255 255 255 / 12%);
    border-radius: 999px;
    backdrop-filter: blur(6px);
    transition: border-color 0.2s ease;

    &:hover {
      border-color: rgb(124 160 255 / 60%);
    }
  }

  &__tip {
    position: absolute;
    z-index: 3;
    top: 56px;
    left: 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 150px;
    padding: 10px 13px;
    pointer-events: none;
    background: linear-gradient(135deg, rgb(16 26 46 / 92%), rgb(10 16 30 / 88%));
    border: 1px solid rgb(124 160 255 / 28%);
    border-left: 2px solid rgb(124 160 255 / 70%);
    border-radius: 4px;
    backdrop-filter: blur(8px);
  }

  &__tip-name {
    display: flex;
    gap: 7px;
    align-items: center;
    font-size: 12px;
    color: #dbe6fa;

    i {
      width: 7px;
      height: 7px;
      border-radius: 50%;
    }
  }

  &__tip b {
    font-family: var(--ai-font-mono);
    font-size: 20px;
    line-height: 1;
  }

  &__tip-tag {
    font-size: 10px;
    color: #6f84a8;
  }

  &__legend {
    position: absolute;
    right: 16px;
    bottom: 12px;
    z-index: 3;
    display: flex;
    gap: 14px;
    padding: 6px 12px;
    margin: 0;
    font-size: 11px;
    color: #9fb3d4;
    list-style: none;
    background: rgb(8 12 22 / 72%);
    border: 1px solid rgb(255 255 255 / 8%);
    border-radius: 999px;
    backdrop-filter: blur(6px);

    li {
      display: flex;
      gap: 6px;
      align-items: center;
    }

    i {
      width: 6px;
      height: 6px;
      border-radius: 50%;
    }
  }
}

.twin-tip-enter-active,
.twin-tip-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.twin-tip-enter-from,
.twin-tip-leave-to {
  opacity: 0;
  transform: translateX(-8px);
}

@keyframes twin-scan {
  0% { transform: translateY(-100px); }
  100% { transform: translateY(600px); }
}
</style>
