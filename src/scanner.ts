import { readdir, stat } from 'node:fs/promises'
import { join, extname, relative } from 'node:path'

const SUPPORTED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])

const DEFAULT_IGNORE = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.git',
  '.next',
  '.nuxt',
  '.turbo',
  'out',
])

export interface ScanOptions {
  /** Directories to skip. Merged with the default ignore list. */
  ignore?: string[]
}

/**
 * Recursively collects all supported source files under `rootDir`.
 * Returns absolute paths sorted alphabetically.
 */
export async function scanFiles(rootDir: string, options: ScanOptions = {}): Promise<string[]> {
  const extraIgnore = new Set(options.ignore ?? [])
  const results: string[] = []

  async function walk(dir: string): Promise<void> {
    let entries: import('node:fs').Dirent<string>[]

    try {
      entries = await readdir(dir, { withFileTypes: true, encoding: 'utf8' })
    } catch {
      // Directory is unreadable — skip silently
      return
    }

    for (const entry of entries) {
      const fullPath = join(dir, entry.name)

      if (entry.isDirectory()) {
        if (!DEFAULT_IGNORE.has(entry.name) && !extraIgnore.has(entry.name)) {
          await walk(fullPath)
        }
        continue
      }

      if (entry.isFile() && SUPPORTED_EXTENSIONS.has(extname(entry.name))) {
        results.push(fullPath)
      }
    }
  }

  // Make sure rootDir actually exists and is a directory
  const info = await stat(rootDir)
  if (!info.isDirectory()) {
    throw new Error(`Expected a directory but got: ${rootDir}`)
  }

  await walk(rootDir)
  results.sort()
  return results
}

/**
 * Returns paths relative to `rootDir` for nicer display.
 */
export function toRelativePaths(files: string[], rootDir: string): string[] {
  return files.map((f) => relative(rootDir, f))
}
