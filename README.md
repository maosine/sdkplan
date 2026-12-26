# SDKPLAN

通用软件开发计划制定与进度管理规范。

SDKPLAN 的目标是让 Claude Code、OpenAI Codex 和 DeepSeek 相关开发环境遵循统一的计划制定、执行跟踪和验收标准，并提供可视化进度管理能力。

## 目标使用方式

在任意软件项目根目录执行：

```bash
git clone https://github.com/maosine/sdkplan.git sdkplan
```

SDKPLAN 必须作为独立的 `sdkplan/` 目录存在，不把规范文件散落复制到业务项目中。必要的根目录 Agent 入口文件由安装器安全添加引用。

## 支持范围

- Claude Code
- OpenAI Codex
- DeepSeek（作为 Claude Code/Codex 的模型 Provider；DeepSeek Harness 独立适配需核验后标注成熟度）

其他 Agent 暂不纳入本版本范围。

## 当前状态

本仓库用于实现 SDKPLAN 规范、工具、Agent 接入、Dashboard、测试和文档。详细实施要求见 [CODEX-EXECUTION.md](./CODEX-EXECUTION.md)。
