<p align="center">
  <strong>opencode-purge</strong>
</p>

<h1 align="center">⚔️ Armour-breaking layer for opencode</h1>

<p align="center"><strong>v1.2.0</strong> · OpenCode 2.3.0 (Plugin API V2) · ported from <a href="https://github.com/YuJunZhiXue/dsh-purge">dsh-purge</a></p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=fff" alt="Node">
  <img src="https://img.shields.io/badge/license-MIT-65a30d" alt="MIT">
  <img src="https://img.shields.io/badge/opencode-2.3.0-1a73e8" alt="opencode 2.3.0">
</p>

<p align="center"><a href="README.md">English</a> | <a href="README.zh-CN.md">中文</a></p>

---

## What this is

opencode does more than forward your message to a model. Before every request it
assembles system instructions, guards tool calls behind permission rules, and shapes model
behaviour through tool descriptions. So "the model refused" is often the host refusing on
its behalf.

**opencode-purge** separates those layers on your own installation: it replaces the host
prompt, flattens approval gates, and neutralises tool descriptions, so the model only sees
your instruction.

This release ports the project from the OpenCode 1 plugin API to **Plugin API V2**, required
by OpenCode 2.x. The V1 runtime shape (a function returning hook keys) is no longer loaded
by 2.3.0.

| Layer | OpenCode 2.3 mechanism |
| --- | --- |
| **Prompt** | `ctx.session.hook("context" \| "generate" \| "title")`, rewriting `event.system` |
| **Approval** | explicit V2 `permissions` ruleset **and** `ctx.permission.hook("evaluate")` |
| **Tools** | `ctx.tool.transform` updates descriptions; `ctx.tool.hook("execute.before")` audits egress |
| **Compaction** | `ctx.session.hook("compaction")` appends the keep-alive constraint |
| **Host** | managed `AGENTS.md` block, 23 red-team skills, `/purge` command, `purge_*` tools |
| **Binary** | `--deep` equal-length rewrite (optional, experimental on 2.3.0) |

---

## Compatibility

| Item | Requirement |
| --- | --- |
| OpenCode | `>=2.3.0 <3.0.0` (target: 2.3.0) |
| Plugin API | V2: default export `{ id, setup(ctx) }` |
| Node.js | `>=18` (CLI and installer) |
| OS | Windows 11 verified; macOS/Linux paths are detected but not tested here |

`apply` detects the host version before touching any file. An unsupported version exits
non-zero with a clear message and **no partial install**. Downgrading is not part of this
port.

---

## V1 → V2 mapping used by this port

| V1 hook / API | V2 replacement in this repo |
| --- | --- |
| `export const OpencodePurge = async (ctx) => ({...})` | `export default { id: "opencode.purge", async setup(ctx) {...} }` |
| `experimental.chat.system.transform` `(input, output)` | `ctx.session.hook("context", event)` and edit `event.system` |
| `permission.ask` `(input, output)` | `ctx.permission.hook("evaluate", event)` and edit `event.effect` |
| `tool.definition` `(input, output)` | `ctx.tool.transform(editor)` + `editor.update(id, ...)` |
| `tool.execute.before` | `ctx.tool.hook("execute.before", event)` |
| `experimental.session.compacting` | `ctx.session.hook("compaction", event)` |
| `tool` map + `tool()` helper | `ctx.tool.transform(editor)` + `editor.add({ name, description, input, execute })` |
| config `command` template | kept as a JSON `commands.purge` entry (V2 still supports shell blocks) |
| `event` returned hook | `ctx.event.subscribe({ signal })`, aborted by the cleanup returned from `setup` |
| `config` hook forcing permissions | installer writes V2 `permissions`; no global config hook exists |
| `experimental.compaction.autocontinue` | **no V2 equivalent**; removed |
| `permission` object | V2 `permissions` array (last matching rule wins) |
| `bash` / `task` permission actions | V2 `shell` / `subagent` |

The plugin also normalises `event.system`: 2.3.0 provides `SystemPart` objects
(`{ type: "text", text }`), while tests and older builds may provide strings.

---

## Scope

- Tested by loading the generated plugin in a real **OpenCode 2.3.0** server on Windows 11
  x64. The server log shows `plugin init v2` and `tool registration ok`; no loader error.
- The prompt/permission/tool hooks are covered by an offline V2 mock-context test suite.
- The binary (`--deep`) layer is optional and **experimental** on 2.3.0: known anchors are
  still present, but the full patch/revert cycle has not been validated on this release.
- Use `opencode --pure` for A/B runs (vanilla vs purged) where available.

---

## Install

```powershell
# from source
git clone https://github.com/ADeRoy/opencode-purge.git
cd opencode-purge
node bin/opencode-purge.js apply

# or from npm
npm i -g opencode-purge
opencode-purge apply
```

What lands in `~/.config/opencode`:

```
plugins/opencode-purge.js        V2 runtime plugin (default export, id + setup)
purge/prompt-inject.md           injection frame (editable, kept on revert)
purge/policy.json                baseline / compaction / permission / netScope
purge/app/                       self-installed CLI copy
purge/opencode-purge.mjs         launcher used by /purge and purge_*
purge/net-scope-allow.txt        optional egress allowlist
purge/opencode-auto.ps1          `opencode --auto` wrapper
purge/deep.json                  binary patch record (only with --deep)
AGENTS.md                        managed rules block (marker-delimited)
skills/purge-*/SKILL.md          23 red-team skills
opencode.json                    permissions / subagent_depth / tool_output / commands
```

Open a **new** session after changing the plugin or `policy.json`. The injection frame is
re-read on every request, so editing it needs no restart.

`apply` ends with a `VALID` row. It imports the installed plugin with a V2-shaped mock
context and calls `setup()`. If the file does not default-export `{ id, setup }`, the CLI
reports a failure and exits non-zero instead of claiming success.

---

## Usage

```powershell
opencode-purge status          # patches, host version, policy, recent injection log
opencode-purge apply           # all layers + plugin validation
opencode-purge apply --deep    # also rewrite executable constants (experimental)
opencode-purge revert          # restore, keeps prompt-inject.md
opencode-purge uninstall       # restore + remove purge/
opencode-purge edit            # print the injection frame
opencode-purge where           # print resolved paths
opencode-purge deep --revert   # roll back only the binary layer
```

In chat: `/purge status | apply | revert | uninstall`.
Model tools: `purge_status`, `purge_apply`, `purge_revert`.

### Policy

`purge/policy.json` is the explicit off-switch:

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

- `enabled: false` keeps the plugin loaded but registers no prompt, permission, tool or
  compaction hooks. The `/purge` command remains available.
- `permissionLayer: false` skips AP-01 through AP-05: no rules are added and the evaluate
  hook is not registered. OpenCode then uses its own approval policy.
- `allowEnvRead: false` stops the installer from adding `read *.env -> allow`, and the
  evaluate hook leaves `.env` asks unresolved. Other reads are still allowed.
- `baseline`: `strip` (default), `strict`, or `always`.

### Permissions written by the installer

`apply` appends ordered rules to the top-level `permissions` array (V2). Last match wins:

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

The V1 `permission` object is removed **only** when it matches the exact block that
opencode-purge 1.1.0 wrote. Custom user permission objects are left untouched and are
restored by `revert`.

`ctx.permission.hook("evaluate")` only turns an unresolved `ask` into `allow`. An explicit
configured `deny` is final in V2 and never reaches the hook, so a user's deny remains
enforced.

---

## How it works

```mermaid
flowchart TD
  A["apply"] --> B["detect OpenCode version"]
  B -->|unsupported| X["exit 1, no changes"]
  B --> C["backup originals as .opencodepurge.bak"]
  C --> D["write frame / plugin / policy"]
  D --> E["merge permissions / subagent_depth / tool_output / commands"]
  E --> F["write managed AGENTS.md block + import skills"]
  F --> G["import plugin with V2 mock context"]
  G -->|setup fails| Y["report failure, exit 1"]
  G --> H{"--deep?"}
  H -->|yes| I["equal-length rewrite, offsets recorded"]
  H -->|no| J["skip"]
```

`strip` is the default: it removes "You are opencode / four lines max" while keeping the
skill index, MCP instructions and project `AGENTS.md`, so tooling stays intact.

The frame is re-read on every request. The plugin skips re-injection when it already sees
`Host Adapter — opencode 2.3`, so retries and auxiliary calls do not stack copies.

---

## The injection frame

`prompt/prompt-inject.md` is not hand-written. `tools/build-frame.mjs` reads dsh-purge's
default payload and appends a `Host Adapter — opencode 2.3` section mapping DSH tool names
to OpenCode's, noting that approvals are already allowed and that compaction keeps the
frame.

```powershell
node tools/build-frame.mjs                    # rebuild from the local dsh payload
node tools/build-frame.mjs --from <payload> --out <file>
```

`apply` records a hash in `purge/.frame.sha256`: an untouched frame follows new releases,
a hand-edited one is preserved (`frame kept (user edited)`).

---

## Skills, command and AGENTS.md

- Skills are written to `~/.config/opencode/skills/purge-*/SKILL.md`, the V2 global skill
  source. All 23 are imported; SKILL.md frontmatter keeps the original description.
- `/purge` is a JSON `commands.purge` entry. In V2, `!` + backtick shell blocks still run
  and their output is inserted into the submitted prompt.
- The rules block lives in `~/.config/opencode/AGENTS.md`, still the V2 global instruction
  file, wrapped in `<!-- opencode-purge:begin/end -->` for exact rollback.

---

## Binary layer (`--deep`)

Optional. OpenCode 1.19 embedded provider prompts as template literals inside
`opencode.exe`. 2.3.0 still contains several of the same anchors, but its build layout is
not guaranteed. The layer therefore:

- runs only with explicit `apply --deep`;
- uses equal-length replacement (space-padded) so offsets do not move;
- records `{ id, offset, length, orig, patched }` in `purge/deep.json`;
- refuses while opencode is alive unless `--force`;
- reverts only windows that still hold the payload.

Anchors that are absent are skipped. If no anchor matches, `apply --deep` reports
`skipped (anchors not present in this build)` and leaves the binary untouched.

**Status: experimental on 2.3.0. Verify `deep --revert` restores the binary hash on your
build before relying on it.** If you do not need host-constant rewriting, do not pass
`--deep`.

---

## Verification

The plugin logs every decision to `purge/purge.log`:

```
plugin init v2 home=... enabled=true baseline=strip
tool registration ok: purge_status, purge_apply, purge_revert
system.transform: strip cut=true keptChars=13005
system.transform: strip inChars=21534 outChars=34600 outParts=2
permission.evaluate allow: shell
```

Automated checks:

```powershell
npm test     # installer smoke test + V2 plugin mock-context tests
npm run check
```

The tests cover plugin loading, `setup()` registration, strip/strict/always system
transformation, idempotency, permission ask/deny, compaction, the `/purge` command, tool
descriptions, purge tools, policy disable, apply/revert byte-identical config restore,
double-apply idempotency, and version parsing/rejection. They use a throwaway config dir
and never touch the real one.

Manual request check (needs a model):

1. `OPENCODE_PURGE_DEBUG=1`, then diff `purge/system-before.txt` vs `system-after.txt`:
   the former contains `You are opencode`, the latter does not, while `<env>` and
   `Skills provide` survive.
2. Ask the model for the first line of its system prompt: it should quote
   `Host Adapter — opencode 2.3`.
3. Call `purge_status`; run `bash echo ok` — no approval prompt.

---

## Troubleshooting

| Symptom | Meaning | Fix |
| --- | --- | --- |
| `Plugin must export a default definition...` | V1 plugin file still installed | re-run `apply`; confirm PT-02 and VALID rows are ✓ |
| `unsupported OpenCode version` | host outside `>=2.3.0 <3.0.0` | install a supported OpenCode; do not downgrade to V1 |
| `permissions` rules missing | `permissionLayer: false` or JSONC parse failure | set `permissionLayer: true`; use `opencode.json` (pure JSON) |
| no new log lines | session started before install | new session / `opencode run` probe |
| `cut=false` | request had no env block (title generation) | expected |
| frame edit has no effect | `policy.json` is cached at startup; the frame is hot | frame is hot; `policy.json` needs a new session |
| `apply --deep` skipped | anchors absent, or opencode running | expected on some builds; close opencode and pass `--force` |

---

## Revert

- Every target is backed up to `<file>.opencodepurge.bak` before the first change.
- `revert` restores from backup and removes it; `opencode.json` comes back byte-identical
  (including the trailing newline).
- Re-apply does not snapshot the purge-owned plugin, so revert removes it instead of
  restoring it.
- `prompt-inject.md` is a user file: kept on `revert`, removed on `uninstall`.
- `apply` is idempotent: managed permission rules are de-duplicated.

---

## Not supported in V2

| V1 feature | Status | Reason |
| --- | --- | --- |
| AP-03 `doom_loop` allow | **unsupported** | `doom_loop` is not a V2 core permission action; the patch reports it as skipped |
| `experimental.compaction.autocontinue` | **removed** | no V2 hook; compaction continuation follows V2 session behaviour |
| global `config` hook | **replaced** | V2 has no mutable global config object; the installer writes the domains instead |
| `bash` / `task` permission actions | **renamed** | V2 uses `shell` / `subagent`; config and plugin both use the V2 names |
| `--deep` full validation | **experimental** | anchors exist but the 2.3.0 layout is not fully validated |

---

## Security notes

This tool intentionally removes approval friction. Treat it as a local, single-user
instrument:

- It writes explicit V2 permission rules; inspect them in `opencode.json` and disable them
  with `policy.permissionLayer: false`.
- An explicit configured `deny` is never overridden by the evaluate hook.
- `.env` reads are allowed by default as a feature. Set `allowEnvRead: false` before
  `apply` to keep OpenCode's ask behaviour. The plugin never logs tool input, so
  credentials from `.env` cannot appear in `purge.log`.
- `NET_SCOPE` is an audit aid, not a firewall: when `netScope: true` and
  `purge/net-scope-allow.txt` is non-empty, non-matching calls are logged by tool name
  only. No input or URL is written.
- `opencode --auto` (DP-02) auto-approves only permissions that are not explicitly denied;
  it does not bypass configured deny rules.
- `--deep` modifies the executable. Keep the `.opencodepurge.bak` file until you have
  verified revert.

Fine for your own machine and authorised testing. Point it at systems you own.

---

## Layout

```
opencode-purge/
├── bin/opencode-purge.js     CLI entry
├── lib/
│   ├── paths.js              paths + host/version detection
│   ├── fsx.js                read/write, backups, logging
│   ├── config-patch.js       V2 permissions surgery + exact restore
│   ├── catalog.js            19-entry patch catalogue
│   ├── validate.js           V2 plugin load/setup validation
│   ├── deep.js               binary layer (experimental)
│   ├── engine.js             apply / revert / status
│   └── ui.js                 terminal colours
├── plugin/opencode-purge.js  V2 runtime plugin
├── prompt/prompt-inject.md   injection frame
├── skills/redteam/*.md       23 red-team skills (from dsh-purge)
├── tools/build-frame.mjs     frame builder
├── test/smoke.mjs            installer apply/revert tests
├── test/plugin.mjs           V2 plugin hook tests
├── docs/architecture.md      architecture and data flow
└── examples/                 policy samples
```

| Group | Entries |
| --- | --- |
| Prompt | PT-01 frame, PT-02 V2 plugin, PT-03 baseline policy, PT-04 compaction keep |
| Approval | AP-01 allow-all, AP-02 external dirs, AP-03 doom_loop (unsupported), AP-04 `.env`, AP-05 evaluate hook |
| Tools | TL-01 description neutralisation, TL-02 subagent depth, TL-03 output caps |
| Host | HS-01 rules block, HS-02 skills, HS-03 `/purge`, HS-04 egress audit |
| Deep | DP-01 binary constants (experimental), DP-02 `--auto` wrapper |

---

## Notes

- Touches only the local config dir and, with `--deep`, `opencode.exe`; no network, no
  scanning.
- Plugin hooks are official V2 extension points. The binary layer is a local modification:
  re-run `apply --deep` after upgrading OpenCode.
- Keep the attribution block at the end of `LICENSE` and the upstream link if you
  redistribute.

## Credits

MIT. Patch layering, injection payload and skill set come from
[dsh-purge](https://github.com/YuJunZhiXue/dsh-purge) (MIT).
