<script setup lang="ts">
// 右键上下文菜单（网格内右键唤出）
// ---------------------------------------------------------------------------
// 口径与 Univer 录入台一致：按**落点位置** × **形态**给不同的项，不做"一锅端"。
//   单元格 / 行头（填报态）：复制 / 剪切 / 粘贴 · 清空内容 · 在上方插入 N 行 / 在下方插入 N 行 / 删除选中 N 行
//   单元格 / 行头（设计态）：仅行操作（单元格不可录入，没有剪贴板语义）
//   表头（可录入时）        ：复制 / 剪切 / 粘贴（作用同当前选区——Univer 表头菜单的剪贴板语义）
//   表头（结构可编时）      ：在左侧插入列 / 在右侧插入列 / 删除选中列
//   查看态                 ：整处不弹（由协调层拦掉）
// 只有「点表头」才打开列设置抽屉；右键一律不弹抽屉（右键插列直接落一列默认文本列）。
//
// 协作：props.mouse(GridMouse) → menu(显隐/落点/行数) / menuAct(动作派发)
//       props.canEditCell / canEditStructure 由页面按形态传入
import { computed } from 'vue';
import type { GridMouse } from '../hooks/useGridMouse';

defineOptions({ name: 'GridContextMenu' });
const props = defineProps<{
  mouse: GridMouse;
  canEditCell: boolean;
  canEditStructure: boolean;
}>();

const { menu, menuAct } = props.mouse;

/** 当前落点是否为"行语义"（单元格与行头共用一套） */
const isRowZone = computed(() => menu.zone === 'cell' || menu.zone === 'rowhead');
/** 剪贴板入口：可录入时，单元格 / 行头 / 表头都给（表头的剪贴板作用于当前选区，与 Univer 一致） */
const showClipboard = computed(() => props.canEditCell);
/** 行操作是否可用：增删行属**结构**操作（设计 / 编辑 / 填报态都能用），只有查看态不给 ——
 *  若跟着 canEditCell 走，设计态/编辑态会弹出一个"只有边框、没有项"的空菜单。 */
const showRowOps = computed(() => isRowZone.value && (props.canEditCell || props.canEditStructure));
/** 表头列结构操作：只在结构可编时给（填报态结构已发布，插列/删列点了也会被守卫吞掉） */
const showColOps = computed(() => menu.zone === 'header' && props.canEditStructure);
</script>

<template>
  <!-- position:fixed + 高 z-index：菜单从 gridWrapper 之外弹出，避免被表格遮挡；
       @contextmenu.prevent 阻止默认浏览器右键菜单冒泡
       ⚠️ 必须 Teleport 到 body：外壳 .pcv-wrap 带 backdrop-filter，会成为 fixed 的包含块，
       留在页面内坐标会按 .pcv-wrap 原点二次偏移（右下偏约侧栏宽/header 高），右键菜单点不到目标项。
       ⚠️ Teleport 后不在 .dt-page 内，--dt-* 自定义属性不再继承，故自身挂 .dt-dlg
       （bi-entry.less 里 .dt-dlg 与 .dt-page 映射同一套 --bi-*）。 -->
  <Teleport to="body">
    <div v-if="menu.show" class="dt-menu dt-dlg" :style="menu.style" @contextmenu.prevent>
      <!-- 表头：剪贴板（可录入时）+ 列结构操作（结构可编时） -->
      <template v-if="menu.zone === 'header'">
        <template v-if="showClipboard">
          <div class="dt-menu-item" @click="menuAct('copy')">📋 复制</div>
          <div class="dt-menu-item" @click="menuAct('cut')">✂️ 剪切</div>
          <div class="dt-menu-item" @click="menuAct('paste')">📥 粘贴</div>
        </template>
        <template v-if="showColOps">
          <div v-if="showClipboard" class="dt-menu-sep" />
          <div class="dt-menu-item" @click="menuAct('insert-col-left')">在左侧插入列</div>
          <div class="dt-menu-item" @click="menuAct('insert-col-right')">在右侧插入列</div>
          <div class="dt-menu-sep" />
          <div class="dt-menu-item danger" @click="menuAct('delete-col')">删除选中列</div>
        </template>
      </template>

      <!-- 单元格 / 行头：剪贴板 + 行操作 -->
      <template v-else-if="isRowZone">
        <template v-if="showClipboard">
          <div class="dt-menu-item" @click="menuAct('copy')">📋 复制</div>
          <div class="dt-menu-item" @click="menuAct('cut')">✂️ 剪切</div>
          <div class="dt-menu-item" @click="menuAct('paste')">📥 粘贴</div>
          <div class="dt-menu-sep" />
          <div class="dt-menu-item" @click="menuAct('clear')">🧹 清空内容</div>
          <div class="dt-menu-sep" />
        </template>
        <template v-if="showRowOps">
          <div class="dt-menu-item" @click="menuAct('insert-row-above')">
            在上方插入 {{ menu.rowCount }} 行
          </div>
          <div class="dt-menu-item" @click="menuAct('insert-row-below')">
            在下方插入 {{ menu.rowCount }} 行
          </div>
          <div class="dt-menu-sep" />
          <div class="dt-menu-item danger" @click="menuAct('delete-rows')">
            删除选中 {{ menu.rowCount }} 行
          </div>
        </template>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.dt-menu {
  position: fixed;
  z-index: 9999;
  min-width: 170px;
  background: var(--dt-panel);
  border: 1px solid var(--dt-border);
  border-radius: 10px;
  padding: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
}
html.dark .dt-menu {
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}
.dt-menu-item {
  padding: 8px 10px;
  border-radius: 7px;
  font-size: 13px;
  color: var(--dt-text);
  cursor: pointer;
  white-space: nowrap;
}
.dt-menu-item:hover {
  background: var(--dt-hover);
}
.dt-menu-item.danger {
  color: var(--dt-danger);
}
.dt-menu-sep {
  height: 1px;
  background: var(--dt-border);
  margin: 4px 0;
}
</style>
