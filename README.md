# SDKPLAN 1.0

本地软件计划规范、CLI 和实时 Dashboard。Node.js 22+、npm、Git。无需数据库、云服务或 MCP。默认用中文编写计划，状态名固定为英文。

## 从业务项目根目录开始

```sh
git clone https://github.com/maosine/sdkplan.git sdkplan
npm --prefix sdkplan ci --omit=dev
node sdkplan/cli.js adapter install codex --dry-run
node sdkplan/cli.js adapter install codex
node sdkplan/cli.js plan feature L2 --title "导出工单"
node sdkplan/cli.js doctor codex
node sdkplan/cli.js dashboard
```

访问 http://127.0.0.1:4173 ，Ctrl+C 停止。已作为子模块引入时用 git submodule update --init sdkplan 代替 clone。首次登记子模块使用 git submodule add https://github.com/maosine/sdkplan.git sdkplan。普通嵌套克隆建议在业务 .git/info/exclude 中加 /sdkplan/，不要把嵌套仓库误暂存。子模块模式由业务仓库记录版本指针。工具仓库已忽略 /workspace/，禁止强制添加业务数据。

## 选择入口

- [Claude Code](docs/claude.md) 用 adapter install claude → CLAUDE.md。
- [OpenAI Codex](docs/codex.md) 用 adapter install codex → AGENTS.md。
- [DeepSeek](docs/deepseek.md) 模型使用对应宿主入口。独立 Harness 用 adapter install deepseek → SDKPLAN-DSH.md，手动加载，Experimental / Unverified。

进入新会话后可发出以下指令：

> 读取 sdkplan/CORE.md 和现有计划，核实目标和非目标，结合代码检查影响范围。先补齐近期任务的验收和测试，再运行 validate、next。每次状态变更写回同一份计划，报告证据和剩余风险。

## 制定、执行与验收

[Core](CORE.md) · [Schema](schema/plan.json) · [模板](templates) · [模拟示例](examples)

init 与 plan 均创建新计划，禁止覆盖。按场景选择 new 新项目、existing 接手、feature 功能、global 全局、fix 缺陷。可选 L1、L2、L3，省略用场景推荐值。默认计划 sdkplan/workspace/plan.json 可在编辑器中修改。将待确认内容替换为真实信息，按需要补充任务、依赖与日期。完成以下命令之间相应的实际工作后再推进状态。

```sh
node sdkplan/cli.js validate
node sdkplan/cli.js status
node sdkplan/cli.js next
node sdkplan/cli.js update T0 Ready
node sdkplan/cli.js update T0 "In Progress"
node sdkplan/cli.js update T0 Completed
node sdkplan/cli.js update T0 Verified --evidence "$TEST_RESULT"
```

TEST_RESULT 应包含真实命令、通过结果及产物路径。阻塞示例为 node sdkplan/cli.js update T0 Blocked --reason "等待接口契约"。跨阶段返工先处理依赖它的任务，必要时整体调整 JSON 并记录 history。CLI 校验字段与引用，不能证明证据真实性，需人工复核。

## 预览和路径

```sh
node sdkplan/cli.js dashboard --file sdkplan/examples/global.json --port 4180
node sdkplan/cli.js init --example fix --file sdkplan/workspace/practice.json
node sdkplan/cli.js validate --file sdkplan/workspace/practice.json
```

示例日期、需求、评审与证据均为模拟数据。每个实例读取一个文件。入口脚本以自身目录定位工具，以其父目录定位业务项目。自定义位置可用 node tools/sdkplan/cli.js doctor --root . --file plans/project.json。--file 相对调用目录解析，只作用于当前命令，入口默认仍指向 workspace。Dashboard 每 1.2 秒重新校验，失败清空视图。总览始终计算全部任务，其余视图支持筛选与详情。甘特图可缩放、横滚和沿依赖跳转。看板仅显示有任务的列，通过 CLI 移动任务。

## 更新、诊断和卸载

先备份 workspace 和个人配置。普通克隆执行 git -C sdkplan pull --ff-only，跟踪 main 的子模块可执行 git submodule update --remote sdkplan 并检查业务仓库指针。重新运行 npm --prefix sdkplan ci --omit=dev，再按实际安装的名称执行：

```sh
node sdkplan/cli.js adapter update codex --dry-run
node sdkplan/cli.js adapter update codex
node sdkplan/cli.js doctor codex
node sdkplan/cli.js adapter remove codex --dry-run
node sdkplan/cli.js adapter remove codex
```

update 可补装缺失入口。doctor 也检查计划，未初始化会报缺失。卸载只删除受管块，保留用户内容与计划。全部移除后将 workspace 安全迁出并复核，再移走普通克隆目录。子模块确认无本地改动和未备份文件后在父仓库执行 git submodule deinit sdkplan 和 git rm sdkplan，审查变更再提交。不要在共享项目擅自删除团队依赖。

## 开发与验证

在工具目录执行 npm ci、npm run build、npm test。源码直接运行，build 检查语法、示例和链接。另用 node scripts/browser.js 运行无头 Edge 回归，可通过 BROWSER_CHANNEL=chrome 选择已安装的 Chrome。

[FAQ](FAQ.md) · [研究](docs/research.md) · [变更](CHANGELOG.md) · [发布与阶段记录](docs/release.md)
