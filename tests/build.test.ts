import { describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { repoPath, repoRoot } from './helpers'

const expectedKeys: Record<string, string> = {
  'zed.json': 'context_servers',
  'claude.json': 'mcpServers',
  'claude-code.json': 'mcpServers',
  'opencode.json': 'mcp',
  'codex.json': 'mcp_servers',
  'antigravity.json': 'mcpServers',
  'omp.json': 'mcpServers',
  'tern.json': 'agents.mcp',
}

function hasPath(data: any, keyPath: string): boolean {
  const value = keyPath.split('.').reduce((current, key) => current?.[key], data)
  return value !== undefined && value !== null
}

describe('bun run build', () => {
  test('regenerates every platform config as valid JSON', () => {
    execFileSync('bun', ['run', 'build'], { cwd: repoRoot, stdio: 'pipe' })
    for (const [file, key] of Object.entries(expectedKeys)) {
      const raw = fs.readFileSync(repoPath('mcp', file), 'utf-8')
      const parsed = JSON.parse(raw)
      expect(hasPath(parsed, key), `${file} needs a ${key} key`).toBe(true)
    }
  }, 60_000)
})
