<script setup lang="ts">
// 列筛选面板（vxe 自定义筛选渲染器 dt-filter，见 cells/index.ts 注册）
// 布局对齐 Univer（OSS filter preset）：升序 / 降序按钮 → 「按值筛选」搜索框 →
// 全选 + 值列表勾选 → 底部用 vxe 自带的「确定 / 重置」footer 收尾。
// 值的流向不变：面板把勾选同步到 column.filters（含 _checked），vxe「确定」emit filter-change
// → core.columnFilters；面板初值从 RT.filters（= core.columnFilters 的引用）回显。
// 排序按钮经 runtime 桥（RT.applySort / RT.getSort）直写 core.sortList，立即生效。
import { computed, ref, watch } from 'vue';
import { RT } from './runtime';
import { isPickerValue, pickerNameOf, type PickerType } from '@/components/bi-fill-grid/src/utils/project-data';

defineOptions({ name: 'DtFilterPanel' });

const props = defineProps<{ column: any }>();

// 列类型来自 buildColumns 写入的 cellRender.ctype（vxe 的 ColumnInfo 会原样保留 cellRender）
const ctype = computed(() => props.column?.cellRender?.ctype as string | undefined);
const isSelect = computed(() => ctype.value === 'select');
const options = computed<string[]>(() => {
  const list = props.column?.cellRender?.options;
  return Array.isArray(list) ? list.map((o: any) => (typeof o === 'string' ? o : o.name)) : [];
});

const search = ref('');
const picked = ref<string[]>([]);

/** 该列当前生效的筛选值（RT.filters 就是 core.columnFilters 的引用） */
const currentValues = (): string[] => {
  const f = props.column?.field;
  return (f && RT.filters[f]) || [];
};

/**
 * 候选值：下拉列用 options；项目 / 项目分区列与其它列从全量数据取该列唯一非空值
 * （picker 列单元格存的是结构化对象，候选取显示名——与 matchFilter 的比较口径一致）。
 * 按 zh-CN 排序并截断，防止超大列把面板撑爆（Univer 也做截断）。
 */
const CANDIDATE_LIMIT = 2000;
const candidates = computed<string[]>(() => {
  if (isSelect.value) return options.value;
  const f = props.column?.field;
  if (!f) return [];
  const type = ctype.value as PickerType | undefined;
  const set = new Set<string>();
  (RT.rows?.() ?? []).forEach((r) => {
    const v = r?.[f];
    if (v === null || v === undefined) return;
    if (type && isPickerValue(type, v)) {
      const name = pickerNameOf(type, v);
      if (name) set.add(name);
      return;
    }
    const s = String(v);
    if (s !== '') set.add(s);
  });
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-CN')).slice(0, CANDIDATE_LIMIT);
});

/** 搜索过滤后的可见候选 */
const visibleCandidates = computed<string[]>(() => {
  const kw = search.value.trim().toLowerCase();
  if (!kw) return candidates.value;
  return candidates.value.filter((v) => v.toLowerCase().includes(kw));
});

/** 用当前生效的筛选值回显面板（每次打开/换列时执行） */
const initFromCore = () => {
  search.value = '';
  const vals = currentValues();
  const pool = isSelect.value ? options.value : candidates.value;
  picked.value = pool.filter((o) => vals.includes(o));
};
watch(() => props.column?.id, initFromCore, { immediate: true });
// 候选值异步到达（数据晚于面板打开）时补一次回显，避免勾选丢失
watch(candidates, () => {
  const vals = currentValues();
  if (!vals.length) return;
  picked.value = candidates.value.filter((o) => vals.includes(o));
});

/** 全选态：全选 / 半选 / 全不选（作用于**可见**候选，搜索过滤时只全选看得见的） */
const allChecked = computed(
  () => visibleCandidates.value.length > 0 && visibleCandidates.value.every((v) => picked.value.includes(v)),
);
const someChecked = computed(() => visibleCandidates.value.some((v) => picked.value.includes(v)) && !allChecked.value);
const toggleAll = (on: any) => {
  const want = on === true;
  const rest = picked.value.filter((v) => !visibleCandidates.value.includes(v));
  picked.value = want ? [...rest, ...visibleCandidates.value] : rest;
};

/**
 * 把面板勾选写回 column.filters：vxe 的「确定」会先把 _checked 同步成 checked，再收集 value 发 filter-change。
 * select 列 filters 与 options 一一对应；其余列按候选值动态生成。
 */
const syncToColumn = () => {
  const col = props.column;
  if (!col) return;
  const pool = isSelect.value ? options.value : candidates.value;
  col.filters = pool.map((v: string) => ({ label: v, value: v, checked: picked.value.includes(v), _checked: picked.value.includes(v) }));
};
watch(picked, syncToColumn, { deep: true });

// ===================== 排序按钮（对齐 Univer：面板内直接升降序） =====================
const sortNow = computed(() => RT.getSort?.().find((s) => s.field === props.column?.field)?.order ?? '');
const applySort = (order: 'asc' | 'desc') => {
  RT.applySort?.(props.column?.field ?? '', sortNow.value === order ? '' : order);
};
</script>

<template>
  <div class="dt-filter-panel">
    <div class="dt-filter-sorts">
      <button type="button" class="dt-filter-sort" :class="{ on: sortNow === 'asc' }" @click="applySort('asc')">
        ↑ 升序
      </button>
      <button type="button" class="dt-filter-sort" :class="{ on: sortNow === 'desc' }" @click="applySort('desc')">
        ↓ 降序
      </button>
    </div>
    <div class="dt-filter-label">按值筛选</div>
    <el-input v-model="search" size="small" clearable placeholder="搜索值" />
    <div class="dt-filter-all">
      <el-checkbox
        :model-value="allChecked"
        :indeterminate="someChecked"
        @change="toggleAll"
      >
        全选
      </el-checkbox>
    </div>
    <el-checkbox-group v-model="picked" class="dt-filter-options">
      <el-checkbox v-for="v in visibleCandidates" :key="v" :value="v">{{ v }}</el-checkbox>
    </el-checkbox-group>
    <div v-if="!visibleCandidates.length" class="dt-filter-hint">无匹配值</div>
  </div>
</template>

<style scoped>
/* 面板虽然渲染在 vxe 的筛选弹层里，但弹层就在 .dt-page 内的 .vxe-table 下（实测
 * `closest('.dt-page')` 为真），所以能继承 --bi-* 色板；早先按「脱离页面、拿不到变量」
 * 处理、写死浅色值，结果暗色下是一个亮白浮层。这里统一回主题变量。 */
.dt-filter-panel {
  width: 240px;
  padding: 4px 6px;
  color: var(--bi-text);
  white-space: normal;
}
.dt-filter-sorts {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.dt-filter-sort {
  flex: 1;
  padding: 4px 0;
  border: 1px solid var(--bi-border);
  border-radius: 5px;
  background: transparent;
  font-size: 12px;
  line-height: 1.4;
  color: var(--bi-text);
  cursor: pointer;
}
.dt-filter-sort:hover {
  background: var(--bi-hover, var(--bi-head-bg));
}
.dt-filter-sort.on {
  border-color: var(--bi-primary, var(--bi-text));
  color: var(--bi-primary, var(--bi-text));
}
.dt-filter-label {
  margin: 2px 0 4px;
  font-size: 11.5px;
  color: var(--bi-sub);
}
.dt-filter-all {
  margin: 4px 0 2px;
  padding-bottom: 2px;
  border-bottom: 1px solid var(--bi-border);
}
.dt-filter-options {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 220px;
  overflow: auto;
}
.dt-filter-hint {
  margin-top: 6px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--bi-sub);
  /* 全站有一条 `* { white-space: nowrap }`，它**直接**作用到每个元素、优先级高于继承 ——
   * 只在 .dt-filter-panel 上写 normal 传不下来，提示仍会被压成 432px 一行、溢出到弹层外被裁。
   * 必须写在提示自身。 */
  white-space: normal;
}
</style>
