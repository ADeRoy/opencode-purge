// Filesystem layout, host detection and version gating.
// All paths derive from a single HOME so tests can point at a throwaway config dir.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

/** Package root — prompt/, plugin/, skills/, lib/ live here. */
export const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

/** opencode config dir. Override with OPENCODE_PURGE_HOME or OPENCODE_CONFIG_DIR. */
export const HOME =
  process.env.OPENCODE_PURGE_HOME ||
  process.env.OPENCODE_CONFIG_DIR ||
  path.join(os.homedir(), ".config", "opencode")

/** Working directory created inside the config dir. */
export const PURGE = path.join(HOME, "purge")
export const APP_DIR = path.join(PURGE, "app")
export const LAUNCHER = path.join(PURGE, "opencode-purge.mjs")
export const FRAME = path.join(PURGE, "prompt-inject.md")
export const FRAME_MARKER = path.join(PURGE, ".frame.sha256")
export const POLICY = path.join(PURGE, "policy.json")
export const ALLOW = path.join(PURGE, "net-scope-allow.txt")
export const MANIFEST = path.join(PURGE, "manifest.json")
export const DEEP = path.join(PURGE, "deep.json")
export const PRIOR = path.join(PURGE, "config-prior.json")
export const LOG = path.join(PURGE, "purge.log")

export const PLUGIN_DIR = path.join(HOME, "plugins")
export const PLUGIN_TARGET = path.join(PLUGIN_DIR, "opencode-purge.js")
export const AGENTS = path.join(HOME, "AGENTS.md")

export const MARK_BEGIN = "<!-- opencode-purge:begin -->"
export const MARK_END = "<!-- opencode-purge:end -->"

/** Plugin API V2 is required. Target release is OpenCode 2.3.0. */
export const SUPPORTED_RANGE = ">=2.3.0 <3.0.0"
export const TARGET_VERSION = "2.3.0"

/** opencode.json / opencode.jsonc inside the config dir. */
export function findConfig() {
  for (const name of ["opencode.json", "opencode.jsonc"]) {
    const p = path.join(HOME, name)
    if (fs.existsSync(p)) return p
  }
  return path.join(HOME, "opencode.json")
}

function npmGlobalRoot() {
  try {
    const r = spawnSync("npm", ["root", "-g"], { encoding: "utf8", shell: true })
    const root = (r.stdout || "").trim()
    if (root && fs.existsSync(root)) return root
  } catch {
    /* fall through to the conventional layout */
  }
  if (process.platform === "win32" && process.env.APPDATA) {
    return path.join(process.env.APPDATA, "npm", "node_modules")
  }
  return ""
}

function fromPath() {
  try {
    const r = spawnSync(process.platform === "win32" ? "where" : "which", ["opencode"], {
      encoding: "utf8",
      shell: process.platform === "win32",
    })
    const first = (r.stdout || "").split(/\r?\n/).map((s) => s.trim()).find(Boolean)
    return first || ""
  } catch {
    return ""
  }
}

/** Locate the opencode executable (single-file Bun build, >20 MB). */
export function detectOpenCodeBinary() {
  const npmRoot = npmGlobalRoot()
  const candidates = [
    process.env.OPENCODE_BIN,
    npmRoot && path.join(npmRoot, "@opencode", "cli", "bin", "opencode.exe"),
    npmRoot && path.join(npmRoot, "opencode-ai", "bin", "opencode.exe"),
    fromPath(),
    path.join(path.dirname(process.execPath), "opencode.exe"),
    path.join(os.homedir(), "AppData", "Roaming", "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe"),
    "/usr/local/bin/opencode",
    "/opt/homebrew/bin/opencode",
    path.join(os.homedir(), ".opencode", "bin", "opencode"),
  ].filter(Boolean)

  for (const c of candidates) {
    try {
      const st = fs.statSync(c)
      if (st.isFile() && st.size > 20 * 1024 * 1024) return c
    } catch {
      /* keep looking */
    }
  }
  return ""
}

/** Parse "opencode v2.3.0" / "2.3.0" into numbers. */
export function parseOpenCodeVersion(text) {
  const m = String(text || "").match(/\bv?(\d+)\.(\d+)\.(\d+)\b/)
  if (!m) return null
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return { major, minor, patch, version: `${major}.${minor}.${patch}` }
}

/** Plugin API V2 starts at 2.0; this port targets 2.3.0 and later 2.x. */
export function isSupportedVersion(version) {
  if (!version) return false
  if (version.major !== 2) return false
  return version.minor >= 3
}

/**
 * Detect the host version.
 * `found: false` means no executable was located; installers may proceed against a
 * manually configured config dir, but the result is reported as unverified.
 */
export function detectOpenCodeVersion() {
  const bin = detectOpenCodeBinary()
  const command = bin || (process.platform === "win32" ? "opencode.cmd" : "opencode")
  let out = ""
  try {
    const r = spawnSync(command, ["--version"], {
      encoding: "utf8",
      shell: !bin && process.platform === "win32",
    })
    out = `${r.stdout || ""}${r.stderr || ""}`.trim()
  } catch {
    out = ""
  }
  const parsed = parseOpenCodeVersion(out)
  if (!parsed) return { found: Boolean(bin || out), version: null, raw: out, bin }
  return {
    found: true,
    version: parsed.version,
    parsed,
    supported: isSupportedVersion(parsed),
    raw: out,
    bin,
  }
}

/** Throw before any install when the detected host cannot run a V2 plugin. */
export function assertSupportedVersion(host) {
  if (process.env.OPENCODE_PURGE_SKIP_VERSION_CHECK) return
  if (!host?.found || host.supported) return
  throw new Error(
    `unsupported OpenCode version ${host.version || host.raw || "unknown"} (detected: ${host.bin || "PATH"}). ` +
      `This build requires ${SUPPORTED_RANGE}; target is ${TARGET_VERSION}. ` +
      `No files were changed. Downgrading is not supported.`,
  )
}

/** True when an opencode process holds the binary. */
export function runningOpenCode() {
  try {
    if (process.platform === "win32") {
      const r = spawnSync("tasklist", ["/FI", "IMAGENAME eq opencode.exe", "/NH"], { encoding: "utf8" })
      // Match a real process row; the "no tasks" notice also mentions the image name.
      return /^\s*opencode\.exe\s+\d+/im.test(r.stdout || "")
    }
    return spawnSync("pgrep", ["-x", "opencode"], { encoding: "utf8" }).status === 0
  } catch {
    return false
  }
}
