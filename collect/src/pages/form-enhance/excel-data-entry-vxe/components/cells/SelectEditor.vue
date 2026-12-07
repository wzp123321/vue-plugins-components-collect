<script setup lang="ts">
// 下拉单元格编辑器：基于 element-plus el-select
// 角色：cells/index.ts 把本组件注册为 vxe 的 'dt-el-select' 编辑渲染器；
// options 由 makeEditRenderer 透传（renderOpts.options），即该列 ColDef.options（{ code, name }）。
// ⚠️ 单元格里存的是**名称**：label 与 value 都取 name；编码只在对外提交时使用。
import { computed } from 'vue';

const model = defineModel<any>();
const props = defineProps<{ options?: { code: string; name: string }[] }>();
/** 只有名称进下拉候选：编码对外提交时才用，单元格里始终存名称 */
const names = computed(() => (props.options ?? []).map((o) => o.name));
</script>

<template>
  <!-- ⚠️ 必须带 class="dt-el-editor"（去边框/透明底/撑满格高）；宽度 100% 充满单元格 -->
  <el-select v-model="model" size="small" class="dt-el-editor" style="width: 100%">
    <el-option v-for="o in names" :key="o" :label="o" :value="o" />
  </el-select>
</template>
