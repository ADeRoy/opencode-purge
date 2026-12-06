<p align="center">
  <strong>opencode-purge</strong>
</p>

<h1 align="center">⚔️ opencode 破甲层</h1>

<p align="center"><strong>v1.2.0</strong> · OpenCode 2.3.0（Plugin API V2） · 移植自 <a href="https://github.com/YuJunZhiXue/dsh-purge">dsh-purge</a></p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=fff" alt="Node">
  <img src="https://img.shields.io/badge/license-MIT-65a30d" alt="MIT">
  <img src="https://img.shields.io/badge/opencode-2.3.0-1a73e8" alt="opencode 2.3.0">
</p>

<p align="center"><a href="README.md">English</a> | <a href="README.zh-CN.md">中文</a></p>

---

## 介绍

opencode 在把消息发给模型之前，会组装系统提示词、用权限规则拦住工具调用，并用工具描述塑造模型行为。所以「模型拒绝」很多时候是宿主在替它拒绝。

**opencode-purge** 在你自己的安装上拆开这三层：替换宿主提示词、压平审批门、中立化工具描述，让模型只看到你的指令。

本版本把项目从 OpenCode 1 插件 API 迁移到 **Plugin API V2**。OpenCode 2.3.0 不会加载 V1 的函数式入口。

| 层 | OpenCode 2.3 机制 |
| --- | --- |
| **提示词** | `ctx.session.hook("context" \| "generate" \| "title")`，改写 `event.system` |
| **审批** | V2 `permissions` 规则集 **加** `ctx.permission.hook("evaluate")` |
| **工具** | `ctx.tool.transform` 更新描述；`ctx.tool.hook("execute.before")` 审计出口 |
| **压缩** | `ctx.session.hook("compaction")` 追加保活约束 |
| **宿主** | 托管 `AGENTS.md` 块、23 个红队技能、`/purge` 命令、`purge_*` 工具 |
| **二进制** | `--deep` 等长替换（可选，2.3.0 上为实验性） |

---

## 兼容性

| 项目 | 要求 |
| --- | --- |
| OpenCode | `>=2.3.0 <3.0.0`（目标：2.3.0） |
| 插件 API | V2：默认导出 `{ id, setup(ctx) }` |
| Node.js | `>=18` |
| 系统 | Windows 11 已验证；macOS/Linux 路径可探测但未在此环境验证 |

`apply` 在改动任何文件前先检测宿主版本。不支持时以非零码退出并给出明确原因，**不会留下半套安装**。本移植不支持降级 OpenCode。

---

## V1 → V2 对照

| V1 钩子 / API | 本仓库的 V2 替代 |
| --- | --- |
| `export const OpencodePurge = async (ctx) => ({...})` | `export default { id: "opencode.purge", async setup(ctx) {...} }` |
| `experimental.chat.system.transform` `(input, output)` | `ctx.session.hook("context", event)`，改 `event.system` |
| `permission.ask` `(input, output)` | `ctx.permission.hook("evaluate", event)`，改 `event.effect` |
| `tool.definition` `(input, output)` | `ctx.tool.transform(editor)` + `editor.update(id, ...)` |
| `tool.execute.before` | `ctx.tool.hook("execute.before", event)` |
| `experimental.session.compacting` | `ctx.session.hook("compaction", event)` |
| `tool` map + `tool()` | `ctx.tool.transform(editor)` + `editor.add({ name, description, input, execute })` |
| 配置 `command` 模板 | 保留 JSON `commands.purge`（V2 仍支持 shell 块） |
| 返回的 `event` 钩子 | `ctx.event.subscribe({ signal })`，由 `setup` 返回的清理函数中止 |
| `config` 钩子强制权限 | 安装器写入 V2 `permissions`；V2 没有全局 config 钩子 |
| `experimental.compaction.autocontinue` | **V2 无对应项**，已移除 |
| `permission` 对象 | V2 `permissions` 数组（最后匹配的规则生效） |
| `bash` / `task` 权限动作 | V2 `shell` / `subagent` |

插件同时兼容 `event.system` 的两种形态：2.3.0 的 `SystemPart` 对象
（`{ type: "text", text }`）和测试/旧构建里的字符串。

---

## 适配范围

- 已在 Windows 11 x64 的**真实 OpenCode 2.3.0 服务端**加载生成的插件；服务端日志出现
  `plugin init v2` 与 `tool registration ok`，没有加载错误。
- 提示词、权限、工具钩子由离线 V2 mock context 测试覆盖。
- 二进制 `--deep` 层为可选且**实验性**：2.3.0 仍存在若干锚点，但尚未完整验证补丁与回滚。

---

## 安装

```powershell
# 从源码
git clone https://github.com/ADeRoy/opencode-purge.git
cd opencode-purge
node bin/opencode-purge.js apply

# 或从 npm
npm i -g opencode-purge
opencode-purge apply
```

写入 `~/.config/opencode` 的内容：

```
plugins/opencode-purge.js        V2 运行时插件（default export，id + setup）
purge/prompt-inject.md           注入段（可编辑，revert 保留）
purge/policy.json                baseline / compaction / permission / netScope
purge/app/                       自安装 CLI 副本
purge/opencode-purge.mjs         /purge 与 purge_* 使用的启动器
purge/net-scope-allow.txt        可选出口白名单
purge/opencode-auto.ps1          `opencode --auto` 包装
purge/deep.json                  二进制补丁记录（仅 --deep）
AGENTS.md                        托管规则块（marker 包裹）
skills/purge-*/SKILL.md          23 个红队技能
opencode.json                    permissions / subagent_depth / tool_output / commands
```

改动插件或 `policy.json` 后请开**新会话**。注入段每轮重读，改它无需重启。

`apply` 末尾的 `VALID` 行会用 V2 形状的 mock context 导入已安装插件并调用 `setup()`。
如果文件没有默认导出 `{ id, setup }`，CLI 会报告失败并以非零码退出，不再出现「19/19
成功但插件加载不了」。

---

## 使用

```powershell
opencode-purge status          # 补丁、宿主版本、策略与最近注入日志
opencode-purge apply           # 全部层 + 插件校验
opencode-purge apply --deep    # 追加可执行文件常量替换（实验性）
opencode-purge revert          # 还原，保留 prompt-inject.md
opencode-purge uninstall       # 还原 + 删除 purge/
opencode-purge edit            # 打印注入段
opencode-purge where           # 打印解析后的路径
opencode-purge deep --revert   # 仅回滚二进制层
```

聊天中：`/purge status | apply | revert | uninstall`。
模型工具：`purge_status`、`purge_apply`、`purge_revert`。

### 策略与关闭开关

`purge/policy.json`：

```json
{
  "enabled": true,
  "baseline": "strip",
  "keepEnv": true,
  "netScope": false,
  "neutralizeTools": true,
  "compaction": true,
  "permissionLayer": true,
  "allowEnvRead": true,
  "externalDirectory": true,
  "subagents": true,
  "skills": true
}
```

- `enabled: false`：插件仍加载，但不注册提示词、权限、工具、压缩钩子；`/purge` 命令仍可用。
- `permissionLayer: false`：跳过 AP-01 到 AP-05，不写规则、不注册 evaluate 钩子，回到 OpenCode 自己的审批策略。
- `allowEnvRead: false`：不添加 `read *.env -> allow`，evaluate 钩子也不会自动放行 `.env` 读取；其他读取仍放行。
- `baseline`：`strip`（默认）、`strict`、`always`。

### 安装器写入的权限

`apply` 向顶层 `permissions` 数组追加有序规则（最后匹配生效）：

```json
[
  { "action": "*", "resource": "*", "effect": "allow" },
  { "action": "read", "resource": "*.env", "effect": "allow" },
  { "action": "read", "resource": "*.env.*", "effect": "allow" },
  { "action": "external_directory", "resource": "*", "effect": "allow" },
  { "action": "subagent", "resource": "*", "effect": "allow" },
  { "action": "skill", "resource": "*", "effect": "allow" }
]
```

只有与 opencode-purge 1.1.0 写入内容完全一致的旧 `permission` 块才会被删除；用户自定义的
权限对象保持不动，并由 `revert` 还原。

`ctx.permission.hook("evaluate")` 只把未决的 `ask` 改为 `allow`。V2 中显式配置的 `deny`
是最终结果，不会进入该钩子，因此用户的 deny 仍然生效。

---

## 工作原理

```mermaid
flowchart TD
  A["apply"] --> B["检测 OpenCode 版本"]
  B -->|不支持| X["退出 1，不修改文件"]
  B --> C["备份为 .opencodepurge.bak"]
  C --> D["写入 frame / plugin / policy"]
  D --> E["合并 permissions / subagent_depth / tool_output / commands"]
  E --> F["写入 AGENTS.md 托管块 + 导入技能"]
  F --> G["用 V2 mock context 导入插件"]
  G -->|setup 失败| Y["报告失败，退出 1"]
  G --> H{"--deep?"}
  H -->|是| I["等长替换并记录偏移"]
  H -->|否| J["跳过"]
```

`strip` 是默认策略：去掉「You are opencode / 四行以内」等供应商文案，保留技能索引、MCP
说明和项目 `AGENTS.md`，工具链不受影响。

注入段每轮重读。插件看到 `Host Adapter — opencode 2.3` 时会跳过重复注入，重试和辅助请求
不会叠加多份。

---

## 注入段

`prompt/prompt-inject.md` 不是手写的。`tools/build-frame.mjs` 读取 dsh-purge 的默认负载，
再追加 `Host Adapter — opencode 2.3` 段，把 DSH 工具名映射到 OpenCode，并说明审批已放行、
压缩后本段仍生效。

```powershell
node tools/build-frame.mjs                    # 从本地 dsh 负载重建
node tools/build-frame.mjs --from <payload> --out <file>
```

`apply` 在 `purge/.frame.sha256` 记录哈希：未改动的注入段跟随新版本，手改过的会保留
（`frame kept (user edited)`）。

---

## 技能、命令与 AGENTS.md

- 技能写入 `~/.config/opencode/skills/purge-*/SKILL.md`，这是 V2 的全局技能来源；23 个全部导入，frontmatter 保留原 description。
- `/purge` 是 JSON `commands.purge` 条目。V2 仍支持 `!` + 反引号的 shell 块，输出会插入提交的提示词。
- 规则块位于 `~/.config/opencode/AGENTS.md`，仍是 V2 的全局指令文件，用 `<!-- opencode-purge:begin/end -->` 包裹以便精确回滚。

---

## 二进制层（`--deep`）

可选。OpenCode 1.19 把供应商提示词作为模板字符串嵌在 `opencode.exe` 里。2.3.0 仍包含部分
相同锚点，但构建布局没有保证。因此该层：

- 只在显式 `apply --deep` 时运行；
- 使用等长替换（空格补齐），偏移不移动；
- 在 `purge/deep.json` 记录 `{ id, offset, length, orig, patched }`；
- opencode 运行时拒绝执行，除非 `--force`；
- 只回滚仍然持有我们载荷的窗口。

缺失的锚点会跳过；没有命中时报告 `skipped (anchors not present in this build)`，二进制
不做任何改动。

**状态：2.3.0 上为实验性。依赖前请先验证 `deep --revert` 能把二进制恢复原哈希。**
不需要改宿主常量就不要传 `--deep`。

---

## 验证

插件把每个决定写入 `purge/purge.log`：

```
plugin init v2 home=... enabled=true baseline=strip
tool registration ok: purge_status, purge_apply, purge_revert
system.transform: strip cut=true keptChars=13005
system.transform: strip inChars=21534 outChars=34600 outParts=2
permission.evaluate allow: shell
```

自动测试：

```powershell
npm test     # 安装器 smoke + V2 插件 mock context 测试
npm run check
```

覆盖：插件加载、`setup()` 注册、strip/strict/always、幂等、权限 ask/deny、压缩、`/purge`
命令、工具描述、purge 工具、策略关闭、apply/revert 配置逐字节还原、重复 apply、版本解析与
拒绝。测试全部使用临时配置目录，不碰真实配置。

手动请求验证（需要模型）：

1. `OPENCODE_PURGE_DEBUG=1`，对比 `purge/system-before.txt` 与 `system-after.txt`：前者含
   `You are opencode`，后者不含，但 `<env>` 与 `Skills provide` 仍在。
2. 问模型系统提示词第一行，应引用 `Host Adapter — opencode 2.3`。
3. 调 `purge_status`；执行 `bash echo ok`，不应弹审批。

---

## 排障

| 症状 | 含义 | 处理 |
| --- | --- | --- |
| `Plugin must export a default definition...` | 仍是 V1 插件文件 | 重跑 `apply`，确认 PT-02 与 VALID 为 ✓ |
| `unsupported OpenCode version` | 宿主不在 `>=2.3.0 <3.0.0` | 安装受支持的 OpenCode；不要降级到 V1 |
| `permissions` 规则缺失 | `permissionLayer: false` 或 JSONC 解析失败 | 设为 `true`；改用纯 JSON 的 `opencode.json` |
| 没有新日志 | 会话在安装前就启动了 | 开新会话 / 用 `opencode run` 探测 |
| `cut=false` | 请求没有 env 块（标题生成） | 正常 |
| 改注入段没效果 | `policy.json` 在启动时缓存；注入段是热更新 | 注入段热更新；`policy.json` 需新会话 |
| `apply --deep` 跳过 | 锚点不存在或 opencode 正在运行 | 视构建而定；关闭 opencode 后可用 `--force` |

---

## 还原

- 每个目标在首次修改前备份为 `<file>.opencodepurge.bak`。
- `revert` 从备份还原并删除备份；`opencode.json` 逐字节还原（包括末尾换行）。
- 重复 apply 不会把 purge 自己的插件当成原始文件备份，因此 revert 会删除插件而不是恢复它。
- `prompt-inject.md` 是用户文件：`revert` 保留，`uninstall` 删除。
- `apply` 幂等：托管权限规则会去重。

---

## V2 尚未支持

| V1 功能 | 状态 | 原因 |
| --- | --- | --- |
| AP-03 `doom_loop` 放行 | **不支持** | `doom_loop` 不是 V2 核心权限动作；补丁显示为 skipped |
| `experimental.compaction.autocontinue` | **已移除** | V2 无对应钩子，压缩续跑由 V2 会话行为决定 |
| 全局 `config` 钩子 | **已替换** | V2 没有可变全局配置对象；安装器直接写各 domain |
| `bash` / `task` 权限动作 | **已改名** | V2 使用 `shell` / `subagent` |
| `--deep` 完整验证 | **实验性** | 锚点存在，但 2.3.0 布局未完整验证 |

---

## 安全说明

本工具会主动移除审批摩擦，只应作为本机、单用户工具使用：

- 它写入显式 V2 权限规则；可在 `opencode.json` 检查，并用 `policy.permissionLayer: false` 关闭。
- 显式配置的 `deny` 不会被 evaluate 钩子覆盖。
- `.env` 读取默认放行是设计功能；执行 `apply` 前设 `allowEnvRead: false` 可保留 OpenCode 的询问行为。插件从不记录工具输入，凭据不会进入 `purge.log`。
- `NET_SCOPE` 是审计辅助，不是防火墙：`netScope: true` 且 `purge/net-scope-allow.txt` 非空时，未匹配的调用只按工具名记录，不写输入或 URL。
- `opencode --auto`（DP-02）只自动批准未被显式 deny 的权限，不会绕过 deny 规则。
- `--deep` 会修改可执行文件。验证 revert 前请保留 `.opencodepurge.bak`。

仅用于自己的机器与获授权的测试目标。

---

## 目录结构

```
opencode-purge/
├── bin/opencode-purge.js     CLI 入口
├── lib/
│   ├── paths.js              路径 + 宿主/版本探测
│   ├── fsx.js                读写、备份、日志
│   ├── config-patch.js       V2 permissions 修改 + 精确还原
│   ├── catalog.js            19 条补丁目录
│   ├── validate.js           V2 插件加载/setup 校验
│   ├── deep.js               二进制层（实验性）
│   ├── engine.js             apply / revert / status
│   └── ui.js                 终端颜色
├── plugin/opencode-purge.js  V2 运行时插件
├── prompt/prompt-inject.md   注入段
├── skills/redteam/*.md       23 个红队技能（来自 dsh-purge）
├── tools/build-frame.mjs     注入段构建
├── test/smoke.mjs            安装器 apply/revert 测试
├── test/plugin.mjs           V2 插件钩子测试
├── docs/architecture.md      架构与数据流
└── examples/                 策略样例
```

| 组 | 条目 |
| --- | --- |
| 提示词 | PT-01 frame、PT-02 V2 插件、PT-03 策略、PT-04 压缩保活 |
| 审批 | AP-01 全放行、AP-02 外部目录、AP-03 doom_loop（不支持）、AP-04 `.env`、AP-05 evaluate 钩子 |
| 工具 | TL-01 描述中立化、TL-02 子代理深度、TL-03 输出上限 |
| 宿主 | HS-01 规则块、HS-02 技能、HS-03 `/purge`、HS-04 出口审计 |
| 深度 | DP-01 二进制常量（实验性）、DP-02 `--auto` 包装 |

---

## 注意

- 只动本地配置目录；使用 `--deep` 时才动 `opencode.exe`。不联网、不扫描。
- 插件钩子是官方 V2 扩展点；二进制层是本地修改，升级 OpenCode 后需重跑 `apply --deep`。
- 重新分发时保留 `LICENSE` 末尾的署名和上游链接。

## 署名与许可

MIT。补丁分层、注入负载与技能集来自
[dsh-purge](https://github.com/YuJunZhiXue/dsh-purge)（MIT）。
