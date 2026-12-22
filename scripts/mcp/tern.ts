/**
 * Build the `agents.mcp` list for Tern's settings.json.
 *
 * Stored in Tern's settings.json (macOS:
 * ~/Library/Application Support/Tern/settings.json).
 *
 * Format: a list of named servers.
 *   stdio:  { "name": "x", "command": "bunx", "args": [...], "env": { ... } }
 *   remote: { "name": "x", "transport": "http", "url": "...", "headers": { ... } }
 *
 * `transport` is "http" or "sse"; stdio is the default when omitted.
 * `enabled: false` keeps the entry without connecting to it, and
 * `agents` limits a server to specific agent ids.
 */

import type { McpServerDefinition } from '../servers'
import { filterEnv, serversForPlatform, splitCommand } from './helper'

export interface TernMcpConfig {
  agents: {
    mcp: TernMcpServer[]
  }
}

export type TernMcpServer =
  | TernMcpStdioServer
  | TernMcpRemoteServer

export interface TernMcpStdioServer {
  name: string
  command: string
  args?: string[]
  env?: Record<string, string>
  enabled?: boolean
}

export interface TernMcpRemoteServer {
  name: string
  transport: 'http'
  url: string
  headers?: Record<string, string>
  enabled?: boolean
}

export function getTernMcpConfig(
  servers: McpServerDefinition[],
): TernMcpConfig {
  const mcp: TernMcpServer[] = []

  for (const server of serversForPlatform(servers, 'tern')) {
    if (server.type === 'remote' && server.url) {
      const entry: TernMcpRemoteServer = {
        name: server.name,
        transport: 'http',
        url: server.url,
        enabled: server.enabled ?? true,
      }
      const headers = filterEnv(server.headers)
      if (headers) entry.headers = headers
      mcp.push(entry)
    } else if (server.type === 'stdio' && server.command) {
      const { command, args } = splitCommand(server)
      const entry: TernMcpStdioServer = {
        name: server.name,
        command,
        enabled: server.enabled ?? true,
      }
      if (args.length > 0) entry.args = args
      const env = filterEnv(server.env)
      if (env) entry.env = env
      mcp.push(entry)
    }
  }

  return { agents: { mcp } }
}
