// 录入台形态（四态）与权限派生
// ============================================================================
// 口径与 Univer 录入台（bi-fill-grid）完全一致：
//   create：设计表单 —— 结构可增删改，单元格不可录入；
//   edit  ：编辑已发布表单 —— 结构可增删（列类型由 lockColumnType 锁定），单元格不可录入；
//   fill  ：填报 —— 单元格可录入、可增删行，结构不可改；
//   view  ：预览 / 详情 —— 全只读。
// 权限由形态派生，宿主也可用 editable / structureEditable 显式覆盖（用于「设计 + 填报一体」这类组合）。
//
// ⚠️ 注意 Boolean 的「缺省即 false」陷阱（Univer 组件那边踩过）：这里用 ref<boolean | undefined>，
//    undefined 才表示"跟随形态"，绝不能写成 ref(false)。
// ============================================================================
import { computed, ref } from 'vue';
import type { Ref } from 'vue';

/** 四态形态 */
export type GridMode = 'create' | 'edit' | 'fill' | 'view';

/** 宿主可显式覆盖的权限开关 */
export interface GridPermissions {
  editable?: boolean;
  structureEditable?: boolean;
  /** 已发布表单锁定列类型（类型不可改；改名 / 必填 / 选项仍可改） */
  lockColumnType?: boolean;
}

/** 形态 → 权限的派生规则（与 Univer 的 modePermissions 同一份口径） */
export const modePermissions = (mode: GridMode): { editable: boolean; structureEditable: boolean } => ({
  editable: mode === 'fill',
  structureEditable: mode === 'create' || mode === 'edit',
});

export interface GridModeState {
  mode: Ref<GridMode>;
  /** 查看态：全只读（不弹菜单、不显示选区、不接管剪贴板） */
  isViewMode: Ref<boolean>;
  /** 单元格可录入 */
  canEditCell: Ref<boolean>;
  /** 结构可编辑（增删列 / 改列配置） */
  canEditStructure: Ref<boolean>;
  /** 已发布表单锁定列类型 */
  lockColumnType: Ref<boolean>;
  setMode: (mode: GridMode) => void;
  setPermissions: (permissions: GridPermissions) => void;
}

/**
 * 形态状态机：只保存「形态 + 显式覆盖」两份原始值，其余全部用 computed 派生，
 * 避免多处开关各自维护、状态互相打架。
 * @param initial 初始形态（缺省 fill：页面打开即可录入）
 */
export const useGridMode = (initial: GridMode = 'fill'): GridModeState => {
  const mode = ref<GridMode>(initial);
  /** undefined 表示跟随形态派生；Boolean 类型的缺省会变 false，这里必须显式允许 undefined */
  const editableOverride = ref<boolean | undefined>(undefined);
  const structureOverride = ref<boolean | undefined>(undefined);
  const lockColumnType = ref(false);

  const isViewMode = computed(() => mode.value === 'view');
  const derived = computed(() => modePermissions(mode.value));
  // 查看态恒不可编：即使宿主传了 editable: true 也不放行（全只读是形态本身的性质）
  const canEditCell = computed(() => !isViewMode.value && (editableOverride.value ?? derived.value.editable));
  const canEditStructure = computed(
    () => !isViewMode.value && (structureOverride.value ?? derived.value.structureEditable),
  );

  const setMode = (next: GridMode) => {
    mode.value = next;
  };

  const setPermissions = (permissions: GridPermissions) => {
    if (permissions.editable !== undefined) editableOverride.value = permissions.editable;
    if (permissions.structureEditable !== undefined) structureOverride.value = permissions.structureEditable;
    if (permissions.lockColumnType !== undefined) lockColumnType.value = permissions.lockColumnType;
  };

  return {
    mode,
    isViewMode,
    canEditCell,
    canEditStructure,
    lockColumnType,
    setMode,
    setPermissions,
  };
};

/** 形态的中文文案（页面上的形态切换按钮用） */
export const MODE_LABELS: Record<GridMode, string> = {
  create: '设计态',
  edit: '编辑态',
  fill: '填报态',
  view: '查看态',
};
