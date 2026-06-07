import { minimatch } from 'minimatch'
import type { DependencyGraph, ArchitectureViolation } from './graph.js'

export interface ArchitectureRules {
  /**
   * Defines logical layers as glob patterns.
   * Key: layer name, Value: glob pattern (or array of glob patterns)
   */
  layers: Record<string, string | string[]>
  /**
   * Rules that prohibit dependencies between layers.
   */
  rules: ArchitectureRule[]
}

export interface ArchitectureRule {
  /** The source layer name */
  from: string
  /** Layer names that 'from' is NOT allowed to depend on */
  disallow?: string[]
  /** Layer names that 'from' is ONLY allowed to depend on (exclusive) */
  allowOnly?: string[]
}

/**
 * Validates a dependency graph against architectural rules.
 */
export function validateArchitecture(
  graph: DependencyGraph,
  rules: ArchitectureRules,
): ArchitectureViolation[] {
  const violations: ArchitectureViolation[] = []

  // 1. Map every node to a layer (if any)
  const nodeToLayer = new Map<string, string>()

  for (const [id, node] of graph.nodes) {
    if (node.external) continue

    for (const [layerName, pattern] of Object.entries(rules.layers)) {
      const patterns = Array.isArray(pattern) ? pattern : [pattern]
      const isMatch = patterns.some((p) => minimatch(node.label, p, { dot: true }))

      if (isMatch) {
        // If a node matches multiple layers, the first one wins (or we could support multiple)
        nodeToLayer.set(id, layerName)
        break
      }
    }
  }

  // 2. Check edges
  for (const edge of graph.edges) {
    if (edge.to.startsWith('external:')) continue

    const fromLayer = nodeToLayer.get(edge.from)
    const toLayer   = nodeToLayer.get(edge.to)

    // Only validate if both ends belong to a defined layer
    if (!fromLayer || !toLayer) continue

    // Find rules for the 'from' layer
    const layerRules = rules.rules.filter((r) => r.from === fromLayer)

    for (const rule of layerRules) {
      // Check disallow
      if (rule.disallow && rule.disallow.includes(toLayer)) {
        violations.push({
          from: edge.from,
          fromLabel: graph.nodes.get(edge.from)?.label ?? edge.from,
          to: edge.to,
          toLabel: graph.nodes.get(edge.to)?.label ?? edge.to,
          fromLayer,
          toLayer,
          ruleType: 'disallow',
        })
      }

      // Check allowOnly
      if (rule.allowOnly && !rule.allowOnly.includes(toLayer) && fromLayer !== toLayer) {
        violations.push({
          from: edge.from,
          fromLabel: graph.nodes.get(edge.from)?.label ?? edge.from,
          to: edge.to,
          toLabel: graph.nodes.get(edge.to)?.label ?? edge.to,
          fromLayer,
          toLayer,
          ruleType: 'allowOnly',
        })
      }
    }
  }

  return violations
}
