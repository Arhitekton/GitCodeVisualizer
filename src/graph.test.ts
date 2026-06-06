import { describe, it, expect } from 'vitest'
import { buildGraph, getDeadFiles, getIsolatedNodes } from './graph.js'
import type { Dependency } from './extractor.js'

const ROOT = '/project'

function dep(from: string, to: string | undefined, specifier: string, external = false): Dependency {
  return { from: `${ROOT}/${from}`, to: to ? `${ROOT}/${to}` : undefined, specifier, external }
}

// Helper: get ids of unreferenced files by kind
function ids(graph: ReturnType<typeof buildGraph>, kind: 'entry' | 'unreferenced' | 'isolated') {
  return graph.unreferencedFiles.filter((f) => f.kind === kind).map((f) => f.id)
}

describe('buildGraph — nodes and edges', () => {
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

  it('creates virtual nodes for external packages', () => {
    const files = [`${ROOT}/a.ts`]
    const externalDep: Dependency = { from: `${ROOT}/a.ts`, to: undefined, specifier: 'commander', external: true }
    const graph = buildGraph([externalDep], files, ROOT)
    expect(graph.nodes.has('external:commander')).toBe(true)
    expect(graph.nodes.get('external:commander')?.external).toBe(true)
  })

  it('uses relative labels for display', () => {
    const files = [`${ROOT}/src/service.ts`]
    const graph = buildGraph([], files, ROOT)
    expect(graph.nodes.get(`${ROOT}/src/service.ts`)?.label).toBe('src/service.ts')
  })
})

describe('buildGraph — cycle detection', () => {
  it('detects direct cycles', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`]
    const deps = [dep('a.ts', 'b.ts', './b'), dep('b.ts', 'a.ts', './a')]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.cycles.length).toBeGreaterThan(0)
  })

  it('detects transitive cycles', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/c.ts`]
    const deps = [dep('a.ts', 'b.ts', './b'), dep('b.ts', 'c.ts', './c'), dep('c.ts', 'a.ts', './a')]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.cycles.length).toBeGreaterThan(0)
    const flat = graph.cycles.flat()
    expect(flat.some((id) => id.endsWith('a.ts'))).toBe(true)
    expect(flat.some((id) => id.endsWith('b.ts'))).toBe(true)
    expect(flat.some((id) => id.endsWith('c.ts'))).toBe(true)
  })

  it('reports no cycles for acyclic graphs', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/c.ts`]
    const deps = [dep('a.ts', 'b.ts', './b'), dep('b.ts', 'c.ts', './c')]
    const graph = buildGraph(deps, files, ROOT)
    expect(graph.cycles).toHaveLength(0)
  })
})

describe('buildGraph — unreferenced classification', () => {
  it('classifies isolated files (no edges at all)', () => {
    // orphan.ts has no imports and nothing imports it
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/orphan.ts`]
    const deps = [dep('a.ts', 'b.ts', './b')]
    const graph = buildGraph(deps, files, ROOT, { replaceDefaultEntryPatterns: true })
    expect(getIsolatedNodes(graph)).toContain(`${ROOT}/orphan.ts`)
    expect(getIsolatedNodes(graph)).not.toContain(`${ROOT}/a.ts`)
  })

  it('classifies unreferenced files (imports others but never imported itself)', () => {
    // a.ts imports b.ts, but nothing imports a.ts
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`]
    const deps = [dep('a.ts', 'b.ts', './b')]
    const graph = buildGraph(deps, files, ROOT, { replaceDefaultEntryPatterns: true })
    expect(ids(graph, 'unreferenced')).toContain(`${ROOT}/a.ts`)
    expect(ids(graph, 'unreferenced')).not.toContain(`${ROOT}/b.ts`)
  })

  it('does not flag files that are imported', () => {
    // a → b → c: b and c both have incoming edges
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/c.ts`]
    const deps = [dep('a.ts', 'b.ts', './b'), dep('b.ts', 'c.ts', './c')]
    const graph = buildGraph(deps, files, ROOT, { replaceDefaultEntryPatterns: true })
    const unreferencedIds = graph.unreferencedFiles.map((f) => f.id)
    expect(unreferencedIds).not.toContain(`${ROOT}/b.ts`)
    expect(unreferencedIds).not.toContain(`${ROOT}/c.ts`)
  })

  it('classifies entry points via default patterns', () => {
    // scanner.test.ts matches the default **/*.test.ts pattern
    const files = [`${ROOT}/scanner.test.ts`, `${ROOT}/a.ts`]
    const graph = buildGraph([], files, ROOT)
    expect(ids(graph, 'entry')).toContain(`${ROOT}/scanner.test.ts`)
  })

  it('classifies entry points via custom patterns', () => {
    const files = [`${ROOT}/workers/job.ts`, `${ROOT}/a.ts`]
    const deps = [dep('workers/job.ts', 'a.ts', './a')]
    const graph = buildGraph(deps, files, ROOT, { entryPatterns: ['workers/**'], replaceDefaultEntryPatterns: true })
    expect(ids(graph, 'entry')).toContain(`${ROOT}/workers/job.ts`)
    expect(ids(graph, 'unreferenced')).not.toContain(`${ROOT}/workers/job.ts`)
  })

  it('records the matched pattern on entry files', () => {
    const files = [`${ROOT}/src/cli.ts`]
    const graph = buildGraph([], files, ROOT)
    const entry = graph.unreferencedFiles.find((f) => f.id === `${ROOT}/src/cli.ts`)
    expect(entry?.kind).toBe('entry')
    expect(entry?.matchedPattern).toBeDefined()
  })

  it('getDeadFiles returns only unreferenced and isolated', () => {
    const files = [`${ROOT}/a.ts`, `${ROOT}/b.ts`, `${ROOT}/orphan.ts`, `${ROOT}/src/cli.ts`]
    const deps = [dep('a.ts', 'b.ts', './b')]
    const graph = buildGraph(deps, files, ROOT)
    const dead = getDeadFiles(graph)
    const deadIds = dead.map((f) => f.id)
    // orphan is isolated — dead code
    expect(deadIds).toContain(`${ROOT}/orphan.ts`)
    // cli.ts matches entry pattern — NOT dead code
    expect(deadIds).not.toContain(`${ROOT}/src/cli.ts`)
    // b.ts is imported — not dead
    expect(deadIds).not.toContain(`${ROOT}/b.ts`)
  })
})
