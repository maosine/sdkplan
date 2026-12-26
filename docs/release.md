# 1.0.0 发布说明 · 2026-12-26

最低运行环境 Node 22，随仓库交付，无需编译部署。首次采用 v1 数据格式，无旧格式迁移。本地 Dashboard 支持新建草案和查看计划，无在线账户系统。真实模型推理与独立 dsh 自动发现均未验证。

## 实施与验收记录

0. git ls-files、git log、git fsck 检查 c4c9f2e 基线，仅任务书和 README。Node 22.24.0，npm 10.9.9。git submodule status 确认独立子模块可用。
1. 人工对照官方项目指令路径、DeepSeek 两种协议和独立仓库预览声明，结果见研究记录及各接入指南。codex --version 返回 0.180.0-alpha.5.1，未发现 claude 和 dsh 命令。
2. JSON.parse 检查八份模板，Ajv 编译 Draft 7 成功。git check-ignore 验证 workspace/plan.json。
3. node --test tests/adapter.test.js 三类入口通过，覆盖 dry-run、UTF-8 BOM、CRLF、备份、幂等、移除和修改保护。
4. node --test tests/engine.test.js 三项通过，含 15 种组合、依赖循环、日期与指标。CLI init、validate、next、doctor 在父项目下运行通过。
5. node scripts/browser.js 在 Edge 验证五视图、缩放、详情、筛选、文件损坏与恢复，全部通过。
6. npm test 当阶段 12 项通过。五份模拟计划逐步交付，三种入口在临时项目中通过进程级 CLI 共用计划。此项不调用模型。
7. 追加状态分母、排期与证据负例，node --test tests/quality.test.js 两项通过。最终复验命令为 npm ci、npm run build、npm test 和 node scripts/browser.js。
最终复验通过。npm ci 审计报告 0 个漏洞，build 完成，14/14 测试通过，Edge 回归通过。
