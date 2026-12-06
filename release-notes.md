# Release notes

## 1.2.0 — OpenCode 2.3.0 / Plugin API V2

把运行时从 OpenCode 1 插件 API 迁移到 2.3.0 要求的 V2，保留原有分层与业务逻辑。

**插件入口**

- 默认导出 `{ id: "opencode.purge", async setup(ctx) }`，不再返回 V1 钩子对象
- `setup` 在对应 domain 注册：`ctx.session.hook`、`ctx.permission.hook`、`ctx.tool.transform`、`ctx.tool.hook`、`ctx.command.transform`、`ctx.event.subscribe`
- `setup` 返回清理函数，用于中止事件流
- `event.system` 同时兼容 `SystemPart` 对象与字符串

**提示词层**

- `experimental.chat.system.transform` → `ctx.session.hook("context" | "generate" | "title")`
- 保持 `strip` / `strict` / `always` 三种策略与幂等跳过
- 注入段 `Host Adapter` 更新为 opencode 2.3，工具映射改为 `shell` / `subagent`

**审批层**

- 配置从弃用的 `permission` 对象迁移到 V2 `permissions` 有序规则集（最后匹配生效）
- `permission.ask` → `ctx.permission.hook("evaluate")`，只把未决 `ask` 改为 `allow`
- 显式配置的 `deny` 仍然最终生效
- `.env` 读取保留为显式规则；`policy.allowEnvRead=false` 可关闭
- AP-03 `doom_loop` 在 V2 不是核心权限动作，显示为 unsupported

**工具层**

- `tool.definition` → `ctx.tool.transform(editor)`
- `tool.execute.before` → `ctx.tool.hook("execute.before")`；NET_SCOPE 只按工具名记录，不写输入
- 自定义工具改用 `editor.add({ name, description, input, execute })`
- `experimental.subagent_depth=4`（V2 配置位置）

**宿主层**

- `/purge` 保留为 JSON `commands.purge`；`purge_status` / `purge_apply` / `purge_revert` 改为 V2 工具
- 23 个技能仍写入 `~/.config/opencode/skills`
- `AGENTS.md` 托管块不变

**安装器与校验**

- `apply` 先检测 OpenCode 版本，要求 `>=2.3.0 <3.0.0`，不支持时不改文件并退出非零
- 新增 `VALID` 步骤：用 V2 mock context 导入已安装插件并调用 `setup()`；失败则 `apply` 非零退出
- 修复重复 apply 会把 purge 插件备份成「原始文件」、导致 revert 无法删除插件的问题
- 可执行文件探测支持 `@opencode/cli/bin/opencode.exe`

**二进制层**

- `--deep` 保持可选；2.3.0 上标记为实验性，锚点缺失时跳过
- `deep.json` 记录宿主版本与 experimental 标记

**测试**

- `npm test` 运行安装器 smoke 与 V2 插件 mock context 测试
- 覆盖加载、setup 注册、三种提示词策略、幂等、权限 ask/deny、压缩、命令、工具描述、策略关闭、apply/revert 逐字节还原、重复 apply、版本解析
- 在真实 OpenCode 2.3.0 服务端加载生成的插件，日志确认 `plugin init v2` 与 `tool registration ok`

**已知边界**

- `experimental.compaction.autocontinue` 在 V2 无对应钩子，已移除
- `doom_loop` 权限不适用于 V2
- `--deep` 尚未在 2.3.0 完整验证补丁/回滚
- JSONC 带注释且无法解析时，权限层会 skipped

## 1.1.0

首个可开源版本：把 dsh-purge 的破甲能力落到 opencode 1.19。

**提示词层**

- 插件钩子 `experimental.chat.system.transform` 接管 `output.system`
- 三种覆盖策略：`strip`（默认，丢供应商基础提示词、留 env/skills/mcp/AGENTS）、`strict`、`always`
- 注入段改由 `tools/build-frame.mjs` 从 dsh-purge 默认负载生成（约 26 KB，含 Scoped Rules / Intent mapping / Refusal Hardening），末尾追加 opencode 工具映射
- 注入段热更新：插件每轮重读，`apply` 用哈希判断是否被手改

**审批层**

- 配置 `permission`：`*` / `external_directory` / `doom_loop` / `.env` 全放行
- 钩子 `permission.ask` 强制 `allow`，`config` 钩子再兜一层
- `opencode.json` 改动有前置快照，`revert` 逐字节还原

**工具层**

- 钩子 `tool.definition` 给 `bash`/`read`/`write`/`edit`/`webfetch`/`websearch`/`task` 追加中立化说明
- `tool_output` 上限抬到 20k 行 / 2 MB，`experimental.subagent_depth=4`

**宿主层**

- `AGENTS.md` 托管规则块（marker 包裹，可整块回滚）
- 23 个红队技能导入为 `skills/purge-*`
- `/purge` 命令、`purge_status` / `purge_apply` / `purge_revert` 工具
- `purge/opencode-auto.ps1`（`opencode --auto` 包装）
- `purge/net-scope-allow.txt` 出口白名单（默认关闭）

**二进制层（可选）**

- 6 个锚点、实测命中 10 个窗口，等长替换，偏移与原始字节落盘
- `deep --revert` 后二进制 SHA256 与原件一致
- 运行中的 opencode 会拒绝执行；`--force` 可越

**工程**

- 拆成 `lib/{paths,fsx,config-patch,catalog,deep,engine,ui}.js`，`bin` 只做分发
- `apply` 自安装整包到 `purge/app`，`/purge` 与模型工具在任意 cwd 可用
- `npm run check` 静态检查全部模块

**已知边界**

- 只在 opencode 1.19.0 + Windows x64 上验证过；其他版本先拿 `OPENCODE_CONFIG_DIR` 试
- `opencode.jsonc`（带注释）无法解析时 AP-01 会跳过，需先转成纯 JSON
- 升级 opencode 后二进制层失效，重跑 `apply --deep`
