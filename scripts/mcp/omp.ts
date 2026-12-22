/**
 * Build the `mcpServers` object for Oh My Pi (omp).
 *
 * Stored globally in ~/.omp/agent/mcp.json, or per project in
 * .omp/mcp.json.
 *
 * Format:
 *   stdio:  { "command": "bunx", "args": ["-y", "pkg"], "env": { ... } }
 *   remote: { "type": "http", "url": "https://...", "headers": { ... } }
 *
 * Remote servers must set `type` to "http" or "sse"; stdio is the
 * default when `type` is omitted. `enabled: false` keeps the entry
 * without connecting to it.
 */

import type { McpServerDefinition } from '../servers'
import { filterEnv, serversForPlatform, splitCommand } from './helper'

export interface OmpMcpConfig {
  mcpServers: Record<string, OmpMcpServer>
}

export type OmpMcpServer =
  | OmpMcpStdioServer
  | OmpMcpRemoteServer

export interface OmpMcpStdioServer {
  type?: 'stdio'
  command: string
  args?: string[]
  env?: Record<string, string>
  enabled?: boolean
}

export interface OmpMcpRemoteServer {
  type: 'http'
  url: string
  headers?: Record<string, string>
  enabled?: boolean
}

export function getOmpMcpConfig(
  servers: McpServerDefinition[],
): OmpMcpConfig {
  const mcpServers: Record<string, OmpMcpServer> = {}

  for (const server of serversForPlatform(servers, 'omp')) {
    if (server.type === 'remote' && server.url) {
      const entry: OmpMcpRemoteServer = {
        type: 'http',
        url: server.url,
        enabled: server.enabled ?? true,
      }
      const headers = filterEnv(server.headers)
      if (headers) entry.headers = headers
      mcpServers[server.name] = entry
    } else if (server.type === 'stdio' && server.command) {
      const { command, args } = splitCommand(server)
      const entry: OmpMcpStdioServer = {
        command,
        enabled: server.enabled ?? true,
      }
      if (args.length > 0) entry.args = args
      const env = filterEnv(server.env)
      if (env) entry.env = env
      mcpServers[server.name] = entry
    }
  }

  return { mcpServers }
}
