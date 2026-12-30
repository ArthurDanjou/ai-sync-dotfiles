import { describe, expect, test } from 'bun:test'
import { getAntigravityMcpConfig } from '../scripts/mcp/antigravity'
import { getOpenCodeMcpConfig } from '../scripts/mcp/opencode'
import { getOmpMcpConfig } from '../scripts/mcp/omp'
import type { McpServerDefinition } from '../scripts/servers'

const stdioFull: McpServerDefinition = {
  name: 'full',
  type: 'stdio',
  command: 'bunx',
  args: ['-y', 'pkg'],
  env: { TOKEN: 'secret' },
  enabled: true,
}

const stdioMinimal: McpServerDefinition = {
  name: 'minimal',
  type: 'stdio',
  command: 'uvx',
}

const remoteFull: McpServerDefinition = {
  name: 'web',
  type: 'remote',
  url: 'https://example.com/mcp',
  headers: { Authorization: 'Bearer x' },
  enabled: false,
}

const remoteEmptyUrl: McpServerDefinition = { name: 'empty', type: 'remote', url: '' }
const stdioNoCommand: McpServerDefinition = { name: 'broken', type: 'stdio' }

const mixed = [stdioFull, stdioMinimal, remoteFull, remoteEmptyUrl, stdioNoCommand]

describe('antigravity (serverUrl with headers)', () => {
  test('maps remote servers to serverUrl and keeps headers', () => {
    const config = getAntigravityMcpConfig(mixed)
    expect(Object.keys(config.mcpServers).sort()).toEqual(['full', 'minimal', 'web'])
    expect(config.mcpServers.web).toEqual({
      serverUrl: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer x' },
    })
    expect(config.mcpServers.full).toEqual({
      command: 'bunx',
      args: ['-y', 'pkg'],
      env: { TOKEN: 'secret' },
    })
  })
})

describe('opencode (local command array, enabled flag)', () => {
  test('flattens stdio into a command array with environment', () => {
    const config = getOpenCodeMcpConfig(mixed)
    expect(config.mcp.full).toEqual({
      type: 'local',
      command: ['bunx', '-y', 'pkg'],
      environment: { TOKEN: 'secret' },
      enabled: true,
    })
    expect(config.mcp.minimal).toEqual({
      type: 'local',
      command: ['uvx'],
      enabled: true,
    })
    expect(config.mcp.web).toEqual({
      type: 'remote',
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer x' },
      enabled: false,
    })
  })
})

describe('omp (mcpServers with typed remote http)', () => {
  test('emits local and remote servers with enabled flags', () => {
    const config = getOmpMcpConfig(mixed)
    expect(Object.keys(config.mcpServers).sort()).toEqual(['full', 'minimal', 'web'])
    expect(config.mcpServers.full).toEqual({
      command: 'bunx',
      args: ['-y', 'pkg'],
      env: { TOKEN: 'secret' },
      enabled: true,
    })
    expect(config.mcpServers.web).toEqual({
      type: 'http',
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer x' },
      enabled: false,
    })
  })
})

describe('all generators', () => {
  test('outputs survive a JSON round trip', () => {
    const outputs = [
      getAntigravityMcpConfig(mixed),
      getOpenCodeMcpConfig(mixed),
      getOmpMcpConfig(mixed),
    ]
    for (const output of outputs) {
      expect(JSON.parse(JSON.stringify(output))).toEqual(output)
    }
  })
})
