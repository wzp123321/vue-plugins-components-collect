<script setup lang="ts">
// 项目 / 项目分区选择弹框（bi-fill-grid 内置，一份组件复用于两种类型）
// ============================================================================
// 交互：双击对应列单元格 → 本弹框单选叶子节点 → 确定后由组件写回单元格
//   { project__id / project__code / project__name }
//   { project_zone_id / project_zone_code / project_zone_name }
// 数据源是 project-data.ts 的 mock 树；接真实接口时只换那份数据，本组件不用动。
//
// 与页面版 EntityPickerDialog 的差异：
//   1. 不弹任何全局提示（组件约定只在格子内表达状态），未选中时「确定」直接置灰；
//   2. 文案与字段名一律取自 PICKER_META，跟随 type 切换。
// ============================================================================
import { computed, nextTick, ref, watch } from 'vue';
import { LocationInformation, Search } from '@element-plus/icons-vue';
import { PICKER_META, PICKER_TREES, pickerNodeValue, pickerPlain, type PickerNode, type PickerType, type PickerValue } from '../project-data';

defineOptions({ name: 'FillPickerDialog' });

const props = defineProps<{
  visible: boolean;
  /** 选择器类型：项目 / 项目分区 */
  type: PickerType;
  /** 当前单元格已选的值，用于打开时回显 */
  current?: PickerValue | null;
}>();

const emit = defineEmits<{
  (e: 'update:visible', v: boolean): void;
  /** null 表示清空该单元格 */
  (e: 'confirm', value: PickerValue | null): void;
}>();

const keyword = ref('');
const selected = ref<PickerValue | null>(null);
const treeRef = ref();
const TREE_PROPS = { children: 'children', label: 'name' };

const meta = computed(() => PICKER_META[props.type]);
const treeData = computed(() => PICKER_TREES[props.type]);

/** 叶子总数（标题上展示规模） */
const LEAF_COUNT = computed(() => {
  let n = 0;
  const walk = (nodes: PickerNode[]): void =>
    nodes.forEach((x) => {
      if (x.children?.length) walk(x.children);
      else n += 1;
    });
  walk(treeData.value);
  return n;
});

const currentId = computed(() => pickerPlain(selected.value)[meta.value.idKey] ?? '');

/** 展开策略：只展开"当前选中项所在分组"，没有选中时展开第一个分组 */
const expandedKeys = ref<(string | number)[]>([]);
const groupKeyOf = (id: string | undefined): string => {
  const tree = treeData.value;
  if (!id) return tree[0]?.id ?? '';
  const hit = tree.find((g) => g.children?.some((c) => c.id === id));
  return hit?.id ?? tree[0]?.id ?? '';
};

const filterNode = (value: unknown, data: unknown): boolean => {
  const key = String(value ?? '').toLowerCase();
  if (!key) return true;
  const node = data as PickerNode;
  return node.name.toLowerCase().includes(key) || node.code.toLowerCase().includes(key);
};

watch(keyword, (v) => treeRef.value?.filter(v));

watch(
  () => props.visible,
  async (v) => {
    if (!v) return;
    keyword.value = '';
    selected.value = props.current ? { ...props.current } : null;
    expandedKeys.value = [groupKeyOf(currentId.value)];
    await nextTick();
    treeRef.value?.filter('');
    treeRef.value?.setCurrentKey(currentId.value || null);
  },
);

/** 分组节点只用于展开，不可选；叶子才是可选实体 */
const onNodeClick = (data: PickerNode) => {
  if (data.children?.length) {
    treeRef.value?.setCurrentKey(currentId.value || null);
    return;
  }
  selected.value = pickerNodeValue(props.type, data);
};

const close = () => emit('update:visible', false);

const confirm = () => {
  if (!selected.value) return;
  emit('confirm', { ...selected.value });
  close();
};

/** 清空值：连同自定义数据一起清掉，让必填校验能正常报出来 */
const clear = () => {
  emit('confirm', null);
  close();
};

const canConfirm = computed(() => !!selected.value);
const selectedPlain = computed(() => pickerPlain(selected.value));
const selectedName = computed(() => selectedPlain.value[meta.value.nameKey] ?? '');
const selectedCode = computed(() => selectedPlain.value[meta.value.codeKey] ?? '');
const selectedId = computed(() => selectedPlain.value[meta.value.idKey] ?? '');
</script>

<template>
  <el-dialog
    :model-value="visible"
    width="460px"
    align-center
    class="bfg-dlg bi-dlg epd-dialog"
    :show-close="true"
    append-to-body
    @update:model-value="(v: boolean) => emit('update:visible', v)"
  >
    <template #header>
      <div class="epd-head">
        <span class="epd-head__icon"><LocationInformation /></span>
        <div class="epd-head__text">
          <h4>{{ meta.dialogTitle }}</h4>
          <p>{{ meta.dialogDesc }} · 共 {{ LEAF_COUNT }} 个</p>
        </div>
      </div>
    </template>

    <div class="epd">
      <el-input
        v-model="keyword"
        :prefix-icon="Search"
        clearable
        :placeholder="meta.searchPlaceholder"
        class="epd-search"
      />

      <div class="epd-treebox">
        <el-tree
          ref="treeRef"
          :key="type"
          :data="treeData"
          :props="TREE_PROPS"
          node-key="id"
          :filter-node-method="filterNode"
          :default-expanded-keys="expandedKeys"
          :expand-on-click-node="true"
          highlight-current
          :empty-text="meta.emptyText"
          class="epd-tree"
          @node-click="onNodeClick"
        >
          <template #default="{ data }">
            <span class="epd-node" :class="{ 'is-group': !!data.children?.length }">
              <span class="epd-name">{{ data.name }}</span>
              <span v-if="data.children?.length" class="epd-count">{{ data.children.length }}</span>
              <span v-else class="epd-code">{{ data.code }}</span>
            </span>
          </template>
        </el-tree>
      </div>

      <div class="epd-current" :class="{ 'is-empty': !selected }">
        <span class="epd-current__label">{{ meta.currentLabel }}</span>
        <template v-if="selected">
          <span class="epd-current__name">{{ selectedName }}</span>
          <span class="epd-chip">{{ selectedCode }}</span>
          <span class="epd-current__id">{{ selectedId }}</span>
        </template>
        <span v-else class="epd-current__placeholder">尚未选择</span>
      </div>
    </div>

    <template #footer>
      <div class="epd-foot">
        <el-button v-if="selected" size="small" text type="danger" @click="clear">清除已选</el-button>
        <span class="epd-foot__spacer" />
        <el-button size="small" @click="close">取消</el-button>
        <el-button size="small" type="primary" :disabled="!canConfirm" @click="confirm">确定</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.epd-dialog :deep(.el-dialog__header) {
  margin-right: 0;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--bi-border-soft, #eef0f4);
}
.epd-dialog :deep(.el-dialog__body) {
  padding: 14px 20px 6px;
}
.epd-dialog :deep(.el-dialog__footer) {
  padding: 12px 20px 16px;
  border-top: 1px solid var(--bi-border-soft, #eef0f4);
}
.epd-dialog :deep(.el-dialog__headerbtn) {
  top: 14px;
  right: 14px;
}

.epd-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.epd-head__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  flex: none;
  border-radius: 8px;
  color: var(--bi-primary, #2b5cf6);
  background: var(--bi-primary-soft, #eef2ff);
  font-size: 16px;
}
.epd-head__text {
  min-width: 0;
}
.epd-head__text h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  color: var(--bi-text, #1d2129);
}
.epd-head__text p {
  margin: 2px 0 0;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--bi-sub, #86909c);
}

.epd {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.epd-search :deep(.el-input__wrapper) {
  box-shadow: 0 0 0 1px var(--bi-border, #e5e7ec) inset;
  background: var(--bi-input-bg, #fff);
}
.epd-search :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 1px var(--bi-primary, #2b5cf6) inset;
}

.epd-treebox {
  height: 342px;
  overflow: auto;
  padding: 4px;
  border: 1px solid var(--bi-border, #e5e7ec);
  border-radius: 8px;
  background: var(--bi-panel, #fff);
}

.epd-tree {
  --el-tree-node-hover-bg-color: var(--bi-hover, #f7f9fc);
  background: transparent;
  color: var(--bi-text, #1d2129);
}
.epd-tree :deep(.el-tree-node__content) {
  height: 32px;
  margin-bottom: 1px;
  padding-right: 8px;
  border-radius: 6px;
  transition: background-color 0.15s ease;
}
.epd-tree :deep(.el-tree-node__expand-icon) {
  font-size: 12px;
  color: var(--bi-sub, #86909c);
}
.epd-tree :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: var(--bi-select, #e6effd);
  box-shadow: inset 2px 0 0 var(--bi-primary, #2b5cf6);
}

.epd-node {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12.5px;
  line-height: 1;
}
.epd-node.is-group {
  font-weight: 600;
}
.epd-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--bi-text, #1d2129);
}
.epd-code,
.epd-count {
  margin-left: auto;
  flex: none;
  padding: 0 6px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  line-height: 1;
  color: var(--bi-sub, #86909c);
  background: var(--bi-head-bg, #f7f8fa);
}
.epd-count {
  min-width: 16px;
  justify-content: center;
}

.epd-current {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 12px;
  border: 1px solid var(--bi-border-soft, #eef0f4);
  border-radius: 8px;
  background: var(--bi-head-bg, #f7f8fa);
  font-size: 12.5px;
}
.epd-current.is-empty {
  border-style: dashed;
  background: transparent;
}
.epd-current__label {
  flex: none;
  color: var(--bi-sub, #86909c);
}
.epd-current__name {
  font-weight: 600;
  color: var(--bi-text, #1d2129);
}
.epd-chip {
  flex: none;
  padding: 0 6px;
  height: 17px;
  display: inline-flex;
  align-items: center;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  line-height: 1;
  color: var(--bi-primary, #2b5cf6);
  background: var(--bi-primary-soft, #eef2ff);
}
.epd-current__id {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  color: var(--bi-sub, #86909c);
}
.epd-current__placeholder {
  color: var(--bi-sub, #86909c);
}

.epd-foot {
  display: flex;
  align-items: center;
  gap: 8px;
}
.epd-foot__spacer {
  flex: 1;
}
</style>
