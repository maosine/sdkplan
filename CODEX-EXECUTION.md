# SDKPLAN 仓库实施任务书（Codex）

你正在工作的目标仓库是 `https://github.com/maosine/sdkplan.git`。请直接在本仓库中完成 SDKPLAN 1.0 的规范制定与工具实现，并将完整成果提交、推送到本仓库。

## 1. 产品名称与范围

- 正式名称：**SDKPLAN**。
- 禁止继续使用 UADPS 作为产品名、目录名、CLI 命令或文档品牌。
- 本版本只支持 **Claude Code、OpenAI Codex、DeepSeek**。
- 必须区分 DeepSeek 作为 Claude Code/Codex 的模型 Provider 与 DeepSeek Harness 独立产品；不能混为一谈。
- 不实现 Cursor、Copilot、Gemini、Windsurf、Cline、Roo Code、Aider 等其他工具适配。

## 2. 最终使用形态（强制）

用户未来在任何软件项目根目录中执行：

```bash
git clone https://github.com/maosine/sdkplan.git sdkplan
```

因此 SDKPLAN 必须是一个**独立目录式规范与工具包**：

```text
my-project/
├── sdkplan/          # SDKPLAN 完整规范、模板、Schema、脚本、CLI、Dashboard、文档
├── src/
├── CLAUDE.md         # 如需，由安装器安全添加 SDKPLAN 引用
└── AGENTS.md         # 如需，由安装器安全添加 SDKPLAN 引用
```

强制要求：
- 所有 SDKPLAN 自身文件均放在仓库根目录下，克隆后自然落入目标项目的 `sdkplan/` 子目录。
- 不要求用户把规范复制散落到项目各处。
- Claude Code / Codex 通常不会因为存在任意子目录就自动读取其中的规则。必须提供安装器，将必要的短入口安全合并到项目根目录的 `CLAUDE.md`、`AGENTS.md`，或使用经官方文档核验的引用机制。
- 安装器不得覆盖用户现有配置；必须支持 dry-run、备份、安全合并、doctor 检查和卸载。
- 计划数据应与 SDKPLAN 自身规范/工具文件分离。默认可放在 `sdkplan/workspace/`，但必须防止业务项目的计划数据误入 SDKPLAN 源仓库；提供推荐的 Git 忽略策略。
- CLI 和 Dashboard 从项目根目录发现 `sdkplan/`，并允许显式指定路径。
- README 必须给出克隆、安装、Agent 接入、制定计划、启动 Dashboard、更新和卸载的完整步骤。

## 3. 规范必须覆盖的五种实施场景

1. 全新软件项目；
2. 已有项目持续迭代或接手；
3. 新增/修改具体功能；
4. 全局规则、统一能力或跨模块整改；
5. 技术问题、缺陷和技术债整改。

必须提供三级规划深度：
- L1 轻量计划：小缺陷、单点调整；
- L2 标准计划：独立功能、中型模块或多页面整改；
- L3 完整计划：新项目、大版本、多模块、全局规范或架构整改。

规划应渐进式细化：远期保持合理弹性，近期任务可执行、可验收。不得为小任务强制生成庞大计划。

## 4. 统一计划模型

计划至少应覆盖：
- 项目目标、范围、非目标；
- 需求及来源；
- 阶段、模块、任务和里程碑；
- 唯一 ID；
- 任务状态、优先级、负责人/Agent；
- 依赖关系和循环依赖检测；
- 计划日期与实际日期分离；
- 工作量估算与不确定性；
- 验收标准、测试和证据；
- 风险、阻塞和变更历史；
- 需求覆盖率、任务完成率、验收通过率、延期和阻塞指标。

状态至少区分 Backlog、Ready、In Progress、Blocked、Completed、Verified、Deferred、Cancelled。Completed 不等于 Verified；验收通过必须有证据。不得为了提高完成率删除或隐藏未完成任务。

全局整改必须有 Impact Inventory，逐项标记符合、不符合、不适用、未知，并计算覆盖率。不得只改一个样例就宣称全局完成。

## 5. Agent 接入要求

### Claude Code
核验当前官方文档，提供项目级 `CLAUDE.md`、规则/Skills/Hooks/MCP（按需）的实际安装路径、内容、使用方式、更新和卸载方法。

### OpenAI Codex
核验当前官方文档，提供项目级 `AGENTS.md`、Skills（按需）的实际安装路径、指令继承机制、使用方式、更新和卸载方法。

### DeepSeek
分开说明：
1. DeepSeek API/模型 Provider 在 Claude Code 中的配置；
2. DeepSeek API/模型 Provider 在 Codex 中的配置；
3. DeepSeek Harness 独立接入的当前状态、能力和适配方式。

Provider 配置不等于 Harness 适配。若 DeepSeek Harness 尚处预览、资料不全或无法实测，必须标记 Experimental/Unverified，不得宣称正式支持。API Key 不得写入仓库。

三类环境必须更新同一份计划数据，不得维护互相冲突的状态副本。提供通用 CLI 作为共同能力入口；MCP、Hooks 等均为可选增强，不得成为核心使用的前提。

## 6. 实施交付内容

必须完成：
1. SDKPLAN Core 标准；
2. 五种场景模板和 L1/L2/L3 模板；
3. 计划文件格式、Schema 和数据模型；
4. 状态机、依赖、排期、进度和验收规则；
5. 计划质量校验器；
6. CLI（至少 init、plan、validate、status、next、update、dashboard、doctor、adapter install/update/remove）；
7. Claude Code、Codex、DeepSeek 三份接入指南；
8. Agent 安装器、更新器、诊断器和卸载机制；
9. 本地 Dashboard；
10. 甘特图、看板、时间线、任务列表和总览；
11. 文件变更后自动刷新；
12. 五种场景的端到端示例；
13. 自动化测试、README、FAQ、CHANGELOG 和发布说明。

Dashboard 必须以计划文件为权威数据源。文件修改后自动刷新；解析失败时明确显示数据未同步，不得静默展示旧数据。甘特图必须是可交互的真实视图，而不是静态图片。

## 7. 执行阶段

按以下阶段推进，每阶段测试并记录结果：
- Phase 0：仓库调查和基线；
- Phase 1：竞品与官方文档研究；
- Phase 2：SDKPLAN Core 标准和数据模型；
- Phase 3：Claude Code / Codex / DeepSeek 接入；
- Phase 4：解析器、Schema、校验器、依赖和进度引擎；
- Phase 5：实时 Dashboard 和可视化；
- Phase 6：五种场景及三类 Agent 接入验证；
- Phase 7：文档、发布和最终验收。

研究优先使用官方文档和真实仓库文件，注明来源与核验日期。Star 数只能作为动态参考，不可作为质量结论。

## 8. 工程约束

- 先调查当前仓库，不得假设仓库为空。
- 采用轻量、可维护的设计，不为架构完整而堆砌复杂组件。
- 不强制依赖云服务、数据库或 MCP 才能使用核心功能。
- 不得编造日期、工期、根因或验证结果。
- 不得覆盖用户配置。
- 重要变更必须记录原因和影响。
- 每个阶段必须有测试证据。
- 不得只完成 Markdown 设计文档；必须实现可运行工具和 Dashboard。
- 未实际验证的能力必须标注 Unverified。

## 9. 最终提交要求

完成后直接将完整实现提交并推送到本仓库的 `main` 分支（如发现仓库已有明确分支策略，则遵循仓库策略）。不要只上传任务书。

最终报告必须列出：
- 实现的目录结构；
- 标准和模板；
- 三类 Agent 接入状态及验证等级；
- CLI 命令和使用示例；
- Dashboard 启动方式；
- 测试/构建命令和实际结果；
- commit SHA；
- 未完成事项和已知限制。

**完成标准：** 用户能在任意软件项目根目录克隆本仓库到 `sdkplan/`，安全安装对应 Agent 入口，然后让 Claude Code、Codex 或受支持的 DeepSeek 接入遵循统一计划规范制定、执行、维护计划，并通过本地 Dashboard 查看真实进度。
