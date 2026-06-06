import type { DependencyGraph } from './graph.js'
import { getDeadFiles } from './graph.js'

// ---------------------------------------------------------------------------
// Minimal ANSI helpers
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

function bold(s: string)   { return `${c.bold}${s}${c.reset}` }
function dim(s: string)    { return `${c.dim}${s}${c.reset}` }
function cyan(s: string)   { return `${c.cyan}${s}${c.reset}` }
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
  /** When true, only print the dead code report and skip the dependency tree */
  deadCodeOnly?: boolean
}

export function renderToTerminal(graph: DependencyGraph, options: RenderOptions = {}): void {
  const { showExternal = false, maxEdgesPerFile = 20, deadCodeOnly = false } = options

  const internalNodes = [...graph.nodes.values()].filter((n) => !n.external)
  const internalEdges = graph.edges.filter((e) => !e.to.startsWith('external:'))
  const deadFiles = getDeadFiles(graph)
  const entryFiles = graph.unreferencedFiles.filter((f) => f.kind === 'entry')

  // ── Header ────────────────────────────────────────────────────────────────
  console.log('')
  console.log(hr('═'))
  console.log(bold(deadCodeOnly ? '  codeviz — Dead Code Report' : '  codeviz — Dependency Analysis'))
  console.log(hr('═'))

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('')
  console.log(bold('  Summary'))
  console.log(hr())
  console.log(`  ${cyan('Files scanned')}      ${internalNodes.length}`)
  console.log(`  ${cyan('Dependencies')}       ${internalEdges.length} internal`)
  console.log(`  ${cyan('Entry points')}       ${entryFiles.length}`)
  console.log(`  ${cyan('Dead code')}          ${deadFiles.length === 0 ? green('none') : red(String(deadFiles.length))}`)
  console.log(`  ${cyan('Circular deps')}      ${graph.cycles.length === 0 ? green('none') : red(String(graph.cycles.length))}`)

  // ── Dead-code-only mode ────────────────────────────────────────────────────
  if (deadCodeOnly) {
    renderDeadCode(graph)
    console.log('')
    console.log(hr('═'))
    console.log('')
    return
  }

  // ── Dependency tree ────────────────────────────────────────────────────────
  console.log('')
  console.log(bold('  Dependency Tree'))
  console.log(hr())

  const importMap = new Map<string, string[]>()
  for (const edge of internalEdges) {
    const list = importMap.get(edge.from) ?? []
    list.push(edge.to)
    importMap.set(edge.from, list)
  }

  let printed = 0
  for (const [from, tos] of importMap) {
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

  // ── External packages ──────────────────────────────────────────────────────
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

  // ── Dead code ──────────────────────────────────────────────────────────────
  renderDeadCode(graph)

  // ── Circular dependencies ──────────────────────────────────────────────────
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

// ---------------------------------------------------------------------------
// Dead code section
// ---------------------------------------------------------------------------

function renderDeadCode(graph: DependencyGraph): void {
  const deadFiles = getDeadFiles(graph)

  if (deadFiles.length === 0) {
    console.log('')
    console.log(`  ${green('✓')}  No dead code detected.`)
    return
  }

  const unreferenced = deadFiles.filter((f) => f.kind === 'unreferenced')
  const isolated     = deadFiles.filter((f) => f.kind === 'isolated')

  // Unreferenced: has outgoing imports but is never imported itself
  if (unreferenced.length > 0) {
    console.log('')
    console.log(bold('  Unreferenced Files') + dim('  (imports others but is never imported)'))
    console.log(hr())
    for (const f of unreferenced) {
      console.log(`  ${yellow('⚠')}  ${f.label}`)
    }
  }

  // Isolated: no imports at all, and not imported — fully disconnected
  if (isolated.length > 0) {
    console.log('')
    console.log(bold('  Isolated Files') + dim('  (no imports and not imported)'))
    console.log(hr())
    for (const f of isolated) {
      console.log(`  ${red('⊗')}  ${f.label}`)
    }
  }
}
