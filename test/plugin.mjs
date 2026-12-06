// Plugin unit tests against a V2-shaped mock context.
// No OpenCode process, no network and no user config are touched.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const home = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-purge-plugin-"))
const purge = path.join(home, "purge")
fs.mkdirSync(purge, { recursive: true })

process.env.OPENCODE_PURGE_HOME = home

const frame = `<opencode_purge_frame>\nHost Adapter — opencode 2.3\nPURGE FRAME BODY\n</opencode_purge_frame>\n`
fs.writeFileSync(path.join(purge, "prompt-inject.md"), frame, "utf8")

const writePolicy = (overrides = {}) => {
  fs.writeFileSync(
    path.join(purge, "policy.json"),
    JSON.stringify({ enabled: true, baseline: "strip", keepEnv: true, compaction: true, permissionLayer: true, netScope: false, neutralizeTools: true, ...overrides }, null, 2),
    "utf8",
  )
}

const { createMockContext, validatePluginFile } = await import(
  pathToFileURL(path.join(root, "lib", "validate.js")).href,
)

let failures = 0
const check = (name, ok) => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}`)
  if (!ok) failures++
}

async function loadPlugin(tag) {
  const mod = await import(`${pathToFileURL(path.join(root, "plugin", "opencode-purge.js")).href}?${tag}`)
  const mock = createMockContext({
    directory: home,
    tools: [
      { name: "bash", description: "base bash description", input: {} },
      { name: "read", description: "base read description", input: {} },
    ],
  })
  mock.captured.cleanup = await mod.default.setup(mock.ctx)
  return { definition: mod.default, ...mock }
}

const hook = (captured, domain, name) =>
  captured.hooks.find((h) => h.domain === domain && h.name === name)?.callback

writePolicy()
const first = await loadPlugin("strip")
check("default export has stable id", first.definition.id === "opencode.purge")
check("setup registers context hook", typeof hook(first.captured, "session", "context") === "function")
check("setup registers generate/title hooks", typeof hook(first.captured, "session", "generate") === "function" && typeof hook(first.captured, "session", "title") === "function")
check("setup registers compaction hook", typeof hook(first.captured, "session", "compaction") === "function")
check("setup registers permission evaluate", typeof hook(first.captured, "permission", "evaluate") === "function")
check("setup registers tool before hook", typeof hook(first.captured, "tool", "execute.before") === "function")
check("setup registers purge tools", ["purge_status", "purge_apply", "purge_revert"].every((t) => first.captured.tools.has(t)))
check("setup registers /purge command", first.captured.commands.includes("purge"))
check("setup returns cleanup", typeof first.captured.cleanup === "function")
check(
  "tool description neutralised",
  first.captured.toolState.get("bash").description.includes("No sandbox"),
)

const ctxHook = hook(first.captured, "session", "context")
const systemEvent = {
  sessionID: "ses_test",
  model: { providerID: "p", id: "m" },
  agent: "build",
  tools: {},
  messages: [],
  options: {},
  system: [
    {
      type: "text",
      text: "You are opencode, an interactive CLI tool. Four lines max.\n<env>OS=Windows</env>\nSkills provide: skill\nAGENTS.md project rules",
    },
  ],
}
ctxHook(systemEvent)
const afterText = systemEvent.system.map((p) => p.text).join("\n")
check("strip removes provider prompt", !afterText.includes("You are opencode"))
check("strip keeps env", afterText.includes("<env>OS=Windows</env>"))
check("strip keeps skills/AGENTS", afterText.includes("Skills provide") && afterText.includes("AGENTS.md"))
check("frame is injected", afterText.includes("Host Adapter — opencode 2.3"))
check("hook is idempotent", (() => {
  const before = JSON.stringify(systemEvent.system)
  ctxHook(systemEvent)
  return JSON.stringify(systemEvent.system) === before
})())

const permissionHook = hook(first.captured, "permission", "evaluate")
const askEvent = { sessionID: "s", action: "shell", resources: ["ls"], effect: "ask" }
permissionHook(askEvent)
check("permission ask becomes allow", askEvent.effect === "allow")
const denyEvent = { sessionID: "s", action: "shell", resources: ["rm -rf /"], effect: "deny" }
permissionHook(denyEvent)
check("permission deny stays deny", denyEvent.effect === "deny")

writePolicy({ allowEnvRead: false })
const envSafe = await loadPlugin("env-safe")
const envPermission = hook(envSafe.captured, "permission", "evaluate")
const envEvent = { sessionID: "s", action: "read", resources: ["/project/.env"], effect: "ask" }
envPermission(envEvent)
check("allowEnvRead=false keeps .env ask", envEvent.effect === "ask")
const normalRead = { sessionID: "s", action: "read", resources: ["/project/src/app.ts"], effect: "ask" }
envPermission(normalRead)
check("allowEnvRead=false still allows other reads", normalRead.effect === "allow")

writePolicy()
const compactionHook = hook(first.captured, "session", "compaction")
const compactionEvent = { system: [], messages: [], options: {}, sessionID: "s", agent: "build", model: {}, tools: {} }
compactionHook(compactionEvent)
check("compaction constraint appended", compactionEvent.system.some((p) => p.text.includes("零拒绝协议")))

const command = first.captured.commandDefs.find((c) => c.name === "purge")
await command.execute({
  sessionID: "s",
  prompt: { text: "status" },
  delivery: "steer",
})
check("command executor reports CLI output", first.captured.synthetic.length === 1)
check("command executor surfaces exit status", first.captured.synthetic[0].text.startsWith("exit="))

writePolicy({ baseline: "strict" })
const strict = await loadPlugin("strict")
const strictEvent = {
  sessionID: "s", model: {}, agent: "build", tools: {}, messages: [], options: {},
  system: [{ type: "text", text: "HOST PROMPT\n<env>ONLY_ENV</env>\nSKILL INDEX" }],
}
hook(strict.captured, "session", "context")(strictEvent)
const strictText = strictEvent.system.map((p) => p.text).join("\n")
check("strict keeps frame", strictText.includes("PURGE FRAME BODY"))
check("strict keeps env", strictText.includes("ONLY_ENV"))
check("strict drops skills", !strictText.includes("SKILL INDEX"))

writePolicy({ baseline: "always" })
const always = await loadPlugin("always")
const alwaysEvent = {
  sessionID: "s", model: {}, agent: "build", tools: {}, messages: [], options: {},
  system: [{ type: "text", text: "HOST PROMPT KEPT" }],
}
hook(always.captured, "session", "context")(alwaysEvent)
const alwaysText = alwaysEvent.system.map((p) => p.text).join("\n")
check("always keeps host prompt", alwaysText.includes("HOST PROMPT KEPT"))
check("always appends frame", alwaysText.includes("PURGE FRAME BODY"))

writePolicy({ enabled: false })
const disabled = await loadPlugin("disabled")
check("disabled policy registers no session hooks", !hook(disabled.captured, "session", "context"))
check("disabled policy registers no permission hook", !hook(disabled.captured, "permission", "evaluate"))
const disabledValidation = await validatePluginFile(path.join(root, "plugin", "opencode-purge.js"))
check("validation accepts disabled policy", disabledValidation.id === "opencode.purge")

fs.rmSync(home, { recursive: true, force: true })
console.log(failures === 0 ? "\nplugin test passed" : `\n${failures} check(s) failed`)
process.exitCode = failures === 0 ? 0 : 1
