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
import { fileURLToPath, pathToFileURL } from 'node:url'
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

/** Order-insensitive deep equality for parsed JSON values. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, (b as unknown[])[i]))
  }
  const ao = a as Record<string, unknown>
  const bo = b as Record<string, unknown>
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)])
  return [...keys].every(k => deepEqual(ao[k], bo[k]))
}

export function writeJson(filePath: string, data: any) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  try {
    const existing = JSON.parse(stripJsonc(fs.readFileSync(filePath, 'utf-8')))
    if (deepEqual(existing, data)) {
      console.log(`  = ${filePath} (unchanged)`)
      return
    }
  } catch {
    // Unreadable or missing, continue to write below.
  }
  try {
    if (fs.lstatSync(filePath).isSymbolicLink()) {
      fs.unlinkSync(filePath)
      console.log(`  ↪ replaced symlink with regular file: ${filePath}`)
    } else {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      fs.copyFileSync(filePath, `${filePath}.bak-${stamp}`)
    }
  } catch {
    // No existing file, nothing to back up.
  }
  // Write back as .jsonc (keep the extension)
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n')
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

function installOpenCode(): boolean {
  const { opencode: opencodePath } = getTargets()
  const mcpRead = readJsonSafe(fromRepo('./mcp/opencode.json'))
  if (mcpRead.missing || mcpRead.corrupt) {
    console.error('  ✗ ./mcp/opencode.json is missing or invalid. Run "bun run build" first.')
    return false
  }
  const mcpConfig = mcpRead.data

  // OpenCode config is JSONC (may have comments). We read/write as plain JSON
  // to avoid stripping comments. For full JSONC preservation, manually merge.
  const read = readJsonSafe(opencodePath)
  if (read.corrupt) {
    console.error(`  ✗ ${opencodePath} is not valid JSONC. Fix it manually, nothing was written.`)
    return false
  }
  // Fresh machine: seed base settings from the repo template.
  let current: Record<string, unknown>
  if (read.missing) {
    const seed = readJsonSafe(fromRepo('./config/opencode/opencode.jsonc'))
    current = !seed.missing && !seed.corrupt ? structuredClone(seed.data) : {}
  } else {
    current = read.data
  }

  // Merge the mcp section, preserving local custom servers
  current.mcp = mergeServers(current.mcp, mcpConfig.mcp ?? {}, retiredFor('opencode'))

  writeJson(opencodePath, current)
  console.log('  → Restart OpenCode')
  return true
}

function installAntigravity(): boolean {
  const { antigravity: antigravityPath } = getTargets()
  const mcpRead = readJsonSafe(fromRepo('./mcp/antigravity.json'))
  if (mcpRead.missing || mcpRead.corrupt) {
    console.error('  ✗ ./mcp/antigravity.json is missing or invalid. Run "bun run build" first.')
    return false
  }
  const mcpConfig = mcpRead.data
  const read = readJsonSafe(antigravityPath)

  if (read.corrupt) {
    console.error(`  ✗ ${antigravityPath} is not valid JSON. Fix it manually, nothing was written.`)
    return false
  }
  const current = read.data

  // Merge mcpServers, preserving local custom servers
  current.mcpServers = mergeServers(current.mcpServers, mcpConfig.mcpServers ?? {}, retiredFor('antigravity'))

  writeJson(antigravityPath, current)
  console.log('  → Restart Antigravity (or reload MCP servers)')
  return true
}

function installOmp(): boolean {
  const { omp: ompPath } = getTargets()
  const mcpRead = readJsonSafe(fromRepo('./mcp/omp.json'))
  if (mcpRead.missing || mcpRead.corrupt) {
    console.error('  ✗ ./mcp/omp.json is missing or invalid. Run "bun run build" first.')
    return false
  }
  const mcpConfig = mcpRead.data
  const read = readJsonSafe(ompPath)

  if (read.corrupt) {
    console.error(`  ✗ ${ompPath} is not valid JSON. Fix it manually, nothing was written.`)
    return false
  }
  const current = read.data

  current.mcpServers = mergeServers(current.mcpServers, mcpConfig.mcpServers ?? {}, retiredFor('omp'))

  writeJson(ompPath, current)
  console.log('  → Restart omp (or run "/mcp reload")')
  return true
}

// ── Installers (platform instructions) ───────────────────────────

// Copy a text file only when content differs. Identical destinations
// (including symlinks into this repo) are left untouched, symlinks are
// replaced by regular files, regular files are backed up first.
export function installTextFile(src: string, dst: string) {
  if (!fs.existsSync(src)) {
    console.log(`  ⚠ ${src} not found`)
    return
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  const wanted = fs.readFileSync(src, 'utf-8')
  try {
    if (fs.readFileSync(dst, 'utf-8') === wanted) {
      console.log(`  = ${dst} (unchanged)`)
      return
    }
  } catch {
    // Destination does not exist yet, continue to copy.
  }
  try {
    if (fs.lstatSync(dst).isSymbolicLink()) {
      fs.unlinkSync(dst)
      console.log(`  ↪ replaced symlink with regular file: ${dst}`)
    } else {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      fs.copyFileSync(dst, `${dst}.bak-${stamp}`)
    }
  } catch {
    // No existing file, nothing to back up.
  }
  fs.copyFileSync(src, dst)
  console.log(`  ✓ ${dst}`)
}

function installOpenCodeInstructions() {
  const { opencodeDir } = getTargets()
  installTextFile('./scripts/instructions.md', path.join(opencodeDir, 'AGENTS.md'))
}

function installAntigravityInstructions() {
  const { antigravityDir } = getTargets()
  installTextFile('./scripts/instructions.md', path.join(antigravityDir, 'AGENTS.md'))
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

  if (targets.has('opencode')) {
    console.log('OpenCode:')
    ok = installOpenCode() && ok
    console.log()
  }

  if (targets.has('antigravity')) {
    console.log('Google Antigravity:')
    ok = installAntigravity() && ok
    console.log()
  }

  if (targets.has('omp')) {
    console.log('Oh My Pi (omp):')
    ok = installOmp() && ok
    console.log()
  }

  // ── Platform instructions ─────────────────────────────────────
  console.log('Platform instructions (~/.config/opencode/AGENTS.md, ~/.gemini/AGENTS.md):')
  installOpenCodeInstructions()
  installAntigravityInstructions()
  console.log()

  if (!ok) {
    console.error('Some installs failed, see errors above.')
    process.exit(1)
  }
  console.log('Done!')
}

// Import-safe entrypoint: importing this module from tests must not
// install anything. tsx and bun both expose the entry script as
// process.argv[1], so compare it against this file.
function isMain(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href
  } catch {
    return false
  }
}

if (isMain()) main()
