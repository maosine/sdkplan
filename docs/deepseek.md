# DeepSeek · 2026-12-26 核验

Provider 沿用宿主 adapter，所有密钥从本机秘密管理器注入环境变量 DEEPSEEK_API_KEY，禁止入库。以下均未进行在线推理验证。

## [Claude Code](https://api-docs.deepseek.com/quick_start/agent_integrations/claude_code)

安装 claude 入口。专用 shell 中执行，退出 shell 恢复，避免与其他认证混用。

```sh
export ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
export ANTHROPIC_AUTH_TOKEN="$DEEPSEEK_API_KEY"
export ANTHROPIC_MODEL='deepseek-flash[1m]'
export ANTHROPIC_DEFAULT_OPUS_MODEL="$ANTHROPIC_MODEL"
export ANTHROPIC_DEFAULT_SONNET_MODEL="$ANTHROPIC_MODEL"
export ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-flash
claude
```

## [Codex](https://api-docs.deepseek.com/quick_start/agent_integrations/codex/)

安装 codex 入口。备份 ~/.codex/config.toml 后按键合并，使用环境变量认证，重启 codex，用 /status 检查。恢复备份可撤销。

```toml
model_provider = "deepseek"
model = "deepseek-v4-pro"

[model_providers.deepseek]
name = "DeepSeek"
base_url = "https://api.deepseek.com/"
wire_api = "responses"
env_key = "DEEPSEEK_API_KEY"
```

## [独立 Harness](https://github.com/deepseek-ai/deepseek-harness) · Experimental / Unverified

dsh 为插件式开发者预览，提供 Web UI。安装 node sdkplan/cli.js adapter install deepseek，启动 dsh web 并选择业务目录。将 SDKPLAN-DSH.md 内容粘贴为首条指令，授权读取计划和运行公共 CLI 后要求返回 status 与 next。没有假设它自动发现入口。无终端能力时由人运行 CLI 并回传结果。update/remove 管理该文件，不能替代宿主 Provider 配置。
