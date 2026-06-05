import type { DependencyGraph } from './graph.js'

// ---------------------------------------------------------------------------
// Minimal ANSI helpers — no external dependency needed
// ---------------------------------------------------------------------------
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  gray: '\x1b[90m',
}

function bold(s: string) { return `${c.bold}${s}${c.reset}` }
function dim(s: string)  { return `${c.dim}${s}${c.reset}` }
function cyan(s: string) { return `${c.cyan}${s}${c.reset}` }
function yellow(s: string) { return `${c.yellow}${s}${c.reset}` }
function red(s: string)    { return `${c.red}${s}${c.reset}` }
function green(s: string)  { return `${c.green}${s}${c.reset}` }
function gray(s: string)   { return `${c.gray}${s}${c.reset}` }

function hr(char = '─', width = 60) {
  return gray(char.repeat(width))
}

// ---------------------------------------------------------------------------
// Public render function
// ---------------------------------------------------------------------------

export interface RenderOptions {
  /** Whether to include external (npm) packages in the dependency list */
  showExternal?: boolean
  /** Max number of edges to print per file to keep output readable */
  maxEdgesPerFile?: number
}

export function renderToTerminal(graph: DependencyGraph, options: RenderOptions = {}): void {
  const { showExternal = false, maxEdgesPerFile = 20 } = options

  const internalNodes = [...graph.nodes.values()].filter((n) => !n.external)
  const internalEdges = graph.edges.filter((e) => !e.to.startsWith('external:'))

  // ── Header ──────────────────────────────────────────────────────────────
  console.log('')
  console.log(hr('═'))
  console.log(bold('  codeviz — Dependency Analysis'))
  console.log(hr('═'))

  // ── Summary ─────────────────────────────────────────────────────────────
  console.log('')
  console.log(bold('  Summary'))
  console.log(hr())
  console.log(`  ${cyan('Files scanned')}      ${internalNodes.length}`)
  console.log(`  ${cyan('Dependencies')}       ${internalEdges.length} internal`)
  console.log(`  ${cyan('Isolated files')}     ${graph.isolatedNodes.length}`)
  console.log(`  ${cyan('Circular deps')}      ${graph.cycles.length === 0 ? green('none') : red(String(graph.cycles.length))}`)

  // ── Dependency tree ──────────────────────────────────────────────────────
  console.log('')
  console.log(bold('  Dependency Tree'))
  console.log(hr())

  // Build a map: file → files it imports (internal only)
  const importedBy = new Map<string, string[]>()
  for (const edge of internalEdges) {
    const list = importedBy.get(edge.from) ?? []
    list.push(edge.to)
    importedBy.set(edge.from, list)
  }

  // Print each internal file that has at least one import
  let printed = 0
  for (const [from, tos] of importedBy) {
    const fromLabel = graph.nodes.get(from)?.label ?? from
    console.log(`  ${cyan(fromLabel)}`)

    const visible = tos.slice(0, maxEdgesPerFile)
    for (const to of visible) {
      const toLabel = graph.nodes.get(to)?.label ?? to
      console.log(`    ${gray('└─')} ${toLabel}`)
    }
    if (tos.length > maxEdgesPerFile) {
      console.log(`    ${dim(`… and ${tos.length - maxEdgesPerFile} more`)}`)
    }
    printed++
  }

  if (printed === 0) {
    console.log(dim('  No internal dependencies found.'))
  }

  // ── External packages ────────────────────────────────────────────────────
  if (showExternal) {
    const externalEdges = graph.edges.filter((e) => e.to.startsWith('external:'))
    if (externalEdges.length > 0) {
      const packageSet = new Set(externalEdges.map((e) => e.specifier.split('/')[0] ?? e.specifier))
      console.log('')
      console.log(bold('  External Packages'))
      console.log(hr())
      for (const pkg of [...packageSet].sort()) {
        console.log(`  ${gray('·')} ${pkg}`)
      }
    }
  }

  // ── Isolated files ───────────────────────────────────────────────────────
  if (graph.isolatedNodes.length > 0) {
    console.log('')
    console.log(bold('  Isolated Files') + dim('  (no imports, not imported)'))
    console.log(hr())
    for (const id of graph.isolatedNodes) {
      const label = graph.nodes.get(id)?.label ?? id
      console.log(`  ${yellow('⚠')}  ${label}`)
    }
  }

  // ── Circular dependencies ────────────────────────────────────────────────
  if (graph.cycles.length > 0) {
    console.log('')
    console.log(bold('  Circular Dependencies'))
    console.log(hr())
    for (const cycle of graph.cycles) {
      const labels = cycle.map((id) => graph.nodes.get(id)?.label ?? id)
      console.log(`  ${red('⊗')}  ${labels.join(gray(' → '))}`)
    }
  } else {
    console.log('')
    console.log(`  ${green('✓')}  No circular dependencies detected.`)
  }

  console.log('')
  console.log(hr('═'))
  console.log('')
}
