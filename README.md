# SDKPLAN 1.0

面向各类软件项目的开发计划制定、执行与验收规范。可直接阅读 [通用规范](CORE.md)，也可以使用随附的本地 CLI 和实时工作台。业务项目不必采用 Node.js。运行工具需要 Node.js 22+、npm 和 Git，无需数据库、云服务或 MCP。

每个项目独立安装，项目自己的目标、术语、构建命令、环境限制和人员分工只写入对应计划与项目约定。示例仅用于演练。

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

访问 http://127.0.0.1:4173 ，Ctrl+C 停止。已作为子模块引入时用 git submodule update --init sdkplan 代替 clone。首次登记子模块使用 git submodule add https://github.com/maosine/sdkplan.git sdkplan。普通嵌套克隆建议在业务 .git/info/exclude 中加 /sdkplan/，不要把嵌套仓库误暂存。子模块模式由业务仓库记录版本指针。工具仓库不再保存业务计划。

## 业务数据与工具分离

~~~text
project/
├── sdkplan/                    工具及规范，可独立升级或重新克隆
├── .sdkplan/                   本项目的计划数据
│   ├── .gitignore              建议与计划一起提交
│   ├── 计划索引.json           标识与文件名对照表
│   ├── 导出工单.json           默认计划，可选
│   ├── plans/                  当前独立计划
│   ├── archive/                已完成或全部取消的计划及归档索引.json
│   ├── .history/               本地恢复快照，忽略
│   └── backups/                入口备份与迁移归档，忽略
└── 业务源码
~~~

工具不会替你提交或上传计划。团队共享时检查计划和证据是否含敏感内容，在业务仓库提交 .sdkplan/.gitignore、计划索引.json、当前计划以及 archive/ 内的历史计划和归档索引.json。新设备拉取业务仓库并安装工具依赖后，直接运行 plans 和 dashboard，无需重新创建计划。仅本地使用时，在业务仓库的 .git/info/exclude 加入 /.sdkplan/。已有项目自定的忽略规则会保留，可用 git status --untracked-files=all 核对。

### 从旧版本升级

先停止旧面板和写入进程，在业务根目录更新工具并安装依赖，再运行以下命令。使用非默认工具目录时加 --root 指定业务根目录。

~~~sh
node sdkplan/cli.js migrate --dry-run
node sdkplan/cli.js migrate
node sdkplan/cli.js plans
~~~

migrate 从工具内旧 workspace/ 迁出计划、历史和备份。预检失败时先处理锁或冲突，原件会保留。复制并逐字节核对后，旧目录归档至业务项目 .sdkplan/backups/legacy-随机标识，未识别的文件只保留在归档内。重复运行不会覆盖同名不同内容。随后只对已安装的入口运行 adapter update，再用 doctor 核对路径并重启面板和 Agent 会话。手工指定 --file 的外部计划不在自动迁移范围内。

## 选择入口

- [Claude Code](docs/claude.md) 用 adapter install claude → CLAUDE.md。
- [OpenAI Codex](docs/codex.md) 用 adapter install codex → AGENTS.md。
- [DeepSeek](docs/deepseek.md) 模型使用对应宿主入口。独立 Harness 用 adapter install deepseek → SDKPLAN-DSH.md，手动加载，Experimental / Unverified。

进入新会话后可发出以下指令：

> 读取 sdkplan/CORE.md 和 plans 的当前摘要，只打开与需求匹配的当前计划，核实目标和非目标，结合代码检查影响范围。先补齐近期任务的验收和测试，再运行 validate、next。每次状态变更写回同一份计划，报告证据和剩余风险。

## 多计划工作区

正常启动 node sdkplan/cli.js dashboard，左侧导航包含「项目工作台」「历史计划」和计划列表，点击计划名称切换当前计划，点击「新建计划」创建独立草案。打开计划后，在内容区顶部切换「计划总览」「甘特图」「任务列表」。命令行标识保持稳定。默认计划 default 存为 .sdkplan/中文名称.json，独立计划存为 .sdkplan/plans/中文名称.json。仅统计校验成功的计划，异常文件单独提示。界面显示中文状态，文件与命令仍使用原有状态值。

~~~sh
node sdkplan/cli.js plans
node sdkplan/cli.js plan feature L2 --plan 搜索优化 --title "搜索优化"
node sdkplan/cli.js status --plan 搜索优化
node sdkplan/cli.js validate --plan 搜索优化
node sdkplan/cli.js dashboard --plan 搜索优化
~~~

新建时，面板与 CLI 都会从标题最后一个「·」之后提取汉字和数字，最多 64 字。可在表单中填写中文文件名，或指定 --name 中文文件名。至少包含一个汉字，允许数字、短横线和下划线，省略 .json 后缀。不要使用保留名「计划索引」。标题缺少汉字时请指定中文文件名。同目录重名时拒绝覆盖。修改标题不会移动文件。

旧文件仍按原标识读取。迁移旧工作区后，可用以下命令改名。plans 中的 file 相对于 .sdkplan/。改名保留计划内容、标识和历史，文件及索引应一起提交。请勿在文件管理器中单独改名。

~~~sh
node sdkplan/cli.js plans
node sdkplan/cli.js rename --plan 搜索优化 --name 搜索性能优化 --dry-run
node sdkplan/cli.js rename --plan 搜索优化 --name 搜索性能优化
~~~

当前计划列表按创建时间倒序排列。新计划自动记录 createdAt，旧计划优先参考最早的历史时间，缺少历史时参考本机文件创建时间，复制文件后可能有偏差。历史列表按归档时间倒序排列。

计划标识使用小写字母、数字、中文、短横线或下划线，首位用字母、数字或中文。查询省略 --plan 时指向默认计划。存在命名计划时，update 必须显式指定 --plan 或 --file。浏览器切换不会改变命令行目标。新建只接受本地同源请求，任务编辑继续通过 CLI 或文件完成。

### 从一条新需求开始

对新工作先描述谁在什么条件下需要什么结果、哪些内容不做、如何验证。AI 依据 [制定规范](CORE.md) 将需求整理成结构化输入。工作台「新建计划」可填写预期结果、范围和来源。模板仅提供起点，旧计划保持原结构。

| 场景 | 初稿 | 开工前的判断 |
| --- | --- | --- |
| 单项修复 L1 | 复现与修复共用一项 | 一次验证能否覆盖全部变化 |
| 功能迭代 L2 | 范围、交付与子任务 | 各子项能否独立交付，组合结果由谁验证 |
| 新项目 L3 | 阶段、实施子树、分阶段里程碑 | 先验证关键假设，再细化近期路径和交接条件 |

例如从零规划会话导出，在业务根目录运行以下模拟案例。实际使用时将 [需求说明](docs/brief.json) 和 [子树](docs/children.json) 换成本次工作内容。

```sh
node sdkplan/cli.js plan feature L2 --root . --plan export --title 会话导出 --brief sdkplan/docs/brief.json --dry-run
node sdkplan/cli.js plan feature L2 --root . --plan export --title 会话导出 --brief sdkplan/docs/brief.json
node sdkplan/cli.js quality --root . --plan export
node sdkplan/cli.js tree P02-T01.01 sdkplan/docs/children.json --root . --plan export --dry-run
node sdkplan/cli.js tree P02-T01.01 sdkplan/docs/children.json --root . --plan export
node sdkplan/cli.js estimate P02-T01.01 1 --root . --plan export
node sdkplan/cli.js validate --root . --plan export
```

需求说明可只填写 goal、scope、nonGoals、source，保留场景模板。通用场景可提供 phases 数组替换默认阶段，每阶段有 title 和 tasks。任务用 children 嵌套，key 在本次输入中唯一，after 为引用前面任务 key 的数组。跨阶段先后关系需显式声明。每个阶段自动生成里程碑。自定义阶段默认共用一条需求和核心模块，多需求项目在草案中继续补齐映射。

tree 读取任务数组，一次性追加到同阶段父任务。新项均为待办，可给出 owner、priority、uncertainty、minutes、acceptance、test。默认继承父任务的负责人、优先级、不确定性、模块、需求、前置和里程碑。任何一项不合法时整批拒绝。再次执行会新增任务，正式写入前核对预演。示例中原 4 分钟分解为两个末级任务的 2 和 1 分钟，加父项自身的 1 分钟。

建计划、切换阶段和范围变更时查看 quality 或计划总览的「规划复核」。根据未完成子项和前置定位当前阶段，优先补齐近期缺项。提示仅供复核，验收仍需提供实测证据。升级已有项目时更新 SDKPlan 后，对已安装入口执行 adapter update codex --dry-run 和 adapter update codex，按实际入口替换 codex。用 doctor 核对并重启工作台及 Agent 会话。

### 控制上下文与重复文档

普通任务直接用 `--reason` 记录变更，在验收时用 `--evidence` 写明版本、检查方法、实际结果和可复查位置。默认不为每个任务再写一份 Markdown 报告。需要长期复用的规则、接口和决策按主题维护，优先更新已有章节。保留原始证据，不把全文反复贴入计划。SDKPlan 不会自动删除、合并或改写已有文档。

Agent 默认采用下列查询。原有脚本不传新参数仍得到完整 JSON，计划文件无需迁移。升级后按下方更新流程同步已安装的 Agent 入口。

```sh
node sdkplan/cli.js next --compact --root . --plan export
node sdkplan/cli.js status --compact --root . --plan export
node sdkplan/cli.js artifacts T1 --direct --root . --plan export
node sdkplan/cli.js artifacts T1 --issues --root . --plan export
node sdkplan/cli.js artifacts T1 --from T0 --limit 10 --offset 0 --root . --plan export
```

- `next --compact` 保留任务编号、标题、状态和顺序。有文件时用 `artifactSummary.inputs` 和 `artifactSummary.outputs` 显示总数和各状态计数，覆盖所有已验收的上游。摘要不含文件清单。异常数大于零时先查 `--issues`，再判断是否影响当前任务。
- `status --compact` 保留进度、阻塞、警告、时间汇总和精简的 `next`。省略编号映射和逐任务计时，用 `backlogCount` 与 `qualityIssues` 显示可细化任务数和规划提示数。查明细用原来的 `status` 或 `quality`。
- `artifacts [任务编号] --compact` 或任一筛选、分页参数会返回一页 `files`。指定任务时先列输入再列自身产物，未指定时按计划顺序列各任务产物。每条含 `role`、来源 `from`、路径、状态和已登记的用途。先筛选再分页，`total` 为匹配总数。默认 `--limit 10`，范围 1–100。将 `nextOffset` 作为下一次的 `--offset`，为 null 时结束。计划或文件变化后从第 0 条重新查询。
- `--direct` 需要接收任务，只展开已验收的直接前置、子任务和明确指定给它的文件，保留自身产物。`--from` 按来源任务编号筛选，支持层级编号，不会增加可见范围。`--issues` 只列非 present 项。参数可以组合，检查全部异常时不要同时限制来源或层级。

### 让后续任务找到交付文件

例如 T0 写好接口说明，T1 依赖 T0。先将文件保存到项目中，在 T0 进行中登记。验收通过后，T1 自动获得该文件的来源和用途。命令支持固定 ID 和层级编号。

```sh
node sdkplan/cli.js artifact T0 "docs/接口 约定.md" --description "导出字段与单位" --root . --plan export
node sdkplan/cli.js artifacts T1 --root . --plan export
node sdkplan/cli.js artifacts --root . --plan export
node sdkplan/cli.js next --root . --plan export
```

- 没有前置关系的任务也可以共享文件。登记时加 `--for T3,T5`，把本文件额外提供给指定任务。仅在来源任务验收后显示，不改变依赖和排期，不转发其他文件。任务编号会转为固定 ID 写入 `consumers`。更新时省略 `--for` 可保留原名单，重传可替换，`--for -` 清空额外名单，修改须附 `--reason`。
- 任务可选字段 `artifacts` 保存形如 `[{"path":"docs/接口 约定.md","description":"导出字段与单位"}]` 的清单。只登记文件，不保存内容。路径从业务根目录起算，用 `/` 分隔。禁止绝对路径、越界、符号链接、目录和敏感配置。用途可省略，最多 300 字。
- `artifacts` 列出本计划的产物及来源任务。指定任务后，`outputs` 是自身登记，`inputs` 从已验收前置和已验收子任务逐级查找，`from` 为来源固定 ID。同一来源经多条路径到达只列一次，返工后暂停传递。跨计划指定来源 `--plan` 查询。工作台在任务详情显示来源，在「交付物」汇总文件。
- `next` 和 `status.next` 有文件才增加对应字段。仅命令行检查当前工作副本的状态，`present` 表示普通文件存在，`missing` 表示缺失，`unsafe` 表示链接或非普通文件，`unavailable` 表示不能检查。存在性不代表版本或内容正确。查询历史计划也只检查当前本地路径。
- 进行中、待验收、已验收的任务可登记。重复登记相同路径和用途不会新增历史。修订用途、已验收后补录或撤销登记时添加 `--reason 原因`。例如 `node sdkplan/cli.js artifact T0 "docs/接口 约定.md" --remove --reason "已迁移到新路径" --root . --plan export` 仅解除登记，保留原文件。写入可先加 `--dry-run`。归档计划只读。
- 旧计划无需迁移。启用前按下方「更新、诊断和卸载」同步团队的工具版本及已安装入口并重启工作台。旧校验器不认识新字段。已有资料可按来源任务补录，工具不会从验收文字猜测路径或自动上传文件。

### 阶段与任务编号

每份计划独立编号。一级阶段为 `P01`，阶段内的二级任务为 `P01-T01`。每深入一级追加一段，例如 `P01-T01.02.03` 表示第一阶段、第一项任务、第二个子任务下的第三项。各段从 01 开始，超过 99 自动扩位。

工作台在「计划总览」进入阶段后可以编辑代号。设置 `SEO` 后，任务显示为 `SEO-T01.02.03`，留空恢复默认。代号在计划内唯一，不能使用 P 加纯数字。任务列表搜索、`update`、`estimate`、`subtask`、`split` 均可使用显示编号、默认编号或固定 ID。依赖、历史和跨计划引用始终使用固定 ID，例如 `T0`。

新计划自动记录编号。旧计划可先预览，再在手动重排前执行一次 `number` 固定当前顺序。编号记录 `numbering` 仅追加，排序、筛选和取消不影响已有编号。移动到其他阶段或父任务后，路径随之改变，旧位置保留。长期引用请用计划标识和固定 ID。

```sh
node sdkplan/cli.js number --root . --plan site --dry-run
node sdkplan/cli.js number --root . --plan site
node sdkplan/cli.js phase-code P01 SEO --root . --plan site
node sdkplan/cli.js phase-code SEO reset --root . --plan site
```

### 同一计划内的多级任务

阶段为第一级，阶段内的顶层任务为第二级。在任务详情点击「添加子任务」即可继续拆到三级、四级、五级及更深。提交后打开新建任务，适合连续拆分。在任务列表或甘特图点击箭头收起子树，搜索保留匹配项的上级路径。需要单独归档时，可在末级任务选择「展开为子计划」。

命令行也可逐层创建。将下次命令的父编号换成上次返回的 task.id 即可。以下示例仅预演。

```sh
node sdkplan/cli.js subtask T1 --root . --plan main --title 核对移动端布局 --minutes 5 --acceptance "窄屏可操作且无页面横向溢出" --test "在 390 像素宽度复测菜单" --dry-run
```

可选字段 `parentTask` 指向同阶段的直属父任务。旧计划无需迁移。所有使用该工作区的 CLI 和工作台都要更新到支持该字段的版本，更新后重启服务并刷新页面。

- 新增任务初始为待办，继承父任务的需求、模块、负责人、优先级、显式前置和里程碑。可在草案阶段继续补充独立验收标准、验证方法和估时。
- 每个父任务保留自己的集成与验收工作，拆分后应复核未开工任务的预估，只计算自身工作量。已开工任务保留原估算。排期先计算下层任务，再计算父任务的独立工作，兄弟任务默认并行。
- 子任务验收或取消前，父任务不能交付。已验收子任务返工会沿父任务和显式依赖向上追溯，先用 `--dry-run` 核对影响范围。取消项仍保留在全计划统计中。

### 长期路线图与执行计划

在工作台「设置关系」中选择规划周期，路线图可分组或筛选。旧计划默认未分类。在任务详情点击「展开为子计划」生成短期 L2 草案，继承任务范围、验收标准、测试和负责人。开工前复核两步草案、风险与估时。长期目标可保持待办，近期再逐步细化。

以下示例假设已有标识为 main 的计划及任务 T1。预演不写入文件。

```sh
node sdkplan/cli.js horizon roadmap --root . --plan main
node sdkplan/cli.js split T1 --root . --plan main --child research --title 需求调研专项 --dry-run
node sdkplan/cli.js split T1 --root . --plan main --child research --title 需求调研专项
node sdkplan/cli.js status --root . --plan research
node sdkplan/cli.js next --root . --plan research
```

- 周期可选 roadmap、execution 或 unset。拆分后来源关联固定，每个任务只能展开一次，原任务和历史保留。待办、待开始或进行中的任务可以拆分。待办来源需先补齐草案、通过原有任务依赖并进入 Ready。
- 已登记的前置计划及其关联子计划应先完成验收并归档。命令行在 Ready、In Progress、Completed 和 Verified 时检查。查看 status 的 links.waiting 定位原因。外部条件变化不会强行改写已经执行的任务。
- 首次执行子任务会带动已就绪的来源任务开工。子计划完成归档时，来源任务进入 Completed，仍需独立核对并提交新证据。全部取消的子计划会阻塞已就绪或正在执行的来源任务。返工时先恢复已归档的父计划，已验收的来源任务须先按返工规则重新开工。待验收的来源任务在子计划恢复时自动回到执行中。
- 若写锁导致父任务未同步，核对状态、解决冲突后使用 `node sdkplan/cli.js sync --root . --plan research --dry-run`，确认后去掉 `--dry-run`。这里传子计划标识。不要在多个工作台服务版本之间交替写入。
- 层级汇总用子计划的任务替代来源任务，单计划统计仍保留来源任务及其计时，父子执行区间有重叠，不直接相加。普通所属关系没有来源任务，不做替代。

### 项目工作台

「本计划」只统计自身任务。「含子计划」按所属关系向下汇总所有层级，包含已归档子计划的摘要，取消的任务保留在分母中。共享前置计划不参与层级加总。工作区总览只统计当前有效计划，数字可能与某棵含归档项的计划树不同。

待开始任务可按「可推进」和「等待前置」筛选。前置计划及其子计划、前置依赖均通过后才显示可推进。已取消、重新激活待复核、不可用的前置不会算作通过。编辑关系默认保留既有历史引用。此筛选只影响工作台提示，不修改计划状态。

多计划模式下点击左侧「项目工作台」，在内容区顶部切换工作台视图。项目总览汇总当前有效计划，每项任务仅统计一次。计划树按所属计划、阶段和任务展开，路线图按阶段查看排期与验收进度。当前执行可筛选进行中、已阻塞、待验收或待开始。依赖关系展示计划之间的前置提示和各计划内部的任务依赖。交付物汇总当前计划中已交付任务的验收标准与证据，归档内容仍从历史计划查看。

先创建独立计划，再从计划树的「设置关系」选择所属计划和前置计划。清空选择后保存可解除关系。关系保存在工作区的 `.sdkplan/.relations.json`，协作时一起保存。关系随计划标识保留，归档引用标为只读。重复编辑和循环关系会被拒绝。普通所属关系仅用于组织。显式前置关系参与执行检查，只有从任务展开的子计划才会联动来源任务。更新后重启本项目的工作台服务并刷新页面。

## 制定、执行与验收

### 软件宣传官网

工作台「新建计划」选择「软件宣传官网（12 阶段）」，或在业务项目根目录执行以下命令。已有项目更新 SDKPlan 工具后重启工作台并刷新页面即可，原计划保持原样，无需迁移。

```sh
node sdkplan/cli.js plan software-site --root . --plan marketing --title 软件宣传官网建设 --dry-run
node sdkplan/cli.js plan software-site --root . --plan marketing --title 软件宣传官网建设
node sdkplan/cli.js validate --root . --plan marketing
```

[官网模板](templates/software-site.json) 按普通 new / L3 保存，包含 44 个顶层任务、8 个子任务和 12 个阶段里程碑。前六阶段包含立项、产品研究、市场与竞品、用户与定位、SEO、GEO。后六阶段覆盖网站策划、内容与视觉、技术架构、开发、测试与上线、首轮运营。里程碑汇总本阶段交付，实际开工按任务依赖判断。

1. 先补全目标、范围及当前需求来源，为近期任务填执行者和具体不确定性，复核分钟估算。任务初始均为待办，先从 `P01-T01.01` 等末级任务开始，置为 Ready 后查看 next。所有命令都带上 `--root . --plan marketing`。
2. T2 立项后可分别研究产品与市场。把用户场景、成功指标和反例写进页面规格，按实际语言、页面与功能增补任务和依赖。交付可复用同一文档的不同章节，验收证据指向具体版本和位置。
3. T39 核实发布授权，T40 才实际部署。如果只委托预览，立项时明确边界，调整并记录后续任务范围，禁止用预览冒充上线。等授权或观察数据时按阻塞处理。首轮复盘后另行安排长期运营。

[Core](CORE.md) · [Schema](schema/plan.json) · [模板](templates) · [模拟示例](examples)

init 与 plan 均创建新计划，禁止覆盖。按场景选择 new 新项目、existing 接手、feature 功能新增与变更、global 全局、fix 缺陷。可选 L1、L2、L3，省略用场景推荐值。运行 plans 查看实际路径，可在编辑器中修改计划内容。将待确认内容替换为真实信息，按需要补充任务、依赖与日期。完成以下命令之间相应的实际工作后再推进状态。

```sh
node sdkplan/cli.js validate
node sdkplan/cli.js status
node sdkplan/cli.js next
node sdkplan/cli.js update T0 Ready --plan default --dry-run
node sdkplan/cli.js update T0 Ready --plan default
node sdkplan/cli.js update T0 "In Progress" --plan default
node sdkplan/cli.js update T0 Completed --plan default
node sdkplan/cli.js update T0 Verified --plan default --evidence "$TEST_RESULT"
```

TEST_RESULT 应包含真实命令、通过结果及产物路径。阻塞示例为 node sdkplan/cli.js update T0 Blocked --plan default --reason "等待接口契约"。CLI 校验字段与引用，不能证明证据真实性，需人工复核。

## 自动归档与返工

工作区计划最终验收通过或全部取消后，update 自动将原件移入 .sdkplan/archive/。手动编辑、旧版升级后，运行 plans、对该计划执行 validate，或打开多计划面板时也会检查归档条件。仅交付、部分取消、验收仍有缺口或影响清单存在未知项时不会自动归档。工作区外部文件不自动移动。升级前停止旧面板并更新所有 Agent 入口，先用 archive --dry-run 查看将移动的文件。

~~~sh
node sdkplan/cli.js archive --dry-run
node sdkplan/cli.js plans
node sdkplan/cli.js plans --history
node sdkplan/cli.js history --plan 搜索优化
node sdkplan/cli.js restore --plan 搜索优化 --reason "新输入触发旧问题" --dry-run
node sdkplan/cli.js restore --plan 搜索优化 --reason "新输入触发旧问题"
~~~

- 默认 plans 返回当前摘要。初次建立本地摘要缓存后仅重读变化的当前文件，归档正文按标识查询。面板「历史计划」显示归档摘要，点击单份计划可查看五种视图、证据与历史，也可填写原因重新激活。单文件面板不提供归档管理。
- 计划索引.json 保留原标识与活动文件名，archive/归档索引.json 记录归档路径、状态、时间、内容校验值和估时样本。归档文件和两个索引一起维护。重名归档自动添加数字后缀。缺失、冲突或内容变化时先核对原件，禁止覆盖。
- 激活只追加原因和时间，不自动开工或撤销验收。未开始新一轮工作前保持已激活。用 update 执行返工，已取消的任务保留原记录，新增工作使用新任务编号。若无需返工，可执行 archive --plan 搜索优化 重新归档，仍须满足归档条件。
- 已归档的标识保留给原计划。若默认计划已归档，创建独立目标时请指定新的 --plan 标识。显式 status 和 validate 可读取指定历史计划，更新、改名和重排须先激活。

## 分钟级估时与排期

新草案以 AI 执行及验证所需的分钟数为参考。轻量计划初值 3 分钟，标准计划 2、6 分钟，完整计划 3、10、4 分钟。初值可调整，实际测试耗时和任务复杂度优先。新建时按相同场景、深度及阶段名称，从本工作区的当前和归档摘要取至少 3 条已验收的完整执行记录，以秒数中位数向上取整到分钟，最低 1 分钟。旧归档只有倍率时不参与，避免把缺少原始计时的样本当成准确时长。

重叠的单段任务若相邻两项开工和交付时间分别相差不超过 10 秒，或交付计时不足 30 秒且原估时至少 5 分钟，面板提示核对。真实并行也可能触发提示。记录继续参与执行统计，保留原验收结论，但不用于校准。

工作区计划可用 estimate 任务编号 auto 查询或采用校准值，已有排期须注明原因。无足够样本时仅标准阶段回退到模板初值，自定义阶段需指定分钟数。已开工任务不改写原估算。

~~~sh
node sdkplan/cli.js estimate T0 auto --plan 搜索优化 --reason "复核未开工任务" --dry-run
node sdkplan/cli.js estimate T0 3 --plan 搜索优化 --reason "检查调用点并运行两项回归"
node sdkplan/cli.js schedule --plan 搜索优化 --at 2027-01-02T09:00:00+08:00 --dry-run
node sdkplan/cli.js status --plan 搜索优化
~~~

- 明确开工时间时，检查预演后去掉 --dry-run。没有明确日期时，新计划在首次进入 In Progress 且全部有效任务有估时后自动记录 scheduleStart。固定起点不会因等待或超时自动后移。重排及调整已排期估算需 --reason，已开工任务保留原估算。旧版 start/end 与 hours 兼容，estimateMinutes 优先。只有日期时不推断实际秒数。
- status 的 timing 列出任务执行区间、暂停时间、超时、总工时、关键路径预估及预计剩余。任务按依赖并行，计划用时对并发执行区间取并集。暂停也按区间去重，可能和其他任务的执行重叠。超时合计按任务累加。取消任务退出排期，历史执行记录保留。
- In Progress 计时，Blocked 或 Deferred 单独记暂停，完成时停止执行计时，返工接着累计。必须及时用 update 同步状态，工具不会自行判断外部等待。待验收时间不计执行时长。计划以最后一次交付判断是否延期，验收结果单独统计。缺少估算、已耗尽预算或暂缓时，剩余时间可能无法预测。
- 浏览器根据历史时间戳按秒刷新，文件变更仍通过事件流同步。甘特图按跨度切换分钟、小时和天。没有起点时显示相对排期。CLI 和文件使用带时区的时间戳，界面按本地时区显示。

## 返工与历史保护

init、plan、update 与入口安装维护支持 --dry-run。返工前先预览，确认影响后去掉 --dry-run 执行。原有验收记录会进入 history。尚未开始的下游任务退回待办，正在执行或已交付的下游任务变为阻塞，需复核后恢复。取消前先处理下游依赖。

~~~sh
node sdkplan/cli.js update T0 "In Progress" --plan default --cascade --reason "输入契约变更" --dry-run
~~~

工作区首次成功读取后，在已忽略的 .sdkplan/.history 记录每个计划最近的有效快照及前一版。已登记任务、需求和影响项意外消失，或变更历史被改写时，校验会报错。保留原文件的副本，对比 .sdkplan/.history/标识.json 恢复遗漏内容，.json.previous 是再前一版。快照不参与计划汇总。外部 --file 文件不维护该快照，请自行使用版本控制。该保护不替代备份，不能追溯首次读取前的内容。并行工作时对同一份计划串行写入。

## 预览和路径

```sh
node sdkplan/cli.js dashboard --file sdkplan/examples/global.json --port 4180
node sdkplan/cli.js init --example fix --plan 演练 --name 缺陷修复演练
node sdkplan/cli.js validate --file .sdkplan/plans/缺陷修复演练.json
```

示例日期、需求、评审与证据均为模拟数据。常规启动仅加载当前计划，历史计划按需打开。显式 --file 仅查看指定文件，禁用新建。入口脚本以自身目录定位工具，以其父目录定位业务项目。自定义位置可用 node tools/sdkplan/cli.js doctor --root . --file plans/project.json。--file 相对调用目录解析，只作用于当前命令，--root 指向业务项目根目录，统一控制 CLI、Agent 入口和面板的工作区位置。自定义工具路径时每条命令都应指定 --root。Dashboard 监听计划目录，保存后通过本地事件流推送校验结果，多个页面共享监听。每 15 秒核对文件元数据和本地日期，补偿漏报及跨日延期变化。连接中断清空旧视图并自动重连。总览始终计算全部任务，其余视图支持筛选与详情。计划总览先列出一级计划（阶段）卡片，展示验收进度和状态；点击卡片进入该阶段的二级计划（任务）列表。甘特图按阶段分组显示任务和阶段范围，任务列表按阶段分组折叠展示。点击甘特图阶段行或用键盘 Enter、空格可折叠或展开，顶部批量按钮仅作用于当前筛选命中的阶段。折叠后保留阶段进度和时间范围，浏览器按计划记住选择。甘特图默认适应窗口，可缩放、横滚和沿依赖跳转。计划条随状态变化，灰色浅条为待办，蓝色空心为待开始，蓝色实心为进行中，琥珀色为待验收，绿色为已验收，红色为阻塞。左侧显示中文状态，深色细线仅展示有起止记录的实际执行，斜纹表示仅有日期的记录。交付率和验收率按全计划任务状态计算，筛选不改变分母，耗时不代表完成率。

## 更新、诊断和卸载

甘特图状态标识由 SDKPLAN 面板统一渲染，各项目使用相同的任务状态枚举。仅更新面板样式和状态标识时，无需改写计划或重建工作区。升级后重启面板并刷新浏览器。子模块项目需在业务仓库提交更新后的版本指针，团队成员才能同步该版本。

先备份业务项目的 .sdkplan/ 和个人配置。普通克隆执行 git -C sdkplan pull --ff-only，跟踪 main 的子模块可执行 git submodule update --remote sdkplan 并检查业务仓库指针。重新运行 npm --prefix sdkplan ci --omit=dev，再按实际安装的名称执行：

```sh
node sdkplan/cli.js adapter update codex --dry-run
node sdkplan/cli.js adapter update codex
node sdkplan/cli.js doctor codex
node sdkplan/cli.js adapter remove codex --dry-run
node sdkplan/cli.js adapter remove codex
```

update 可补装缺失入口。doctor 也检查计划，未初始化会报缺失。卸载只删除受管块，保留用户内容与计划。卸载工具前备份并保留业务根目录 .sdkplan/，可单独移走普通克隆目录。子模块确认无本地改动和未备份文件后在父仓库执行 git submodule deinit sdkplan 和 git rm sdkplan，审查变更再提交。不要在共享项目擅自删除团队依赖。

## 开发与验证

在工具目录执行 npm ci、npm run build、npm test。源码直接运行，build 检查语法、示例和链接。另用 node scripts/browser.js 运行无头 Edge 回归，可通过 BROWSER_CHANNEL=chrome 选择已安装的 Chrome。

[FAQ](FAQ.md) · [研究](docs/research.md) · [变更](CHANGELOG.md) · [发布与阶段记录](docs/release.md)
