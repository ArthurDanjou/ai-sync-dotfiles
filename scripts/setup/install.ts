/**
 * Install MCP configs to their platform-specific system locations.
 *
 * Merge strategy: managed servers from ./mcp/*.json are merged
 * per-server into the existing config. Local custom servers are
 * preserved, names in `retiredServers` are removed. Nothing outside
 * the MCP keys is touched.
 *
 * Safety: a timestamped .bak is written before any change, and
 * symlinked destinations are replaced by regular files so generated
 * secrets never leak back into the dotfiles repo.
 *
 * Usage:
 *   bun run install:all      # installs to all platforms
 *   bun run install:opencode  # installs only OpenCode
 *
 * Inspired by theme-artlab/scripts/install.ts
 */

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { isMain } from '../lib/is-main'
import { excludedServersForPlatform, retiredServers, type McpPlatform } from '../servers'
import { purgeOldBackups, RETENTION_DAYS } from './backups'

const home = process.env.HOME || process.env.USERPROFILE || ''
if (!home) {
  console.error('HOME is unset, refusing to guess install locations.')
  process.exit(1)
}

// Repo root resolved from this file, never from the caller cwd.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const fromRepo = (p: string) => path.join(repo, p)
const retiredFor = (platform: McpPlatform) => [
  ...retiredServers,
  ...excludedServersForPlatform(platform),
]

// ── Target paths ────────────────────────────────────────────────

export function getTargets() {
  return {
    opencode: path.join(home, '.config', 'opencode', 'opencode.jsonc'),
    opencodeDir: path.join(home, '.config', 'opencode'),
    antigravity: path.join(home, '.gemini', 'config', 'mcp_config.json'),
    antigravityDir: path.join(home, '.gemini'),
    omp: path.join(home, '.omp', 'agent', 'mcp.json'),
  }
}

// ── Helpers ─────────────────────────────────────────────────────

/** Strip JSONC comments and trailing commas, respecting string literals. */
export function stripJsonc(text: string): string {
  let out = ''
  let i = 0
  let quote = ''
  while (i < text.length) {
    const c = text[i]
    if (quote) {
      out += c
      if (c === '\\') {
        out += text[i + 1] ?? ''
        i += 2
        continue
      }
      if (c === quote) quote = ''
      i += 1
      continue
    }
    if (c === '"' || c === "'") {
      quote = c
      out += c
      i += 1
      continue
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1
      continue
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (c === ',' ) {
      let j = i + 1
      for (;;) {
        while (j < text.length && /\s/.test(text[j])) j += 1
        if (text[j] === '/' && text[j + 1] === '/') {
          while (j < text.length && text[j] !== '\n') j += 1
          continue
        }
        if (text[j] === '/' && text[j + 1] === '*') {
          j += 2
          while (j < text.length && !(text[j] === '*' && text[j + 1] === '/')) j += 1
          j += 2
          continue
        }
        break
      }
      if (text[j] === '}' || text[j] === ']') {
        i += 1
        continue
      }
    }
    out += c
    i += 1
  }
  return out
}

export interface ReadResult {
  data: any
  missing: boolean
  corrupt: boolean
}

export function readJsonSafe(filePath: string): ReadResult {
  let raw: string
  try {
    raw = fs.readFileSync(filePath, 'utf-8')
  } catch {
    return { data: {}, missing: true, corrupt: false }
  }
  // Apps such as Antigravity ship an empty file, which is a valid empty config.
  if (raw.trim() === '') {
    return { data: {}, missing: false, corrupt: false }
  }
  try {
    return { data: JSON.parse(stripJsonc(raw)), missing: false, corrupt: false }
  } catch {
    return { data: {}, missing: false, corrupt: true }
  }
}

/**
 * Back up an existing regular file, or drop a symlink, then run write().
 */
export function replaceWithBackup(dst: string, write: () => void) {
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  try {
    if (fs.lstatSync(dst).isSymbolicLink()) {
      fs.unlinkSync(dst)
      console.log(`  ↪ replaced symlink: ${dst}`)
    } else {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      fs.copyFileSync(dst, `${dst}.bak-${stamp}`)
      fs.unlinkSync(dst)
    }
  } catch {
    // No existing file, nothing to back up.
  }
  write()
}

export function writeJson(filePath: string, data: any) {
  try {
    const existing = JSON.parse(stripJsonc(fs.readFileSync(filePath, 'utf-8')))
    if (isDeepStrictEqual(existing, data)) {
      console.log(`  = ${filePath} (unchanged)`)
      return
    }
  } catch {
    // Unreadable or missing, continue to write below.
  }
  // Write back as .jsonc (keep the extension)
  replaceWithBackup(filePath, () => {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n')
  })
  console.log(`  ✓ ${filePath}`)
}

/**
 * Merge generated servers into existing ones, preserving local extras
 * and dropping names the repo retired (usually after a rename).
 */
export function mergeServers(current: any, generated: any, retired: string[] = []): any {
  const merged = { ...(current ?? {}), ...generated }
  for (const name of retired) delete merged[name]
  return merged
}

// ── Installers (MCP configs) ────────────────────────────────────

interface InstallTarget {
  label: string
  platform: McpPlatform
  mcpFile: string
  config: string
  key: 'mcp' | 'mcpServers'
  restart: string
  seedFrom?: string
}

function installMcp(t: InstallTarget): boolean {
  const mcpRead = readJsonSafe(fromRepo(t.mcpFile))
  if (mcpRead.missing || mcpRead.corrupt) {
    console.error(`  ✗ ./${t.mcpFile} is missing or invalid. Run "bun run build" first.`)
    return false
  }
  const read = readJsonSafe(t.config)
  if (read.corrupt) {
    console.error(`  ✗ ${t.config} is not valid JSONC. Fix it manually, nothing was written.`)
    return false
  }
  // Fresh machine: seed base settings from the repo template.
  let current = read.data
  if (read.missing && t.seedFrom) {
    const seed = readJsonSafe(fromRepo(t.seedFrom))
    current = !seed.missing && !seed.corrupt ? structuredClone(seed.data) : {}
  }
  current[t.key] = mergeServers(current[t.key], mcpRead.data[t.key] ?? {}, retiredFor(t.platform))
  writeJson(t.config, current)
  console.log(t.restart)
  return true
}

// ── Installers (platform instructions) ───────────────────────────

// AGENTS.md is a symlink to the single source, scripts/instructions.md.
function installInstructions() {
  const src = fromRepo('scripts/instructions.md')
  const { opencodeDir, antigravityDir } = getTargets()
  for (const dst of [
    path.join(opencodeDir, 'AGENTS.md'),
    path.join(antigravityDir, 'AGENTS.md'),
  ]) {
    try {
      if (fs.readlinkSync(dst) === src) {
        console.log(`  = ${dst} (unchanged)`)
        continue
      }
    } catch {
      // Missing or not a symlink, replace below.
    }
    replaceWithBackup(dst, () => fs.symlinkSync(src, dst))
    console.log(`  ✓ ${dst}`)
  }
}

// ── Main ────────────────────────────────────────────────────────

const VALID_TARGETS = ['opencode', 'antigravity', 'omp']

function main() {
  const args = process.argv.slice(2)
  const unknown = args.filter(a => !VALID_TARGETS.includes(a))
  if (unknown.length > 0) {
    console.error(`Unknown target(s): ${unknown.join(', ')}. Valid: ${VALID_TARGETS.join(', ')}`)
    process.exit(1)
  }
  const targets = new Set(args.length > 0 ? args : VALID_TARGETS)

  // First ensure configs are built
  if (!fs.existsSync(fromRepo('./mcp/opencode.json'))) {
    console.error(
      'No built configs found. Run "bun run build" first.',
    )
    process.exit(1)
  }

  console.log('Installing MCP configs...\n')
  const purged = purgeOldBackups()
  if (purged.length > 0) {
    console.log(`Removed ${purged.length} backup(s) older than ${RETENTION_DAYS} days.\n`)
  }
  let ok = true
  const t = getTargets()
  const specs: Record<string, InstallTarget> = {
    opencode: {
      label: 'OpenCode',
      platform: 'opencode',
      mcpFile: 'mcp/opencode.json',
      config: t.opencode,
      key: 'mcp',
      restart: '  → Restart OpenCode',
      seedFrom: 'config/opencode/opencode.jsonc',
    },
    antigravity: {
      label: 'Google Antigravity',
      platform: 'antigravity',
      mcpFile: 'mcp/antigravity.json',
      config: t.antigravity,
      key: 'mcpServers',
      restart: '  → Restart Antigravity (or reload MCP servers)',
    },
    omp: {
      label: 'Oh My Pi (omp)',
      platform: 'omp',
      mcpFile: 'mcp/omp.json',
      config: t.omp,
      key: 'mcpServers',
      restart: '  → Restart omp (or run "/mcp reload")',
    },
  }
  for (const target of VALID_TARGETS) {
    if (!targets.has(target)) continue
    console.log(`${specs[target].label}:`)
    ok = installMcp(specs[target]) && ok
    console.log()
  }

  // ── Platform instructions ─────────────────────────────────────
  console.log('Platform instructions (~/.config/opencode/AGENTS.md, ~/.gemini/AGENTS.md):')
  installInstructions()
  console.log()

  if (!ok) {
    console.error('Some installs failed, see errors above.')
    process.exit(1)
  }
  console.log('Done!')
}

// Import-safe entrypoint: importing this module from tests must not
// install anything.
if (isMain(import.meta.url)) main()
