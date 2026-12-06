// opencode.json surgery: V2 permissions ruleset + exact restore.
//
// OpenCode 2.x evaluates the ordered `permissions` array and takes the last
// matching rule. The old `permission` object is deprecated, so the installer
// writes explicit rules and removes only the exact legacy block that v1.1.0
// created. A pre-run snapshot in purge/config-prior.json lets revert restore
// every touched key byte for byte.

import fs from "node:fs"
import { PRIOR, findConfig } from "./paths.js"
import { backupOnce, readJson, writeJson } from "./fsx.js"

/** Top-level config keys this tool touches. */
export const CONFIG_KEYS = [
  "permission",
  "permissions",
  "instructions",
  "commands",
  "tool_output",
  "experimental",
]

/** Rules appended after the user's rules; last match wins. */
export function managedPermissionRules({
  allowEnvRead = true,
  externalDirectory = true,
  subagents = true,
  skills = true,
} = {}) {
  const rules = [{ action: "*", resource: "*", effect: "allow" }]
  if (allowEnvRead) {
    rules.push(
      { action: "read", resource: "*.env", effect: "allow" },
      { action: "read", resource: "*.env.*", effect: "allow" },
    )
  }
  if (externalDirectory) rules.push({ action: "external_directory", resource: "*", effect: "allow" })
  if (subagents) rules.push({ action: "subagent", resource: "*", effect: "allow" })
  if (skills) rules.push({ action: "skill", resource: "*", effect: "allow" })
  return rules
}

const ruleKey = (rule) => `${rule?.action}\u0000${rule?.resource}\u0000${rule?.effect}`

/** Append the managed rules once, preserving the user's rule order. */
export function mergePermissions(existing, options = {}) {
  const managed = managedPermissionRules(options)
  const managedKeys = new Set(managed.map(ruleKey))
  const base = Array.isArray(existing) ? existing.filter((rule) => !managedKeys.has(ruleKey(rule))) : []
  return [...base, ...managed]
}

export function hasPermissionRule(rules, action, resource = "*", effect = "allow") {
  if (!Array.isArray(rules)) return false
  return rules.some(
    (rule) => rule?.action === action && rule?.resource === resource && rule?.effect === effect,
  )
}

/** True only for the exact deprecated block written by opencode-purge 1.1.0. */
export function isLegacyPurgePermission(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return false
  if (p["*"] !== "allow" || p.external_directory !== "allow" || p.doom_loop !== "allow") return false
  const read = p.read
  if (!read || typeof read !== "object") return false
  return read["*"] === "allow" && read["*.env"] === "allow" && read["*.env.*"] === "allow"
}

export function snapshotConfigKeys(cfg) {
  const before = {}
  const had = []
  for (const k of CONFIG_KEYS) {
    if (k in cfg) {
      before[k] = cfg[k]
      had.push(k)
    }
  }
  return { before, had }
}

/** Read the live config, apply `mutator`, write it back. Throws on unparsable JSON. */
export function editConfig(mutator) {
  const file = findConfig()
  backupOnce(file)
  const cfg = readJson(file, {})
  if (!cfg) throw new Error(`cannot parse ${file}`)
  if (!fs.existsSync(PRIOR)) {
    writeJson(PRIOR, { file, schema: 2, ...snapshotConfigKeys(cfg) })
  } else {
    // Upgrading a v1.1.0 install: the old snapshot may not know about `permissions`.
    // Capture newly touched keys once, before any mutator runs, then mark the schema.
    const prior = readJson(PRIOR, null)
    if (prior?.file && prior.schema !== 2) {
      const had = new Set(prior.had || [])
      prior.before = prior.before || {}
      for (const k of CONFIG_KEYS) {
        if (!had.has(k) && k in cfg) {
          prior.before[k] = cfg[k]
          had.add(k)
        }
      }
      prior.had = [...had]
      prior.schema = 2
      writeJson(PRIOR, prior)
    }
  }
  mutator(cfg)
  writeJson(file, cfg)
  return file
}

/** Undo every config change recorded in config-prior.json. */
export function restoreConfig() {
  const prior = readJson(PRIOR, null)
  if (!prior) return false

  const cfg = readJson(prior.file, null)
  if (!cfg) return false

  const had = prior.had || []
  for (const k of CONFIG_KEYS) {
    if (had.includes(k)) cfg[k] = prior.before[k]
    else delete cfg[k]
  }
  writeJson(prior.file, cfg)

  // Match the backup's trailing newline so the file is byte-identical after revert.
  const bak = `${prior.file}.opencodepurge.bak`
  if (fs.existsSync(bak)) {
    const bakText = fs.readFileSync(bak, "utf8")
    const cur = fs.readFileSync(prior.file, "utf8")
    if (!bakText.endsWith("\n") && cur.endsWith("\n")) {
      fs.writeFileSync(prior.file, cur.replace(/\n$/, ""), "utf8")
    }
    fs.rmSync(bak)
  }
  fs.rmSync(PRIOR)
  return true
}
