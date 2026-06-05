import { resolve, dirname, extname, basename } from 'node:path'
import { access } from 'node:fs/promises'
import type { ImportRecord } from './parser.js'

export interface Dependency {
  /** Absolute path of the importing file */
  from: string
  /** Absolute path of the imported file (undefined for external/unresolved) */
  to: string | undefined
  /** Original specifier string */
  specifier: string
  /** Whether the target is an external package (not a relative path) */
  external: boolean
}

// Extensions tried when a relative import has no extension
const RESOLVE_ORDER = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']

/**
 * Attempts to resolve a relative specifier to an absolute file path.
 * Handles:
 *  - exact paths        ./foo.ts
 *  - extension-less     ./foo  → tries .ts, .tsx, …
 *  - directory index    ./foo/ → ./foo/index.ts, …
 */
async function resolveRelative(specifier: string, fromFile: string): Promise<string | undefined> {
  const base = resolve(dirname(fromFile), specifier)

  // 1. Try the specifier as-is (already has an extension)
  if (extname(base) !== '') {
    if (await exists(base)) return base
  }

  // 2. Try appending each supported extension
  for (const ext of RESOLVE_ORDER) {
    const candidate = base + ext
    if (await exists(candidate)) return candidate
  }

  // 3. Try as a directory with an index file
  const name = basename(base)
  // avoid double-appending if the specifier already ends in "index"
  if (name !== 'index') {
    for (const ext of RESOLVE_ORDER) {
      const candidate = resolve(base, `index${ext}`)
      if (await exists(candidate)) return candidate
    }
  }

  return undefined
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

/**
 * Converts raw ImportRecords into resolved Dependency objects.
 */
export async function extractDependencies(imports: ImportRecord[]): Promise<Dependency[]> {
  const deps: Dependency[] = []

  for (const imp of imports) {
    if (!imp.isRelative) {
      deps.push({ from: imp.sourceFile, to: undefined, specifier: imp.moduleSpecifier, external: true })
      continue
    }

    const resolvedTo = await resolveRelative(imp.moduleSpecifier, imp.sourceFile)
    deps.push({
      from: imp.sourceFile,
      to: resolvedTo,
      specifier: imp.moduleSpecifier,
      external: false,
    })
  }

  return deps
}
