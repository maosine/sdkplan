# OpenAI Codex

核验 2026-12-26 [指令发现](https://developers.openai.com/codex/guides/agents-md)。在业务根执行 node sdkplan/cli.js adapter install codex 写入 AGENTS.md。全局后从 Git 根到当前目录逐层加载，同层 AGENTS.override.md 优先，近目录可细化指令，注意总字节限制。重新开始会话，要求「列出已加载的 SDKPLAN 规则并运行 validate 和 next」。更新或移除将 install 换成 update 或 remove。无需额外 Skills。文件集成已测，模型会话 Unverified。
