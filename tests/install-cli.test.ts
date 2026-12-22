import { beforeAll, describe, expect, test } from 'bun:test'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ternConfigDir } from '../scripts/setup/install'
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

describe('zed installer', () => {
  test('seeds settings and merges managed servers', () => {
    const home = freshHome()
    const { status } = runInstall(home, 'zed')
    expect(status).toBe(0)
    const settings = readJson(path.join(home, '.config', 'zed', 'settings.json'))
    expect(Object.keys(settings.context_servers)).toContain('artmeal')
  })

  test('second run is idempotent and local servers survive', () => {
    const home = freshHome()
    const settingsPath = path.join(home, '.config', 'zed', 'settings.json')
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({ context_servers: { mine: { command: 'keep' } }, theme: 'mine' }),
    )
    expect(runInstall(home, 'zed').status).toBe(0)
    const once = readJson(settingsPath)
    expect(once.context_servers.mine).toEqual({ command: 'keep' })
    expect(once.context_servers.artmeal).toBeTruthy()
    expect(once.theme).toBe('mine')

    const second = runInstall(home, 'zed')
    expect(second.status).toBe(0)
    expect(second.output).toContain('unchanged')
  })

  test('corrupt configs fail without writing anything', () => {
    const home = freshHome()
    const settingsPath = path.join(home, '.config', 'zed', 'settings.json')
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
    fs.writeFileSync(settingsPath, '{corrupt')
    const { status } = runInstall(home, 'zed')
    expect(status).not.toBe(0)
    expect(fs.readFileSync(settingsPath, 'utf-8')).toBe('{corrupt')
  })
})

describe('claude desktop installer', () => {
  test('merges managed servers into the Claude app config and preserves local servers', () => {
    const home = freshHome()
    const configPath = path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(
      configPath,
      JSON.stringify({ mcpServers: { browse: { command: 'browse' }, mine: { command: 'keep' } } }),
    )
    expect(runInstall(home, 'claude').status).toBe(0)
    const config = readJson(configPath)
    expect(config.mcpServers.browse).toEqual({ command: 'browse' })
    expect(config.mcpServers.mine).toEqual({ command: 'keep' })
    expect(Object.keys(config.mcpServers)).toContain('artmeal')
  })
})

describe('codex installer', () => {
  test('replaces managed blocks and preserves custom sections', () => {
    const home = freshHome()
    const configPath = path.join(home, '.codex', 'config.toml')
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(
      configPath,
      ['custom = true', '', '[mcp_servers.custom]', 'command = "keep"', '', '[mcp_servers.artmeal]', 'command = "old"'].join('\n'),
    )
    expect(runInstall(home, 'codex').status).toBe(0)
    const merged = fs.readFileSync(configPath, 'utf-8')
    expect(merged).toContain('custom = true')
    expect(merged).toContain('[mcp_servers.custom]\ncommand = "keep"')
    expect(merged).not.toContain('"old"')
    expect(merged).toContain('# Managed by dotfiles')
  })
})

describe('claude code installer', () => {
  test('writes servers under the project entry and merges settings', () => {
    const home = freshHome()
    expect(runInstall(home, 'claudeCode').status).toBe(0)
    const claudeJson = readJson(path.join(home, '.claude.json'))
    expect(Object.keys(claudeJson.projects[repoRoot].mcpServers)).toContain('artmeal')
    const template = readJson(repoPath('config', 'claude', 'settings.json'))
    const settings = readJson(path.join(home, '.claude', 'settings.json'))
    for (const key of Object.keys(template)) {
      expect(settings, `settings key ${key} missing`).toHaveProperty(key)
    }
  })

  test('the user-scope flag also merges top-level mcpServers', () => {
    const home = freshHome()
    const result = spawnSync('bun', [installScript, 'claudeCode'], {
      cwd: repoRoot,
      env: { ...process.env, HOME: home, DOTFILES_CLAUDE_CODE_USER_SCOPE: '1' },
      encoding: 'utf-8',
    })
    expect(result.status).toBe(0)
    const claudeJson = readJson(path.join(home, '.claude.json'))
    expect(Object.keys(claudeJson.mcpServers)).toContain('artmeal')
    // The project entry keeps working alongside user scope.
    expect(Object.keys(claudeJson.projects[repoRoot].mcpServers)).toContain('artmeal')
  })

  test('without the flag the top-level mcpServers stays untouched', () => {
    const home = freshHome()
    expect(runInstall(home, 'claudeCode').status).toBe(0)
    const claudeJson = readJson(path.join(home, '.claude.json'))
    expect(claudeJson.mcpServers).toBeUndefined()
  })

  test('other project entries drop retired servers and refresh managed ones', () => {
    const home = freshHome()
    const claudeJsonPath = path.join(home, '.claude.json')
    fs.writeFileSync(
      claudeJsonPath,
      JSON.stringify({
        projects: {
          '/tmp/other-project': {
            mcpServers: {
              'arr-mcp': { url: 'https://stale' },
              artmeal: { command: 'old' },
              mine: { command: 'keep' },
            },
          },
        },
      }),
    )
    expect(runInstall(home, 'claudeCode').status).toBe(0)
    const project = readJson(claudeJsonPath).projects['/tmp/other-project']
    expect(project.mcpServers['arr-mcp']).toBeUndefined()
    expect(project.mcpServers.artmeal.command).not.toBe('old')
    expect(project.mcpServers.mine).toEqual({ command: 'keep' })
  })
})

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

describe('tern installer', () => {
  test('merges the agents.mcp list and preserves local entries and settings', () => {
    const home = freshHome()
    const settingsPath = path.join(ternConfigDir(home), 'settings.json')
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        theme: 'mine',
        agents: {
          keep_tui: true,
          mcp: [
            { name: 'mine', command: 'keep' },
            { name: 'artmeal', command: 'old' },
          ],
        },
      }),
    )
    expect(runInstall(home, 'tern').status).toBe(0)
    const settings = readJson(settingsPath)
    expect(settings.theme).toBe('mine')
    expect(settings.agents.keep_tui).toBe(true)
    expect(settings.agents.mcp.find((s: any) => s.name === 'mine')).toEqual({
      name: 'mine',
      command: 'keep',
    })
    expect(settings.agents.mcp.filter((s: any) => s.name === 'artmeal')).toHaveLength(1)
    expect(settings.agents.mcp.find((s: any) => s.name === 'artmeal').command).toBe('uvx')
    expect(settings.agents.mcp.find((s: any) => s.name === 'context7')).toEqual({
      name: 'context7',
      transport: 'http',
      url: 'https://mcp.context7.com/mcp',
      enabled: true,
    })
  })

  test('corrupt configs fail without writing anything', () => {
    const home = freshHome()
    const settingsPath = path.join(ternConfigDir(home), 'settings.json')
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
    fs.writeFileSync(settingsPath, '{corrupt')
    expect(runInstall(home, 'tern').status).not.toBe(0)
    expect(fs.readFileSync(settingsPath, 'utf-8')).toBe('{corrupt')
  })
})

describe('full install', () => {
  test('every platform lands and instructions deploy', () => {
    const home = freshHome()
    expect(runInstall(home).status).toBe(0)
    const expected = [
      path.join(home, '.config', 'zed', 'settings.json'),
      path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'),
      path.join(home, '.claude.json'),
      path.join(home, '.config', 'opencode', 'opencode.jsonc'),
      path.join(home, '.codex', 'config.toml'),
      path.join(home, '.gemini', 'config', 'mcp_config.json'),
      path.join(home, '.omp', 'agent', 'mcp.json'),
      path.join(ternConfigDir(home), 'settings.json'),
    ]
    for (const file of expected) {
      expect(fs.existsSync(file), `missing ${file}`).toBe(true)
    }
    const instructions = fs.readFileSync(repoPath('scripts', 'instructions.md'), 'utf-8')
    expect(fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf-8')).toBe(instructions)
    expect(fs.readFileSync(path.join(home, '.config', 'opencode', 'AGENTS.md'), 'utf-8')).toBe(instructions)
    expect(fs.readFileSync(path.join(home, '.gemini', 'AGENTS.md'), 'utf-8')).toBe(instructions)
  })

  test('unknown targets are rejected', () => {
    const { status, output } = runInstall(freshHome(), 'nope')
    expect(status).not.toBe(0)
    expect(output).toContain('Unknown target')
  })
})
