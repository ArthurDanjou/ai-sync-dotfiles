/**
 * Shared helpers for MCP config generation.
 * Mirrors the pattern from theme-artlab/scripts/helper.ts
 */

import type { McpPlatform, McpServerDefinition } from '../servers'

/**
 * Drop servers a platform opts out of (covered by a built-in tool).
 */
export function serversForPlatform(
  servers: McpServerDefinition[],
  platform: McpPlatform,
): McpServerDefinition[] {
  return servers.filter(s => !s.excludedPlatforms?.includes(platform))
}

/**
 * Separate a command + args array into the standard { command, args } shape
 * that Antigravity and omp expect.
 *
 * OpenCode uses a flat array for the command, while Antigravity/omp want:
 *   { "command": "bunx", "args": ["-y", "pkg"] }
 */
export function splitCommand(input: McpServerDefinition): {
  command: string
  args: string[]
} {
  const { command, args = [] } = input
  return { command: command ?? '', args }
}

/**
 * Filter out environment variables with empty string values.
 * Keeps the config clean when a secret isn't set at build time.
 */
export function filterEnv(env?: Record<string, string>): Record<string, string> | undefined {
  if (!env) return undefined
  const filtered = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== ''),
  )
  return Object.keys(filtered).length > 0 ? filtered : undefined
}
