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

// JS→TS extension remapping for TypeScript ESM projects that write `.js` imports
const JS_TO_TS: Record<string, string[]> = {
  '.js':  ['.ts', '.tsx'],
  '.jsx': ['.tsx', '.jsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
}

/**
 * Attempts to resolve a relative specifier to an absolute file path.
 * Handles:
 *  - exact paths              ./foo.ts
 *  - TS ESM remapped          ./foo.js  → ./foo.ts (TypeScript ESM convention)
 *  - extension-less           ./foo     → tries .ts, .tsx, …
 *  - directory index          ./foo/    → ./foo/index.ts, …
 */
async function resolveRelative(specifier: string, fromFile: string): Promise<string | undefined> {
  const base = resolve(dirname(fromFile), specifier)
  const ext  = extname(base)

  if (ext !== '') {
    // 1a. Try as-is (e.g. import './foo.ts' directly)
    if (await exists(base)) return base

    // 1b. TypeScript ESM remapping: ./foo.js → ./foo.ts
    const tsAlternatives = JS_TO_TS[ext]
    if (tsAlternatives) {
      const stem = base.slice(0, -ext.length)
      for (const tsExt of tsAlternatives) {
        const candidate = stem + tsExt
        if (await exists(candidate)) return candidate
      }
    }

    return undefined
  }

  // 2. Extension-less: try appending each supported extension
  for (const tryExt of RESOLVE_ORDER) {
    const candidate = base + tryExt
    if (await exists(candidate)) return candidate
  }

  // 3. Directory index: ./foo → ./foo/index.ts, …
  if (basename(base) !== 'index') {
    for (const tryExt of RESOLVE_ORDER) {
      const candidate = resolve(base, `index${tryExt}`)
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
