import { resolve } from 'node:path'
import { scanFiles } from './scanner.js'
import { parseImports } from './parser.js'
import { extractDependencies } from './extractor.js'
import { buildGraph } from './graph.js'
import type { DependencyGraph } from './graph.js'

export interface AnalyzeOptions {
  /** Additional directories to ignore during file scanning */
  ignore?: string[]
}

/**
 * Full Phase-1 pipeline:
 *  1. Scan for source files
 *  2. Parse imports from each file
 *  3. Resolve relative imports to absolute paths
 *  4. Build the dependency graph
 */
export async function analyze(directory: string, options: AnalyzeOptions = {}): Promise<DependencyGraph> {
  const rootDir = resolve(directory)

  // 1. File Scanner
  const files = await scanFiles(rootDir, { ignore: options.ignore })
  if (files.length === 0) {
    throw new Error(`No supported source files found in: ${rootDir}`)
  }

  // 2. AST Parser — parse all files in parallel
  const allImports = (await Promise.all(files.map((f) => parseImports(f)))).flat()

  // 3. Dependency Extractor — resolve relative specifiers
  const deps = await extractDependencies(allImports)

  // 4. Graph Builder
  const graph = buildGraph(deps, files, rootDir)

  return graph
}
