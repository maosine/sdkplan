# SDKPLAN Core 1.0

在业务根目录先运行 node sdkplan/cli.js plans 列出计划。按需求匹配标题和标识，独立工作用 plan feature L2 --plan 标识 --title 名称另建计划，避免把不同目标塞进同一份计划。已有默认计划 default 仍在 sdkplan/workspace/plan.json，其他计划位于 sdkplan/workspace/plans/标识.json。读取对应文件，后续 status、validate、next、update 和 doctor 一律带 --plan 标识。任务编号和依赖仅在单份计划内有效，禁止跨文件更新同名任务。显式安装路径时替换 sdkplan。无文件先与需求方核对目标、范围、非目标、来源，再用 plan 起草。草案中「待确认」字段必须具体化，不能直接开工。以 schema/plan.json 为字段契约，UTF-8 JSON，ID 全局稳定唯一，不重复利用。

## 分级和工作流

小缺陷或单点调整 L1 合并复现、修复和回归。独立功能或接手模块 L2 先确认基线、接口及异常路径再交付。新项目、大版本、架构或全局整改 L3 分开调研、实施和发布，记录风险对策和回退条件。场景模板与深度可组合。远期先留 Backlog，进入近期时拆到一个负责人、可复现测试和明确通过标准。估算用 hours 和 uncertainty，未知留空，不猜日期或根因。

开始、阻塞、恢复、交付和验收时立即写回对应计划并核对结果，不要等到会话结束集中补录。测试失败须同步原因与后续动作。执行前 validate 和 next，依赖全部 Verified 且确认可执行才 Ready → In Progress。遇阻写 blocker 转 Blocked，解除后回 Ready 或继续。实现完成记 Completed，逐条运行 tests 对照 acceptance，把命令、结果和可追溯产物写入 evidence 才转 Verified。验收失败回 In Progress。Deferred 暂缓可回 Backlog，Cancelled 终止，均说明原因。完整允许边见 lib/engine.js 的 transitions。禁止删除、隐藏未完成项或回写虚假通过。所有重要调整追加 history，注明时间、原因和影响。每次变更重读文件，优先 update，结构调整串行编辑后 validate，禁止另建状态副本。

计划 start/end 成对，实际 actualStart/actualEnd 单独记录，按项目本地自然日含首尾，前置结束日可交接。里程碑列出必须验收的任务，可给 due。全局整改先搜索路由、模块、共享组件、配置和测试建立 inventory，每项留路径，未知继续查，不适用留依据，整改后复扫。调查覆盖率为非未知占全部，符合率为符合占非豁免。所有任务 Verified 且无未知或不符合才能宣称全部通过。

需求覆盖为关联任务的需求数除以全部需求数。完成为 Completed 加 Verified，验收只计 Verified，分母均为全部任务（含暂缓和取消）。延期为超过计划结束日仍未交付或实际晚交，取消不计延期。阻塞按 Blocked，另列依赖未通过项。零分母显示无数据。
