import { resolve, extname } from 'node:path'
import type { DependencyGraph, GraphEdge } from './graph.js'

export interface ImpactResult {
  /** The resolved absolute path of the target file */
  target: string
  /** Display label (relative path) */
  targetLabel: string
  /**
   * Files that transitively depend on the target.
   * Changing the target may break all of these.
   */
  upstream: ImpactFile[]
  /**
   * Files that the target transitively depends on.
   * Useful for understanding what the target pulls in.
   */
  downstream: ImpactFile[]
}

export interface ImpactFile {
  /** Absolute path */
  id: string
  /** Path relative to rootDir */
  label: string
  /** How many hops away from the target (1 = direct) */
  depth: number
}

// ---------------------------------------------------------------------------
// Resolution helpers
// ---------------------------------------------------------------------------

const JS_TO_TS: Record<string, string> = {
  '.js': '.ts', '.jsx': '.tsx', '.mjs': '.mts', '.cjs': '.cts',
}

/**
 * Given a user-supplied path (may be relative to cwd, may use .js extension),
 * find the matching node id in the graph.
 */
export function resolveTargetInGraph(
  input: string,
  graph: DependencyGraph,
): string | undefined {
  const abs = resolve(input)

  // 1. Exact match
  if (graph.nodes.has(abs)) return abs

  // 2. TypeScript ESM remapping: foo.js → foo.ts
  const ext = extname(abs)
  const tsAlt = JS_TO_TS[ext]
  if (tsAlt) {
    const remapped = abs.slice(0, -ext.length) + tsAlt
    if (graph.nodes.has(remapped)) return remapped
  }

  // 3. Fuzzy match by label suffix — lets users type just "auth.ts" or "src/auth.ts"
  const normalised = input.replace(/\\/g, '/')
  for (const [id, node] of graph.nodes) {
    if (node.label === normalised || node.label.endsWith('/' + normalised)) {
      return id
    }
  }

  return undefined
}

// ---------------------------------------------------------------------------
// BFS traversal
// ---------------------------------------------------------------------------

function buildAdjacency(edges: GraphEdge[]): Map<string, string[]> {
  const adj = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.to.startsWith('external:')) continue
    if (!adj.has(edge.from)) adj.set(edge.from, [])
    adj.get(edge.from)!.push(edge.to)
  }
  return adj
}

function buildReverseAdjacency(edges: GraphEdge[]): Map<string, string[]> {
  const radj = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.to.startsWith('external:')) continue
    if (!radj.has(edge.to)) radj.set(edge.to, [])
    radj.get(edge.to)!.push(edge.from)
  }
  return radj
}

function bfs(
  start: string,
  adjacency: Map<string, string[]>,
  graph: DependencyGraph,
): ImpactFile[] {
  const visited = new Map<string, number>() // id → depth
  const queue: Array<{ id: string; depth: number }> = [{ id: start, depth: 0 }]

  while (queue.length > 0) {
    const item = queue.shift()!
    if (visited.has(item.id)) continue
    visited.set(item.id, item.depth)

    for (const neighbour of adjacency.get(item.id) ?? []) {
      if (!visited.has(neighbour)) {
        queue.push({ id: neighbour, depth: item.depth + 1 })
      }
    }
  }

  // Remove the start node itself, sort by depth then label
  return [...visited.entries()]
    .filter(([id]) => id !== start)
    .map(([id, depth]) => ({
      id,
      label: graph.nodes.get(id)?.label ?? id,
      depth,
    }))
    .sort((a, b) => a.depth - b.depth || a.label.localeCompare(b.label))
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Computes the full impact of changing a single file.
 *
 * @param target  - Absolute node id (use resolveTargetInGraph() to get it)
 * @param graph   - The dependency graph
 */
export function computeImpact(target: string, graph: DependencyGraph): ImpactResult {
  const node = graph.nodes.get(target)
  if (!node) throw new Error(`Node not found in graph: ${target}`)

  const adj  = buildAdjacency(graph.edges)
  const radj = buildReverseAdjacency(graph.edges)

  const upstream   = bfs(target, radj, graph)  // who depends on us
  const downstream = bfs(target, adj,  graph)  // what we depend on

  return {
    target,
    targetLabel: node.label,
    upstream,
    downstream,
  }
}
