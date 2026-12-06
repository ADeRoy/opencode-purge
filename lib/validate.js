// Load the installed plugin the same way OpenCode does and exercise setup()
// against a V2-shaped mock context. This catches "apply says 19/19 but the
// loader rejects the file" before the CLI reports success.

import fs from "node:fs"
import { pathToFileURL } from "node:url"
import { POLICY } from "./paths.js"

const registration = () => ({ dispose: async () => {} })

function mockToolEditor(captured, seed = []) {
  const tools = new Map(seed.map((tool) => [tool.name, tool]))
  captured.toolState = tools
  return {
    list: () => [...tools.values()],
    get: (id) => tools.get(id),
    namespace: () => {},
    add: (tool) => {
      tools.set(tool.name, tool)
      captured.tools.add(tool.name)
    },
    update: (id, update) => {
      const tool = tools.get(id)
      if (tool) update(tool)
    },
    remove: (id) => {
      tools.delete(id)
    },
  }
}

export function createMockContext({ directory = process.cwd(), tools = [] } = {}) {
  const captured = {
    id: "",
    hooks: [],
    transforms: [],
    tools: new Set(),
    commands: [],
    commandDefs: [],
    synthetic: [],
    cleanup: null,
  }
  const hook = (domain) => async (name, callback) => {
    captured.hooks.push({ domain, name, callback })
    return registration()
  }
  const transform = (domain) => async (callback) => {
    captured.transforms.push({ domain, name: "transform" })
    return registration()
  }
  const toolEditor = mockToolEditor(captured, tools)
  const ctx = {
    location: { directory, project: { id: "purge-validate", directory, canonical: directory } },
    options: {},
    storage: {
      get: async () => undefined,
      set: async () => {},
      remove: async () => {},
    },
    session: {
      hook: hook("session"),
      prompt: async () => {},
      synthetic: async (input) => {
        captured.synthetic.push(input)
      },
    },
    permission: {
      hook: hook("permission"),
      assert: async () => {},
    },
    tool: {
      hook: hook("tool"),
      transform: async (callback) => {
        captured.transforms.push({ domain: "tool", name: "transform" })
        callback(toolEditor)
        return registration()
      },
      list: async () => [...toolEditor.list()],
    },
    command: {
      transform: async (callback) => {
        captured.transforms.push({ domain: "command", name: "transform" })
        callback({
          add: (definition) => {
            captured.commands.push(definition.name)
            captured.commandDefs.push(definition)
          },
        })
        return registration()
      },
      reload: async () => {},
    },
    event: {
      subscribe: () => ({
        [Symbol.asyncIterator]: async function* () {},
      }),
    },
  }
  return { ctx, captured }
}

/**
 * Import and initialise a plugin definition.
 * Throws with a precise reason when the loader would reject it.
 */
export async function validatePluginFile(file) {
  let mod
  try {
    mod = await import(`${pathToFileURL(file).href}?validate=${Date.now()}`)
  } catch (error) {
    throw new Error(`plugin import failed: ${error?.message ?? error}`)
  }

  const definition = mod.default
  if (!definition || typeof definition !== "object") {
    throw new Error("plugin must default-export a definition object")
  }
  if (typeof definition.id !== "string" || !definition.id.trim()) {
    throw new Error("plugin definition is missing a string id")
  }
  if (typeof definition.setup !== "function") {
    throw new Error("plugin definition is missing setup(ctx)")
  }
  if (definition.server) {
    throw new Error("plugin still exposes the V1 server() entrypoint")
  }

  const { ctx, captured } = createMockContext()
  captured.id = definition.id
  const cleanup = await definition.setup(ctx)
  if (typeof cleanup === "function") {
    captured.cleanup = cleanup
    await cleanup()
  }

  let policy = {}
  try {
    policy = JSON.parse(fs.readFileSync(POLICY, "utf8"))
  } catch {}
  const active = policy.enabled !== false
  const permissionLayer = active && policy.permissionLayer !== false

  const hasSession = captured.hooks.some((h) => h.domain === "session")
  const hasPermission = captured.hooks.some((h) => h.domain === "permission")
  if (active && !hasSession) throw new Error("setup registered no session hooks")
  if (permissionLayer && !hasPermission) throw new Error("setup registered no permission hook")
  if (active && !captured.tools.has("purge_status")) throw new Error("setup registered no purge tools")
  if (!captured.commands.includes("purge")) throw new Error("setup registered no /purge command")

  return {
    id: definition.id,
    hooks: captured.hooks.map((h) => `${h.domain}:${h.name}`),
    tools: [...captured.tools],
    commands: captured.commands,
  }
}
