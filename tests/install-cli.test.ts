import { beforeAll, describe, expect, test } from 'bun:test'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { makeTempDir, repoPath, repoRoot } from './helpers'

const installScript = repoPath('scripts', 'setup', 'install.ts')

beforeAll(() => {
  execFileSync('bun', ['run', 'build'], { cwd: repoRoot, stdio: 'pipe' })
})

function freshHome(): string {
  return makeTempDir('install-home')
}

function runInstall(home: string, ...targets: string[]): { status: number; output: string } {
  const result = spawnSync('bun', [installScript, ...targets], {
    cwd: repoRoot,
    env: { ...process.env, HOME: home },
    encoding: 'utf-8',
  })
  return { status: result.status ?? 1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` }
}

function readJson(file: string): any {
  return JSON.parse(fs.readFileSync(file, 'utf-8'))
}

describe('antigravity installer', () => {
  test('writes mcpServers globally and preserves local servers', () => {
    const home = freshHome()
    const configPath = path.join(home, '.gemini', 'config', 'mcp_config.json')
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(
      configPath,
      JSON.stringify({ mcpServers: { mine: { command: 'keep' } }, theme: 'mine' }),
    )
    expect(runInstall(home, 'antigravity').status).toBe(0)
    const config = readJson(configPath)
    expect(config.mcpServers.mine).toEqual({ command: 'keep' })
    expect(config.mcpServers.artmeal.command).toBe('uvx')
    expect(config.mcpServers.context7.serverUrl).toBe('https://mcp.context7.com/mcp')
    expect(config.theme).toBe('mine')
  })

  test('corrupt configs fail without writing anything', () => {
    const home = freshHome()
    const configPath = path.join(home, '.gemini', 'config', 'mcp_config.json')
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(configPath, '{corrupt')
    expect(runInstall(home, 'antigravity').status).not.toBe(0)
    expect(fs.readFileSync(configPath, 'utf-8')).toBe('{corrupt')
  })
})

describe('omp installer', () => {
  test('writes mcpServers globally and preserves local servers', () => {
    const home = freshHome()
    const configPath = path.join(home, '.omp', 'agent', 'mcp.json')
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: { mine: { command: 'keep' }, artnotes: { command: 'old' } },
        extra: true,
      }),
    )
    expect(runInstall(home, 'omp').status).toBe(0)
    const config = readJson(configPath)
    expect(config.extra).toBe(true)
    expect(config.mcpServers.mine).toEqual({ command: 'keep' })
    expect(config.mcpServers.artnotes).toBeUndefined()
    expect(config.mcpServers.artmeal.command).toBe('uvx')
    expect(config.mcpServers.context7).toEqual({
      type: 'http',
      url: 'https://mcp.context7.com/mcp',
      enabled: true,
    })
  })

  test('corrupt configs fail without writing anything', () => {
    const home = freshHome()
    const configPath = path.join(home, '.omp', 'agent', 'mcp.json')
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(configPath, '{corrupt')
    expect(runInstall(home, 'omp').status).not.toBe(0)
    expect(fs.readFileSync(configPath, 'utf-8')).toBe('{corrupt')
  })
})

describe('full install', () => {
  test('every platform lands and instructions deploy', () => {
    const home = freshHome()
    expect(runInstall(home).status).toBe(0)
    const expected = [
      path.join(home, '.config', 'opencode', 'opencode.jsonc'),
      path.join(home, '.gemini', 'config', 'mcp_config.json'),
      path.join(home, '.omp', 'agent', 'mcp.json'),
    ]
    for (const file of expected) {
      expect(fs.existsSync(file), `missing ${file}`).toBe(true)
    }
    const instructions = fs.readFileSync(repoPath('scripts', 'instructions.md'), 'utf-8')
    expect(fs.readFileSync(path.join(home, '.config', 'opencode', 'AGENTS.md'), 'utf-8')).toBe(instructions)
    expect(fs.readFileSync(path.join(home, '.gemini', 'AGENTS.md'), 'utf-8')).toBe(instructions)
  })

  test('unknown targets are rejected', () => {
    const { status, output } = runInstall(freshHome(), 'nope')
    expect(status).not.toBe(0)
    expect(output).toContain('Unknown target')
  })
})
