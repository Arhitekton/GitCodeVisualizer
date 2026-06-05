import { relative } from 'node:path'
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

export interface DependencyGraph {
  nodes: Map<string, GraphNode>
  edges: GraphEdge[]
  /** Files that were scanned but have no imports or importers */
  isolatedNodes: string[]
  /** Circular dependency chains */
  cycles: string[][]
}

/**
 * Builds a dependency graph from a set of resolved dependencies.
 *
 * @param deps      - Resolved dependencies from extractDependencies()
 * @param allFiles  - All scanned source files (ensures isolated files appear in the graph)
 * @param rootDir   - Project root used for computing display labels
 */
export function buildGraph(deps: Dependency[], allFiles: string[], rootDir: string): DependencyGraph {
  const nodes = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []

  // Add all scanned files as nodes first so isolated files are included
  for (const file of allFiles) {
    nodes.set(file, { id: file, label: relative(rootDir, file), external: false })
  }

  // Process edges
  for (const dep of deps) {
    // Ensure the source node exists (it should, but be defensive)
    if (!nodes.has(dep.from)) {
      nodes.set(dep.from, { id: dep.from, label: relative(rootDir, dep.from), external: false })
    }

    if (dep.external || dep.to === undefined) {
      // External or unresolved — add a virtual node for the package name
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

  // Detect isolated nodes (no edges at all)
  const connectedIds = new Set<string>()
  for (const edge of edges) {
    connectedIds.add(edge.from)
    connectedIds.add(edge.to)
  }
  const isolatedNodes = [...nodes.keys()].filter(
    (id) => !id.startsWith('external:') && !connectedIds.has(id),
  )

  // Detect cycles using DFS
  const cycles = detectCycles(nodes, edges)

  return { nodes, edges, isolatedNodes, cycles }
}

// ---------------------------------------------------------------------------
// Cycle detection
// ---------------------------------------------------------------------------

function detectCycles(nodes: Map<string, GraphNode>, edges: GraphEdge[]): string[][] {
  // Build adjacency list (skip external virtual nodes)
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
      // Found a cycle — slice the path to just the cycle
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
