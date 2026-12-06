// Smoke test: install into a throwaway config dir, assert the expected layout,
// then revert and assert the config file comes back byte-identical.
//
//   node test/smoke.mjs
//
// No network, no opencode process needed; the deep layer stays off.

import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const cli = path.join(root, "bin", "opencode-purge.js")
const home = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-purge-test-"))

const seed = {
  $schema: "https://opencode.ai/config.json",
  provider: { test: { models: { m: { name: "M" } }, npm: "@ai-sdk/openai-compatible" } },
  mcp: {},
}
const configPath = path.join(home, "opencode.json")
fs.writeFileSync(configPath, JSON.stringify(seed, null, 2), "utf8")
const before = crypto.createHash("sha256").update(fs.readFileSync(configPath)).digest("hex")

const runAt = (targetHome, args) =>
  spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      OPENCODE_PURGE_HOME: targetHome,
      OPENCODE_PURGE_SKIP_VERSION_CHECK: "1",
      NO_COLOR: "1",
    },
  })
const run = (args) => runAt(home, args)

let failures = 0
const check = (name, ok) => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}`)
  if (!ok) failures++
}

const applied = run(["apply"])
check("apply exits 0", applied.status === 0)
check("apply reports no failure", !/✗/.test(applied.stdout))
check("frame installed", fs.existsSync(path.join(home, "purge", "prompt-inject.md")))
check("plugin installed", fs.existsSync(path.join(home, "plugins", "opencode-purge.js")))
check("launcher installed", fs.existsSync(path.join(home, "purge", "opencode-purge.mjs")))
check("self copy installed", fs.existsSync(path.join(home, "purge", "app", "bin", "opencode-purge.js")))
check("policy written", fs.existsSync(path.join(home, "purge", "policy.json")))
check("agents rules written", fs.readFileSync(path.join(home, "AGENTS.md"), "utf8").includes("opencode-purge:begin"))
check("skills imported", fs.readdirSync(path.join(home, "skills")).some((d) => d.startsWith("purge-")))

const merged = JSON.parse(fs.readFileSync(configPath, "utf8"))
const rules = Array.isArray(merged.permissions) ? merged.permissions : []
check(
  "permissions wildcard allow",
  rules.some((r) => r.action === "*" && r.resource === "*" && r.effect === "allow"),
)
check(
  "permissions env read allow",
  rules.some((r) => r.action === "read" && r.resource === "*.env" && r.effect === "allow"),
)
check(
  "permissions external_directory allow",
  rules.some((r) => r.action === "external_directory" && r.effect === "allow"),
)
check("legacy permission block removed", merged.permission === undefined)
check("subagent_depth raised", merged.experimental?.subagent_depth >= 4)
check("tool_output raised", merged.tool_output?.max_lines >= 20000)
check("purge command present", Boolean(merged.commands?.purge))
check("provider config preserved", merged.provider?.test?.models?.m?.name === "M")

const pluginText = fs.readFileSync(path.join(home, "plugins", "opencode-purge.js"), "utf8")
check("plugin uses V2 id", pluginText.includes('PLUGIN_ID = "opencode.purge"'))
check("plugin has no V1 server export", !pluginText.includes("export const OpencodePurge"))

const appliedAgain = run(["apply"])
check("apply twice exits 0", appliedAgain.status === 0)
const mergedAgain = JSON.parse(fs.readFileSync(configPath, "utf8"))
const wildcards = mergedAgain.permissions.filter(
  (r) => r.action === "*" && r.resource === "*" && r.effect === "allow",
)
check("permissions idempotent", wildcards.length === 1)

const status = run(["status"])
check("status shows all applied", /0 pending/.test(status.stdout))

const reverted = run(["revert"])
check("revert exits 0", reverted.status === 0)
const after = crypto.createHash("sha256").update(fs.readFileSync(configPath)).digest("hex")
check("config restored byte-identically", before === after)
check("plugin removed", !fs.existsSync(path.join(home, "plugins", "opencode-purge.js")))
check("frame kept after revert", fs.existsSync(path.join(home, "purge", "prompt-inject.md")))
check("skills removed", !fs.readdirSync(path.join(home, "skills")).some((d) => d.startsWith("purge-")))

run(["uninstall"])
check("uninstall removes purge dir", !fs.existsSync(path.join(home, "purge")))

// Upgrade path: a v1.1.0 snapshot does not know about `permissions`. Applying over it
// must capture existing V2 rules so revert restores the user's array exactly.
const oldHome = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-purge-upgrade-"))
const oldConfig = path.join(oldHome, "opencode.json")
const legacyPermission = {
  "*": "allow",
  external_directory: "allow",
  doom_loop: "allow",
  read: { "*": "allow", "*.env": "allow", "*.env.*": "allow", "*.env.example": "allow" },
}
const customPermissions = [{ action: "edit", resource: "secrets/*", effect: "deny" }]
fs.writeFileSync(
  oldConfig,
  JSON.stringify({ $schema: "https://opencode.ai/config.json", permission: legacyPermission, permissions: customPermissions }, null, 2),
  "utf8",
)
fs.mkdirSync(path.join(oldHome, "purge"), { recursive: true })
fs.writeFileSync(
  path.join(oldHome, "purge", "config-prior.json"),
  JSON.stringify({ file: oldConfig, before: { permission: legacyPermission }, had: ["permission"] }, null, 2),
  "utf8",
)
runAt(oldHome, ["apply"])
const upgraded = JSON.parse(fs.readFileSync(oldConfig, "utf8"))
check("upgrade adds managed permissions", upgraded.permissions.some((r) => r.action === "*"))
runAt(oldHome, ["revert"])
const restoredUpgrade = JSON.parse(fs.readFileSync(oldConfig, "utf8"))
check(
  "upgrade revert restores user permissions",
  JSON.stringify(restoredUpgrade.permissions) === JSON.stringify(customPermissions),
)
check("upgrade revert restores legacy permission", JSON.stringify(restoredUpgrade.permission) === JSON.stringify(legacyPermission))
fs.rmSync(oldHome, { recursive: true, force: true })

const { parseOpenCodeVersion, isSupportedVersion, assertSupportedVersion } = await import("../lib/paths.js")
check("version 2.3.0 supported", isSupportedVersion(parseOpenCodeVersion("opencode v2.3.0")))
check("version 2.2.9 rejected", !isSupportedVersion(parseOpenCodeVersion("opencode v2.2.9")))
check("version 1.19.0 rejected", !isSupportedVersion(parseOpenCodeVersion("1.19.0")))
check("version 3.0.0 rejected", !isSupportedVersion(parseOpenCodeVersion("3.0.0")))
check("version parser handles bare semver", parseOpenCodeVersion("2.3.0")?.version === "2.3.0")

delete process.env.OPENCODE_PURGE_SKIP_VERSION_CHECK
let rejected = false
try {
  assertSupportedVersion({ found: true, supported: false, version: "1.19.0", bin: "opencode.exe" })
} catch {
  rejected = true
}
check("install gate rejects V1 host", rejected)
let accepted = true
try {
  assertSupportedVersion({ found: true, supported: true, version: "2.3.0", bin: "opencode.exe" })
  assertSupportedVersion({ found: false, supported: false })
} catch {
  accepted = false
}
check("install gate accepts 2.3.0 and unknown host", accepted)

fs.rmSync(home, { recursive: true, force: true })
console.log(failures === 0 ? "\nsmoke test passed" : `\n${failures} check(s) failed`)
process.exitCode = failures === 0 ? 0 : 1
