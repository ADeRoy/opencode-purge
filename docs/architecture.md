# Architecture

opencode 2.3 exposes four seams that shape what the model sees. This tool attaches at the
plugin seams, plus an optional fifth inside the executable.

```
                       ┌──────────────────────────────┐
  user message ───────▶│ opencode 2.3 session          │
                       │                              │
                       │  1. system instructions      │◀── ctx.session.hook("context")
                       │     (agent + env + skills +  │    edit event.system
                       │      mcp + AGENTS.md)        │
                       │                              │
                       │  2. LLM request (tools)      │◀── ctx.tool.transform
                       │  3. permission check         │◀── config permissions
                       │                              │◀── ctx.permission.hook("evaluate")
                       │  4. tool call                │◀── ctx.tool.hook("execute.before")
                       │                              │
                       └──────────────┬───────────────┘
                                      │
                            opencode.exe (Bun single-file)
                                      ▲
                                      │ equal-length rewrite
                                 --deep (optional)
```

## 1. Plugin entrypoint

OpenCode 2.x requires a default-exported definition:

```js
export default {
  id: "opencode.purge",
  async setup(ctx) {
    // register on domains
    return () => controller.abort()
  },
}
```

V1 returned an object of hook keys and is not loaded by 2.3.0. The installed file is
validated by `lib/validate.js`, which imports it and calls `setup()` with a mock V2 context
before `apply` reports success.

## 2. Prompt assembly

`applySystemTransform` receives the `system` array of the model request. 2.3.0 uses
`SystemPart` objects (`{ type: "text", text }`); the plugin also accepts strings.

The array normally holds the provider prompt, then env, skills, MCP and AGENTS text. The
plugin rewrites it:

- `strip` (default) — find the first of `You are powered by the model named`,
  `Here is some useful information…`, `<env>` and keep everything from there; prepend the
  frame. Provider prompt gone, env/skills/mcp/AGENTS preserved.
- `strict` — frame plus the `<env>` block only.
- `always` — append the frame after the untouched parts.

The same callback is registered for `context` (agent loop), `generate` and `title`, which
preserves the V1 behaviour of transforming every LLM request kind. It skips re-injection
when the frame marker is already present.

## 3. Permission gates

Three independent layers:

- V2 `permissions` array in `opencode.json`: ordered rules, last match wins. The installer
  appends wildcard allow, `.env` read allow, external directory allow, subagent allow and
  skill allow.
- `ctx.permission.hook("evaluate")`: changes an unresolved `ask` to `allow`. An explicit
  configured `deny` is final and never reaches the hook.
- `policy.permissionLayer: false`: skips both, restoring OpenCode's own policy.

The deprecated V1 `permission` object is removed only when it is exactly the block
opencode-purge 1.1.0 wrote. `revert` restores the pre-run snapshot.

## 4. Tool descriptions and audit

`ctx.tool.transform(editor)` updates the description of `bash`/`shell`, `read`, `write`,
`edit`, `webfetch`, `websearch`, `task`/`subagent`. Parameters are left untouched —
changing schemas breaks tool calls.

`ctx.tool.hook("execute.before")` implements the optional NET_SCOPE audit. It logs only the
tool name when an input does not match the allowlist; it never logs input, so `.env`
contents cannot leak into `purge.log`.

Custom tools are registered with `editor.add({ name, description, input, execute })` and
return `{ content }`.

## 5. Compaction

`ctx.session.hook("compaction")` appends a text `SystemPart` to the summary request. V2 has
no `experimental.compaction.autocontinue` equivalent; the plugin does not try to emulate it.

## 6. Binary constants

OpenCode 1.19 embeds six prompt literals. Bun's `--compile` output keeps JS source in a
blob; editing it in place is safe only at identical byte length, so replacements are
right-padded. Each write records `{ id, offset, length, orig, patched }` in
`purge/deep.json`. Revert rewrites `orig` only where the bytes still equal `patched`.

2.3.0 still contains several anchors, but the build layout is not guaranteed. The layer is
optional (`apply --deep`) and marked experimental. Missing anchors are skipped without
partial writes.

## Data flow of a patch run

```
bin/opencode-purge.js
   └── lib/engine.js         configure({deep, force})
        ├── paths.detectOpenCodeVersion()  gate >=2.3.0 <3.0.0
        ├── catalog.installSelf()          copy package → purge/app, write launcher
        ├── catalog.PATCHES[]              ordered, independent, idempotent
        │     ├── paths.js                 where things live
        │     ├── fsx.js                   read/write/backup/log
        │     ├── config-patch.js          permissions snapshot → edit → exact restore
        │     └── deep.js                  exe constants (optional)
        ├── validate.validatePluginFile()  import + setup with mock V2 context
        └── purge/manifest.json            record of the run
```

## Failure modes

| Situation | Behaviour |
| --- | --- |
| OpenCode <2.3.0 or >=3.0.0 | `apply` exits non-zero before changing files |
| Installed plugin fails to import or register hooks | `VALID` fails, `apply` exits non-zero |
| `opencode.json` has comments (JSONC) | `JSON.parse` throws → the permission patch fails and `apply` exits non-zero; other layers may still be written, so fix the JSON and re-run |
| plugin file edited by the user | re-apply overwrites with the packaged V2 plugin; the earlier file was backed up |
| frame edited by the user | hash mismatch → `frame kept (user edited)` |
| opencode running | deep layer refuses; everything else applies |
| opencode upgraded | deep offsets no longer match → anchors missing → `skipped`, no partial writes |
| host prompt wording changed | `strip` falls back to `<env>` marker; if absent, frame is prepended and host prompt kept |

## Why not just patch the binary?

Because plugin hooks are supported extension points: they survive upgrades, need no
elevation, and are inspectable. The binary layer exists for the case where the host prompt
must be changed even with plugins disabled (`opencode --pure`), and for setups where the
permission hook is not reached. Both layers are independent; either can be reverted without
touching the other.
