import { relative } from 'node:path'
import { minimatch } from 'minimatch'
import type { Dependency } from './extractor.js'

export interface GraphNode {
  id: string        // absolute path
  label: string     // path relative to rootDir
  external: boolean
}

export interface GraphEdge {
  from: string      // node id
  to: string        // node id
  specifier: string
}

/**
 * How a file that has no incoming edges is classified.
 *
 * - `entry`        Matched a known entry-point glob (cli, index, test, config…).
 *                  These are intentional roots — not dead code.
 * - `unreferenced` Not matched by any entry-point pattern and never imported.
 *                  Genuinely suspicious — likely dead code.
 * - `isolated`     Has no edges at all (neither imports nor is imported).
 *                  Most suspicious — orphaned file with no connections.
 */
export type UnreferencedKind = 'entry' | 'unreferenced' | 'isolated'

export interface UnreferencedFile {
  /** Absolute path */
  id: string
  /** Path relative to rootDir */
  label: string
  kind: UnreferencedKind
  /** Which glob pattern matched (only set when kind === 'entry') */
  matchedPattern?: string
}

export interface ArchitectureViolation {
  from: string         // absolute path
  fromLabel: string    // relative path
  to: string           // absolute path
  toLabel: string      // relative path
  fromLayer: string
  toLayer: string
  ruleType: 'disallow' | 'allowOnly'
}

export interface DependencyGraph {
  nodes: Map<string, GraphNode>
  edges: GraphEdge[]
  /**
   * All files that have no incoming internal edges, classified by kind.
   * Use `.filter(f => f.kind === 'unreferenced' || f.kind === 'isolated')`
   * to get only genuine dead-code candidates.
   */
  unreferencedFiles: UnreferencedFile[]
  /** Circular dependency chains */
  cycles: string[][]
  /** Architecture rule violations */
  violations: ArchitectureViolation[]
  /**
   * The entry-point glob patterns that were used during classification.
   * Included so callers can display which patterns are active.
   */
  entryPatterns: string[]
}

// ---------------------------------------------------------------------------
// Default entry-point patterns
// These cover the most common "root" file types that are never imported by
// other source files but are clearly intentional.
// ---------------------------------------------------------------------------

export const DEFAULT_ENTRY_PATTERNS: string[] = [
  // Test files (Jest, Vitest, Mocha, etc.)
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/*.test.js',
  '**/*.test.jsx',
  '**/*.spec.ts',
  '**/*.spec.tsx',
  '**/*.spec.js',
  '**/*.spec.jsx',
  '**/__tests__/**',

  // Tool config files (never imported by app code)
  '**/*.config.ts',
  '**/*.config.mts',
  '**/*.config.js',
  '**/*.config.mjs',
  '**/*.config.cjs',

  // Common script / tooling directories
  'scripts/**',
  'bin/**',

  // CLI entry points by convention
  '**/cli.ts',
  '**/cli.js',
  '**/cli.mjs',
  '**/main.ts',
  '**/main.js',
  '**/main.mjs',

  // Library / package entry points
  '**/index.ts',
  '**/index.tsx',
  '**/index.js',
  '**/index.mjs',
]

// ---------------------------------------------------------------------------
// Graph builder
// ---------------------------------------------------------------------------

export interface BuildGraphOptions {
  /**
   * Glob patterns (relative to rootDir) that identify intentional entry points.
   * Merged with DEFAULT_ENTRY_PATTERNS unless `replaceDefaultEntryPatterns` is true.
   */
  entryPatterns?: string[]
  /**
   * When true, use only the provided `entryPatterns` and skip the defaults.
   * Useful when the caller wants full control.
   */
  replaceDefaultEntryPatterns?: boolean
}

/**
 * Builds a dependency graph from a set of resolved dependencies.
 *
 * @param deps      - Resolved dependencies from extractDependencies()
 * @param allFiles  - All scanned source files (ensures isolated files appear in the graph)
 * @param rootDir   - Project root used for computing display labels
 * @param options   - Entry point patterns and other build options
 */
export function buildGraph(
  deps: Dependency[],
  allFiles: string[],
  rootDir: string,
  options: BuildGraphOptions = {},
): DependencyGraph {
  const nodes = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []

  // Add all scanned files as nodes first so isolated files are included
  for (const file of allFiles) {
    nodes.set(file, { id: file, label: relative(rootDir, file), external: false })
  }

  // Process edges
  for (const dep of deps) {
    if (!nodes.has(dep.from)) {
      nodes.set(dep.from, { id: dep.from, label: relative(rootDir, dep.from), external: false })
    }

    if (dep.external || dep.to === undefined) {
      const extId = `external:${dep.specifier}`
      if (!nodes.has(extId)) {
        nodes.set(extId, { id: extId, label: dep.specifier, external: true })
      }
      edges.push({ from: dep.from, to: extId, specifier: dep.specifier })
    } else {
      if (!nodes.has(dep.to)) {
        nodes.set(dep.to, { id: dep.to, label: relative(rootDir, dep.to), external: false })
      }
      edges.push({ from: dep.from, to: dep.to, specifier: dep.specifier })
    }
  }

  // Build set of files that have at least one incoming internal edge
  const importedIds = new Set<string>()
  for (const edge of edges) {
    if (!edge.to.startsWith('external:')) {
      importedIds.add(edge.to)
    }
  }

  // Build set of files that have at least one outgoing edge (imports something)
  const hasOutgoing = new Set<string>()
  for (const edge of edges) {
    hasOutgoing.add(edge.from)
  }

  // Resolve active entry patterns
  const customPatterns = options.entryPatterns ?? []
  const activePatterns = options.replaceDefaultEntryPatterns
    ? customPatterns
    : [...DEFAULT_ENTRY_PATTERNS, ...customPatterns]

  // Classify every internal file that has no incoming edges
  const unreferencedFiles: UnreferencedFile[] = []

  for (const [id, node] of nodes) {
    if (id.startsWith('external:')) continue
    if (importedIds.has(id)) continue  // has incoming edges → referenced, skip

    const label = node.label
    const noOutgoing = !hasOutgoing.has(id)

    // Check entry-point patterns against the relative label
    const matchedPattern = activePatterns.find((p) => minimatch(label, p, { dot: true }))

    if (matchedPattern !== undefined) {
      unreferencedFiles.push({ id, label, kind: 'entry', matchedPattern })
    } else if (noOutgoing) {
      unreferencedFiles.push({ id, label, kind: 'isolated' })
    } else {
      unreferencedFiles.push({ id, label, kind: 'unreferenced' })
    }
  }

  // Sort: dead code first (unreferenced, isolated), then entries — all alphabetical within group
  const kindOrder: Record<UnreferencedKind, number> = { unreferenced: 0, isolated: 1, entry: 2 }
  unreferencedFiles.sort((a, b) => {
    const ko = kindOrder[a.kind] - kindOrder[b.kind]
    return ko !== 0 ? ko : a.label.localeCompare(b.label)
  })

  const cycles = detectCycles(nodes, edges)

  return { nodes, edges, unreferencedFiles, cycles, violations: [], entryPatterns: activePatterns }
}

// ---------------------------------------------------------------------------
// Backward-compat helpers (used by existing code / tests)
// ---------------------------------------------------------------------------

/** Files with zero edges at all (isolated). Subset of unreferencedFiles. */
export function getIsolatedNodes(graph: DependencyGraph): string[] {
  return graph.unreferencedFiles.filter((f) => f.kind === 'isolated').map((f) => f.id)
}

/** Files never imported and not matching entry patterns. The real dead code. */
export function getDeadFiles(graph: DependencyGraph): UnreferencedFile[] {
  return graph.unreferencedFiles.filter((f) => f.kind === 'unreferenced' || f.kind === 'isolated')
}

// ---------------------------------------------------------------------------
// Cycle detection
// ---------------------------------------------------------------------------

function detectCycles(nodes: Map<string, GraphNode>, edges: GraphEdge[]): string[][] {
  const adj = new Map<string, string[]>()
  for (const node of nodes.keys()) {
    if (!node.startsWith('external:')) adj.set(node, [])
  }
  for (const edge of edges) {
    if (edge.to.startsWith('external:')) continue
    adj.get(edge.from)?.push(edge.to)
  }

  const visited = new Set<string>()
  const inStack = new Set<string>()
  const foundCycles: string[][] = []

  function dfs(node: string, path: string[]): void {
    if (inStack.has(node)) {
      const cycleStart = path.indexOf(node)
      foundCycles.push([...path.slice(cycleStart), node])
      return
    }
    if (visited.has(node)) return

    visited.add(node)
    inStack.add(node)
    path.push(node)

    for (const neighbor of adj.get(node) ?? []) {
      dfs(neighbor, path)
    }

    path.pop()
    inStack.delete(node)
  }

  for (const node of adj.keys()) {
    if (!visited.has(node)) {
      dfs(node, [])
    }
  }

  return foundCycles
}
