<!--
  BI 填报表格（bi-fill-grid）—— 列配置抽屉
  ============================================================================
  按公共契约收敛配置项：字段名、物理字段名、六类列类型、必填、默认值（仅必填时）、
  数值 dataFormat（整数 / 普通数值 / 百分比）、日期格式、下拉选项（编码 + 名称，最多 50 项）。
  列宽不在这里设置：新增列用默认宽度，已有列沿用原值。
  项目 / 项目分区列各只允许一列，已存在同类列时对应类型选项禁用。
  设计态与填报态由宿主传入的 `structureEditable` 决定是否可打开；
  已发布表单由 `locked` 锁定列类型与物理字段名。
  ⚠️ 不出现 region / percent 类型芯片：百分比统一走「数值 + 数值格式」。
  ============================================================================ -->
<template>
  <el-drawer
    :model-value="visible"
    :title="mode === 'add' ? '新增列' : '列设置'"
    size="440px"
    append-to-body
    class="bfg-col-drawer"
    @update:model-value="(v: boolean) => emit('update:visible', v)"
  >
    <el-form label-width="88px" label-position="left" class="bfg-col-form">
      <el-form-item label="列名" required>
        <el-input v-model="draft.label" maxlength="40" placeholder="请输入列名" />
      </el-form-item>

      <el-form-item label="物理字段名">
        <el-input v-model="draft.field" :disabled="fieldLocked" placeholder="留空自动生成 col_N" />
        <p v-if="fixedFieldOfDraft" class="bfg-col-tip">项目/项目分区列的物理字段名固定为 {{ fixedFieldOfDraft }}，不可修改</p>
        <p v-else-if="locked" class="bfg-col-tip">表单已发布，物理字段名不可修改</p>
      </el-form-item>

      <el-form-item label="列类型">
        <el-select v-model="draft.type" :disabled="typeLocked" class="bfg-col-full" @change="onTypeChange">
          <el-option v-for="t in typeOptions" :key="t.value" :label="t.label" :value="t.value" :disabled="t.disabled" />
        </el-select>
        <p v-if="fixedFieldOfDraft" class="bfg-col-tip">项目/项目分区列的列类型固定，不可修改</p>
        <p v-else-if="locked" class="bfg-col-tip">表单已发布，列类型不可修改</p>
        <p v-if="pickerTypeHint" class="bfg-col-tip">{{ pickerTypeHint }}</p>
      </el-form-item>

      <el-form-item v-if="draft.type === 'number'" label="数值格式">
        <el-select v-model="draft.dataFormat" class="bfg-col-full">
          <el-option label="整数" value="integer" />
          <el-option label="普通数值" value="decimal" />
          <el-option label="百分比" value="percent" />
        </el-select>
      </el-form-item>

      <el-form-item v-if="draft.type === 'number'" label="数值范围">
        <div class="bfg-range">
          <el-input v-model="draft.min" placeholder="最小值" clearable />
          <span class="bfg-range-sep">~</span>
          <el-input v-model="draft.max" placeholder="最大值" clearable />
        </div>
        <p class="bfg-col-tip">留空表示不限制；输入格式需与数值格式一致，否则提交时校验不通过</p>
      </el-form-item>

      <el-form-item v-if="draft.type === 'date'" label="日期格式">
        <el-select v-model="draft.dateFormat" class="bfg-col-full">
          <el-option v-for="fmt in DATE_FORMATS" :key="fmt" :label="fmt" :value="fmt" />
        </el-select>
      </el-form-item>

      <el-form-item v-if="draft.type === 'select'" label="下拉选项">
        <div class="bfg-options">
          <div v-for="(opt, index) in draft.options" :key="index" class="bfg-option-row">
            <el-input v-model="opt.code" maxlength="20" placeholder="编码" />
            <el-input v-model="opt.name" placeholder="名称" />
            <el-button size="small" @click="removeOption(index)">删除</el-button>
          </div>
          <div class="bfg-options-foot">
            <el-button size="small" :disabled="draft.options.length >= MAX_OPTION_COUNT" @click="addOption">
              + 添加选项
            </el-button>
            <span class="bfg-options-count">{{ draft.options.length }}/{{ MAX_OPTION_COUNT }}</span>
          </div>
        </div>
      </el-form-item>

      <el-form-item label="必填">
        <el-checkbox v-model="draft.required">该列必填</el-checkbox>
      </el-form-item>

      <el-form-item v-if="draft.required" label="默认值">
        <el-input v-model="draft.defaultValue" placeholder="仅作列配置记录，新增行不预填" />
      </el-form-item>

      <p v-if="formError || error" class="bfg-col-error">{{ formError || error }}</p>
    </el-form>

    <template #footer>
      <div class="bfg-col-footer">
        <el-button size="small" @click="emit('update:visible', false)">取消</el-button>
        <el-button type="primary" size="small" @click="onSubmit">确定</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script lang="ts" setup>
import { computed, reactive, ref, watch } from 'vue';
import {
  DATE_FORMATS,
  DEFAULT_DATE_FORMAT,
  MAX_OPTION_COUNT,
  OPTION_CODE_PATTERN,
  isDateFormat,
  isPickerType,
  numberFormatOf,
  pickerFixedField,
  precisionReason,
  typeLabel,
  type ColDef,
  type ColType,
} from '../utils/schema';
import type { ColumnInput } from '../hooks/use-fill-ops';
import type { FillNumberFormat, FillOption } from '../../types';

defineOptions({ name: 'BfgColumnSettingDrawer' });


const props = withDefaults(
  defineProps<{
    visible: boolean;
    mode?: 'add' | 'edit';
    column?: ColDef | null;
    nextField?: string;
    /** 当前全部列定义：用于禁用已存在的同类项目 / 项目分区列 */
    columns?: ColDef[];
    /** 已发布表单：锁定列类型与物理字段名 */
    locked?: boolean;
    /** 结构操作失败原因（由组件回传，抽屉内展示，不弹全局提示） */
    error?: string;
  }>(),
  { mode: 'add', column: null, nextField: '', columns: () => [], locked: false, error: '' },
);

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void;
  (e: 'submit', payload: { originalField: string | null; input: ColumnInput }): void;
}>();

const PUBLIC_TYPES: Array<{ value: ColType; label: string }> = (
  ['text', 'number', 'date', 'select', 'project', 'projectZone'] as ColType[]
).map((value) => ({ value, label: typeLabel[value] }));

const draft = reactive({
  label: '',
  field: '',
  type: 'text' as ColType,
  dataFormat: 'decimal' as FillNumberFormat,
  required: false,
  options: [] as FillOption[],
  dateFormat: DEFAULT_DATE_FORMAT as string,
  defaultValue: '',
  min: '',
  max: '',
});
const formError = ref('');

/** 切换列类型：清掉原类型专属配置，避免「数值范围 / 选项 / 日期档位」跨类型残留 */
const onTypeChange = () => {
  draft.dataFormat = 'decimal';
  draft.options = [];
  draft.dateFormat = DEFAULT_DATE_FORMAT;
  draft.defaultValue = '';
  draft.min = '';
  draft.max = '';
  formError.value = '';
};

/** 项目类列的物理字段固定（复用 schema 口径，这里只用于禁用与提示） */
const fixedFieldOfDraft = computed(() => pickerFixedField(draft.type));
const fieldLocked = computed(() => props.locked || !!fixedFieldOfDraft.value);
const typeLocked = computed(
  () => props.locked || (props.mode === 'edit' && !!props.column && !!pickerFixedField(props.column.type)),
);

/** 项目 / 项目分区各只允许一列；判定口径与 use-fill-ops 的 pickerTaken 一致 */
const occupiedTypes = computed<Set<ColType>>(
  () => new Set((props.columns ?? []).filter((c) => c.field !== props.column?.field).map((c) => c.type)),
);
const typeOptions = computed(() =>
  PUBLIC_TYPES.map((t) => ({ ...t, disabled: isPickerType(t.value) && occupiedTypes.value.has(t.value) })),
);
const pickerTypeHint = computed(() => {
  const labels = (['project', 'projectZone'] as const)
    .filter((type) => occupiedTypes.value.has(type))
    .map((type) => typeLabel[type]);
  return labels.length ? `已有${labels.join('、')}列，对应类型不可重复添加` : '';
});

const addOption = () => {
  if (draft.options.length >= MAX_OPTION_COUNT) return;
  draft.options.push({ code: '', name: '' });
};
const removeOption = (index: number) => draft.options.splice(index, 1);

const resetDraft = () => {
  formError.value = '';
  const col = props.column;
  if (props.mode === 'edit' && col) {
    draft.label = col.label;
    draft.field = col.field;
    draft.type = col.type === 'percent' ? 'number' : col.type;
    draft.dataFormat = numberFormatOf(col) ?? 'decimal';
    draft.required = !!col.required;
    draft.options = (col.options ?? []).map((o) => ({ ...o }));
    // 旧数据可能存着非白名单档位（如 YYYY/MM/DD），回填时回退默认档，保存后即被修正
    draft.dateFormat = isDateFormat(col.dateFormat) ? col.dateFormat : DEFAULT_DATE_FORMAT;
    draft.defaultValue = col.defaultValue == null ? '' : String(col.defaultValue);
    draft.min = col.rules?.min === undefined ? '' : String(col.rules.min);
    draft.max = col.rules?.max === undefined ? '' : String(col.rules.max);
    return;
  }
  draft.label = '';
  draft.field = props.nextField;
  draft.type = 'text';
  draft.dataFormat = 'decimal';
  draft.required = false;
  draft.options = [];
  draft.dateFormat = DEFAULT_DATE_FORMAT;
  draft.defaultValue = '';
  draft.min = '';
  draft.max = '';
};

watch(
  () => [props.visible, props.mode, props.column] as const,
  ([visible]) => {
    if (visible) resetDraft();
  },
  { immediate: true },
);

/** 保存前校验：编码必填、唯一、仅字母数字下划线且不超 20 字符；名称必填；最多 50 项 */
const optionError = (): string => {
  if (draft.type !== 'select') return '';
  if (!draft.options.length) return '请至少配置一个下拉选项';
  if (draft.options.length > MAX_OPTION_COUNT) return `下拉选项最多 ${MAX_OPTION_COUNT} 项`;
  const codes = new Set<string>();
  for (let i = 0; i < draft.options.length; i += 1) {
    const code = draft.options[i].code.trim();
    const name = draft.options[i].name.trim();
    if (!code) return `第 ${i + 1} 项编码不能为空`;
    if (!OPTION_CODE_PATTERN.test(code)) return `第 ${i + 1} 项编码仅允许字母、数字、下划线，且不超过 20 个字符`;
    if (codes.has(code)) return `第 ${i + 1} 项编码「${code}」重复`;
    codes.add(code);
    if (!name) return `第 ${i + 1} 项名称不能为空`;
  }
  return '';
};

/**
 * 数值范围校验：两端都需为有效数值、位宽与数值格式一致、且最小值不大于最大值。
 * 空串表示不限制（对应 clearable 清空）。
 */
const rangeError = (): string => {
  if (draft.type !== 'number') return '';
  const min = draft.min.trim();
  const max = draft.max.trim();
  if (!min && !max) return '';
  const check = (text: string, label: string): string => {
    if (!text) return '';
    if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return `${label}需为有效数值`;
    if (draft.dataFormat === 'integer' && text.includes('.')) return `${label}不支持小数`;
    const reason = precisionReason(text);
    return reason ? `${label}${reason}` : '';
  };
  const error = check(min, '最小值') || check(max, '最大值');
  if (error) return error;
  if (min && max && Number(min) > Number(max)) return '最小值不能大于最大值';
  return '';
};

const onSubmit = () => {
  formError.value = '';
  const label = draft.label.trim();
  if (!label) {
    formError.value = '请输入列名';
    return;
  }
  const error = optionError() || rangeError();
  if (error) {
    formError.value = error;
    return;
  }
  const isNumber = draft.type === 'number';
  const options: FillOption[] | undefined =
    draft.type === 'select'
      ? draft.options.map((o) => ({ code: o.code.trim(), name: o.name.trim() }))
      : undefined;
  const defaultValue = draft.required ? draft.defaultValue.trim() : '';
  const input: ColumnInput = {
    // 项目类列的字段名由契约固定，忽略输入框里可能残留的自动名
    field: fixedFieldOfDraft.value || draft.field.trim() || undefined,
    label,
    type: draft.type,
    dataFormat: isNumber ? draft.dataFormat : undefined,
    required: draft.required,
    visible: props.mode === 'edit' ? props.column?.visible !== false : true,
    options,
    dateFormat: draft.type === 'date' ? draft.dateFormat : undefined,
    // 空串 → null：显式清除该列的旧范围（不是「保持原值」）
    min: isNumber && draft.min.trim() ? Number(draft.min.trim()) : null,
    max: isNumber && draft.max.trim() ? Number(draft.max.trim()) : null,
    defaultValue: defaultValue || undefined,
  };
  emit('submit', { originalField: props.mode === 'edit' ? props.column?.field ?? null : null, input });
};
</script>

<style lang="less" scoped>
.bfg-col-form {
  :deep(.el-form-item) {
    margin-bottom: 14px;
  }
}

.bfg-col-full {
  width: 100%;
}

/* 数值范围：两个输入 + 中间的 ~ 分隔，与 hlms 数据填报的列设置同布局 */
.bfg-range {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.bfg-range-sep {
  flex: none;
  color: var(--el-text-color-secondary, #909399);
}

.bfg-options {
  width: 100%;
}

.bfg-option-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;

  .el-input {
    flex: 1;
    min-width: 0;
  }

  .el-button {
    flex: none;
  }
}

.bfg-options-foot {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bfg-options-count {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}

.bfg-col-tip {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--el-text-color-secondary, #909399);
}

.bfg-col-error {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-color-danger, #f56c6c);
}

.bfg-col-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
</style>
