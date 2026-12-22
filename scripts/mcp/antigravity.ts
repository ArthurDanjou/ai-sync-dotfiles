/**
 * Build the `mcpServers` object for Google Antigravity.
 *
 * Stored globally in ~/.gemini/config/mcp_config.json (or per
 * workspace in <workspace>/.agents/mcp_config.json).
 *
 * Format:
 *   stdio:  { "command": "uvx", "args": ["pkg"], "env": { ... } }
 *   remote: { "serverUrl": "https://...", "headers": { ... } }
 *
 * Remote servers must use Streamable HTTP; `serverUrl` is the
 * canonical key (`url` is accepted as an alias).
 */

import type { McpServerDefinition } from '../servers'
import { filterEnv, serversForPlatform, splitCommand } from './helper'

export interface AntigravityMcpConfig {
  mcpServers: Record<string, AntigravityMcpServer>
}

export type AntigravityMcpServer =
  | AntigravityMcpStdioServer
  | AntigravityMcpRemoteServer

export interface AntigravityMcpStdioServer {
  command: string
  args?: string[]
  env?: Record<string, string>
}

export interface AntigravityMcpRemoteServer {
  serverUrl: string
  headers?: Record<string, string>
}

export function getAntigravityMcpConfig(
  servers: McpServerDefinition[],
): AntigravityMcpConfig {
  const mcpServers: Record<string, AntigravityMcpServer> = {}

  for (const server of serversForPlatform(servers, 'antigravity')) {
    if (server.type === 'remote' && server.url) {
      const entry: AntigravityMcpRemoteServer = {
        serverUrl: server.url,
      }
      const headers = filterEnv(server.headers)
      if (headers) entry.headers = headers
      mcpServers[server.name] = entry
    } else if (server.type === 'stdio' && server.command) {
      const { command, args } = splitCommand(server)
      const entry: AntigravityMcpStdioServer = { command }
      if (args.length > 0) entry.args = args
      const env = filterEnv(server.env)
      if (env) entry.env = env
      mcpServers[server.name] = entry
    }
  }

  return { mcpServers }
}
