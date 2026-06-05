import { describe, it, expect } from 'vitest'
import { buildGraph } from './graph.js'
import type { Dependency } from './extractor.js'

const ROOT = '/project'

function dep(from: string, to: string | undefined, specifier: string, external = false): Dependency {
  return { from: `${ROOT}/${from}`, to: to ? `${ROOT}/${to}` : undefined, specifier, external }
}

describe('buildGraph', () => {
  it('creates nodes for all scanned files', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`]
    const graph = buildGraph([], files, ROOT)
    expect(graph.nodes.has(`${ROOT}/a.ts`)).toBe(true)
    expect(graph.nodes.has(`${ROOT}/b.ts`)).toBe(true)
  })

  it('creates edges for internal dependencies', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`]
    const deps = [dep('a.ts', 'b.ts', './b')]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.edges).toHaveLength(1)
    expect(graph.edges[0]?.from).toBe(`${ROOT}/a.ts`)
    expect(graph.edges[0]?.to).toBe(`${ROOT}/b.ts`)
  })

  it('marks files with no edges as isolated', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/orphan.ts`]
    const deps = [dep('a.ts', 'b.ts', './b')]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.isolatedNodes).toContain(`${ROOT}/orphan.ts`)
    expect(graph.isolatedNodes).not.toContain(`${ROOT}/a.ts`)
  })

  it('creates virtual nodes for external packages', () => {
    const files = [`${ROOT}/a.ts`]
    const externalDep: Dependency = { from: `${ROOT}/a.ts`, to: undefined, specifier: 'commander', external: true }
    const graph = buildGraph([externalDep], files, ROOT)
    expect(graph.nodes.has('external:commander')).toBe(true)
    expect(graph.nodes.get('external:commander')?.external).toBe(true)
  })

  it('detects direct cycles', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`]
    const deps = [
      dep('a.ts', 'b.ts', './b'),
      dep('b.ts', 'a.ts', './a'),
    ]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.cycles.length).toBeGreaterThan(0)
  })

  it('detects transitive cycles', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/c.ts`]
    const deps = [
      dep('a.ts', 'b.ts', './b'),
      dep('b.ts', 'c.ts', './c'),
      dep('c.ts', 'a.ts', './a'),
    ]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.cycles.length).toBeGreaterThan(0)
    const cycleFlat = graph.cycles.flat()
    expect(cycleFlat.some((id) => id.endsWith('a.ts'))).toBe(true)
    expect(cycleFlat.some((id) => id.endsWith('b.ts'))).toBe(true)
    expect(cycleFlat.some((id) => id.endsWith('c.ts'))).toBe(true)
  })

  it('reports no cycles for acyclic graphs', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/c.ts`]
    const deps = [
      dep('a.ts', 'b.ts', './b'),
      dep('b.ts', 'c.ts', './c'),
    ]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.cycles).toHaveLength(0)
  })

  it('uses relative labels for display', () => {
    const files = [`${ROOT}/src/service.ts`]
    const graph = buildGraph([], files, ROOT)
    expect(graph.nodes.get(`${ROOT}/src/service.ts`)?.label).toBe('src/service.ts')
  })
})
