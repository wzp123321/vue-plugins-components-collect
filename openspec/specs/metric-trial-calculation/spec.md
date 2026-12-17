# metric-trial-calculation Specification

## Purpose

Ensure the metric trial-calculation feature never misleads users into believing a metric expression was executed: when displayed values come from mock data rather than a real expression engine, the result must carry an explicit, visible disclosure.

## Requirements

### Requirement: 模拟试算结果必须显式披露

当试算结果由本地 mock 生成、指标口径表达式未被执行时，系统 MUST 在结果呈现处展示明确标识，说明数值为演示数据且口径表达式未执行。

#### Scenario: 查看 mock 试算结果

- **WHEN** 用户触发试算，返回的是由 mock 生成、未经口径表达式计算的数值
- **THEN** 结果区展示「演示数值由 mock 生成，口径表达式未执行」或语义等价的可见标识

#### Scenario: 标识与结果同处可见区域

- **WHEN** 用户查看或复制试算结果
- **THEN** 披露标识与数值在同一结果区域内可见，不依赖折叠、悬浮或外部说明才能看到

### Requirement: 披露不得伪装为真实计算

系统 MUST NOT 在没有真实表达式执行的情况下，用暗示已按口径计算的语言或样式呈现 mock 数值。

#### Scenario: 结果区文案与样式审视

- **WHEN** 试算结果由 mock 生成
- **THEN** 结果区不使用「计算结果」「口径已执行」等暗示真实计算的措辞，数值展示不带有真实计算成功的视觉强调
