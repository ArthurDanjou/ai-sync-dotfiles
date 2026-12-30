import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** True when the calling module is the entry script. */
export function isMain(importMetaUrl: string): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return importMetaUrl === pathToFileURL(path.resolve(entry)).href
  } catch {
    return false
  }
}
