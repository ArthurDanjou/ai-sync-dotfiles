/**
 * Source of truth for all MCP servers.
 *
 * To add a new server, add an entry to the `servers` array below.
 * Then run `bun run build` to regenerate platform configs.
 *
 * Environment variables holding secrets are referenced via `process.env`
 * so they can be sourced from your shell or a .env file without being
 * hardcoded in the repository.
 */

export type McpPlatform =
  | 'zed'
  | 'claude'
  | 'claudeCode'
  | 'opencode'
  | 'codex'
  | 'antigravity'
  | 'omp'
  | 'tern'

export interface McpServerDefinition {
  /** Unique identifier for the server (used as the key in configs) */
  name: string
  /** Connection type */
  type: 'stdio' | 'remote'
  /**
   * For stdio: the main command (e.g. "bunx", "uvx", "npx", or a direct binary path).
   * For remote: not used.
   */
  command?: string
  /**
   * For stdio: arguments passed to the command.
   * For remote: not used.
   */
  args?: string[]
  /**
   * For remote: the SSE endpoint URL.
   * For stdio: not used.
   */
  url?: string
  /**
   * For remote: HTTP headers baked into configs that support them
   * (OpenCode, Claude Code). Dropped when every value is empty.
   * For stdio: not used.
   */
  headers?: Record<string, string>
  /**
   * For remote: runtime env var holding a bearer token (Codex only,
   * emitted as `bearer_token_env_var`). The variable must exist in the
   * process environment when Codex runs. Other platforms ignore it.
   */
  bearerTokenEnv?: string
  /**
   * Environment variables injected when launching the server.
   * Values are fallbacks; set the corresponding env var at runtime to override.
   */
  env?: Record<string, string>
  /** Whether the server is enabled by default (OpenCode, omp and Tern) */
  enabled?: boolean
  /**
   * Install profiles this server belongs to, e.g. ['local'] for a
   * server backed by a Mac binary or a Mac-local service. A server
   * without profiles ships in every profile, including the server
   * profile used by install-server.ts.
   */
  profiles?: string[]
  /**
   * Platforms that should not emit this server, e.g. ['omp'] when a
   * native tool covers the same capability. Install also removes the
   * server from that platform's live config.
   */
  excludedPlatforms?: McpPlatform[]
}

/**
 * The one and only list of MCP servers.
 * Edit this file, then run `bun run build` to regenerate everything.
 */
export const servers: McpServerDefinition[] = [
  // ───── stdio servers ─────

  {
    name: 'firecrawl',
    type: 'stdio',
    command: 'bunx',
    args: ['-y', 'firecrawl-mcp'],
    env: {
      FIRECRAWL_API_KEY: process.env.FIRECRAWL_API_KEY ?? '',
    },
    enabled: false,
  },
  {
    name: 'arxiv',
    type: 'stdio',
    command: 'bunx',
    args: ['-y', '@fre4x/arxiv'],
    enabled: true,
  },
  {
    name: 'zotero',
    type: 'stdio',
    command: `${process.env.HOME ?? '~'}/.local/bin/zotero-mcp`,
    profiles: ['local'],
    env: {
      ZOTERO_LOCAL: 'true',
      ZOTERO_API_KEY: process.env.ZOTERO_API_KEY ?? '',
      ZOTERO_LIBRARY_ID: process.env.ZOTERO_LIBRARY_ID ?? '0',
    },
    enabled: true,
  },
  {
    name: 'proxmox',
    type: 'stdio',
    command: 'bunx',
    args: ['-y', '@bldg-7/proxmox-mcp'],
    profiles: ['local'],
    env: {
      PROXMOX_HOST: process.env.PROXMOX_HOST ?? '',
      PROXMOX_PORT: process.env.PROXMOX_PORT ?? '',
      PROXMOX_USER: process.env.PROXMOX_USER ?? '',
      PROXMOX_TOKEN_NAME: process.env.PROXMOX_TOKEN_NAME ?? '',
      PROXMOX_TOKEN_VALUE: process.env.PROXMOX_TOKEN_VALUE ?? '',
      PROXMOX_SSL_MODE: process.env.PROXMOX_SSL_MODE ?? '',
      PROXMOX_ALLOW_ELEVATED: process.env.PROXMOX_ALLOW_ELEVATED ?? '',
    },
    enabled: true,
  },

  {
    name: 'artmusic',
    type: 'stdio',
    command: 'uvx',
    profiles: ['local'],
    args: [
      '--from',
      'git+https://github.com/davidpadbury/music-assistant-mcp',
      'music-assistant-mcp',
    ],
    env: {
      MUSIC_ASSISTANT_URL: process.env.MUSIC_ASSISTANT_URL ?? '',
      MUSIC_ASSISTANT_TOKEN: process.env.MUSIC_ASSISTANT_TOKEN ?? '',
    },
    enabled: true,
  },

  {
    name: 'artnotes',
    type: 'stdio',
    command: 'uvx',
    args: ['mcp-obsidian'],
    profiles: ['local'],
    excludedPlatforms: ['omp'], // omp uses native vault:// via Obsidian CLI
    env: {
      OBSIDIAN_API_KEY: process.env.OBSIDIAN_API_KEY ?? '',
      OBSIDIAN_HOST: process.env.OBSIDIAN_HOST ?? '',
      OBSIDIAN_PORT: process.env.OBSIDIAN_PORT ?? '',
    },
    enabled: true,
  },

  {
    name: 'artmeal',
    type: 'stdio',
    command: 'uvx',
    args: [
      '--from',
      'git+https://github.com/rldiao/mealie-mcp-server',
      'mealie-mcp-server',
    ],
    env: {
      MEALIE_BASE_URL: process.env.MEALIE_BASE_URL ?? '',
      MEALIE_API_KEY: process.env.MEALIE_API_KEY ?? '',
    },
    enabled: true,
  },

  {
    name: 'cap',
    type: 'stdio',
    command: '/Applications/Cap.app/Contents/MacOS/cap-cli',
    args: ['mcp', 'serve', '--studio'],
    profiles: ['local'],
    enabled: true,
  },

  // ───── remote (SSE) servers ─────

  {
    name: 'context7',
    type: 'remote',
    url: 'https://mcp.context7.com/mcp',
    enabled: true,
  },
  {
    name: 'grep_app',
    type: 'remote',
    url: 'https://mcp.grep.app',
    enabled: true,
  },
  {
    name: 'arthome',
    type: 'remote',
    url: process.env.ARTHOME_MCP_URL ?? '',
    enabled: true,
  },
  {
    name: 'artmedia',
    type: 'remote',
    url: process.env.ARTMEDIA_MCP_URL ?? '',
    headers: {
      Authorization: process.env.ARTMEDIA_MCP_TOKEN
        ? `Bearer ${process.env.ARTMEDIA_MCP_TOKEN}`
        : '',
    },
    bearerTokenEnv: 'ARTMEDIA_MCP_TOKEN',
    enabled: true,
  },
  {
    name: 'cloudflare-docs',
    type: 'remote',
    url: 'https://docs.mcp.cloudflare.com/mcp',
    enabled: false,
  },
]

/**
 * Names this repository used to manage and no longer defines, because
 * they were renamed or dropped. Install deletes them from client configs
 * so a rename does not leave two entries for the same server behind.
 * Add a name here when you remove or rename an entry from `servers`.
 */
export const retiredServers: string[] = [
  'karakeep', // dropped, replaced by artnotes
  'obsidian', // dropped, replaced by artnotes
  'music-assistant', // renamed artmusic
  'arr-mcp', // renamed artmedia
  'oleafly', // dropped
  'homelable', // dropped
  'filesystem', // native read/write/edit/glob/grep/find in omp
  'sequential-thinking', // built-in reasoning
  'fetch', // native read for URLs and web_search in omp
  'time', // shell date
  'github', // native github tool (gh wrapper) in omp
]

/**
 * Servers that exist for the given install profile. A server without
 * profiles ships everywhere; one with profiles only ships when the
 * list contains the requested profile.
 */
export function serversForProfile(
  all: McpServerDefinition[],
  profile: string,
): McpServerDefinition[] {
  return all.filter(s => !s.profiles || s.profiles.includes(profile))
}

/** Server names that should be removed from the given platform's live config. */
export function excludedServersForPlatform(platform: McpPlatform): string[] {
  return servers
    .filter(s => s.excludedPlatforms?.includes(platform))
    .map(s => s.name)
}
