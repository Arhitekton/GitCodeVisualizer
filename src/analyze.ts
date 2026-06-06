import { resolve } from 'node:path'
import { scanFiles } from './scanner.js'
import { parseImports } from './parser.js'
import { extractDependencies } from './extractor.js'
import { buildGraph } from './graph.js'
import type { DependencyGraph } from './graph.js'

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
}

/**
 * Full analysis pipeline:
 *  1. Scan for source files
 *  2. Parse imports from each file
 *  3. Resolve relative imports to absolute paths
 *  4. Build and classify the dependency graph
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

  return graph
}
