import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { scanFiles } from './scanner.js'
import { parseImports } from './parser.js'
import { extractDependencies } from './extractor.js'
import { buildGraph } from './graph.js'
import { validateArchitecture } from './validator.js'
import type { DependencyGraph } from './graph.js'
import type { ArchitectureRules } from './validator.js'

export interface AnalyzeOptions {
  /** Additional directories to ignore during file scanning */
  ignore?: string[]
  /**
   * Extra glob patterns (relative to the scanned directory) that identify
   * intentional entry points. Merged with the built-in defaults.
   * Example: ['src/server.ts', 'workers/**']
   */
  entryPatterns?: string[]
  /**
   * When true, the built-in default entry patterns are not used — only the
   * patterns you provide in `entryPatterns` are active.
   */
  replaceDefaultEntryPatterns?: boolean
  /** Path to architectural rules JSON file */
  rulesPath?: string
}

/**
 * Full analysis pipeline:
 *  1. Scan for source files
 *  2. Parse imports from each file
 *  3. Resolve relative imports to absolute paths
 *  4. Build and classify the dependency graph
 *  5. Validate architecture (optional)
 */
export async function analyze(directory: string, options: AnalyzeOptions = {}): Promise<DependencyGraph> {
  const rootDir = resolve(directory)

  const files = await scanFiles(rootDir, { ignore: options.ignore })
  if (files.length === 0) {
    throw new Error(`No supported source files found in: ${rootDir}`)
  }

  const allImports = (await Promise.all(files.map((f) => parseImports(f)))).flat()
  const deps = await extractDependencies(allImports)

  const graph = buildGraph(deps, files, rootDir, {
    entryPatterns: options.entryPatterns,
    replaceDefaultEntryPatterns: options.replaceDefaultEntryPatterns,
  })

  // Architecture Validation
  if (options.rulesPath) {
    try {
      const content = await readFile(resolve(options.rulesPath), 'utf8')
      const rules = JSON.parse(content) as ArchitectureRules
      graph.violations = validateArchitecture(graph, rules)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(`Failed to load or parse architecture rules from "${options.rulesPath}": ${msg}`)
    }
  }

  return graph
}
