#!/usr/bin/env node
import { Command } from 'commander'
import { VERSION } from './index.js'
import { analyze } from './analyze.js'
import { renderToTerminal, renderImpact } from './renderer.js'
import { serveGraph } from './serve.js'
import { generateHtmlReport } from './html-report.js'
import { getDeadFiles, DEFAULT_ENTRY_PATTERNS } from './graph.js'
import { computeImpact, resolveTargetInGraph } from './impact.js'

const program = new Command()

program
  .name('codeviz')
  .description('Analyze source code and generate interactive dependency graphs')
  .version(VERSION)
  .argument('[directory]', 'source directory to analyze', '.')
  .option('--html', 'open an interactive graph in the browser (live server, no files written)')
  .option('--save', 'write the HTML report to disk instead of serving it')
  .option('--out-dir <dir>', 'output directory when using --save', 'report')
  .option('--port <number>', 'port for the live server (default: 4242)', '4242')
  .option('--dead-code', 'report dead code (unreferenced + isolated files), exit 1 if any found')
  .option('--impact <file>', 'show all files that depend on <file> and all files it depends on')
  .option('--rules <file>', 'path to architecture rules JSON file')
  .option(
    '--entry <globs>',
    'comma-separated glob patterns that mark extra entry points (merged with built-in defaults)',
    '',
  )
  .option(
    '--show-entry-patterns',
    'print the active entry-point patterns and exit',
  )
  .option('--show-external', 'include external npm packages in the output')
  .option('--ignore <dirs>', 'comma-separated list of directory names to ignore', '')
  .action(async (
    directory: string,
    options: {
      html?: boolean
      save?: boolean
      outDir?: string
      port?: string
      deadCode?: boolean
      impact?: string
      rules?: string
      entry?: string
      showEntryPatterns?: boolean
      showExternal?: boolean
      ignore?: string
    },
  ) => {
    // --show-entry-patterns: just print defaults and exit, no analysis needed
    if (options.showEntryPatterns) {
      console.log('\n  Active entry-point patterns (built-in defaults):\n')
      for (const p of DEFAULT_ENTRY_PATTERNS) {
        console.log(`    ${p}`)
      }
      if (options.entry) {
        const extra = options.entry.split(',').map((s) => s.trim()).filter(Boolean)
        if (extra.length > 0) {
          console.log('\n  Extra patterns (--entry):\n')
          for (const p of extra) console.log(`    ${p}`)
        }
      }
      console.log('')
      return
    }

    const ignore = options.ignore
      ? options.ignore.split(',').map((d) => d.trim()).filter(Boolean)
      : []

    const entryPatterns = options.entry
      ? options.entry.split(',').map((s) => s.trim()).filter(Boolean)
      : []

    try {
      const graph = await analyze(directory, {
        ignore,
        entryPatterns,
        rulesPath: options.rules,
      })

      if (options.save) {
        const { htmlFile, jsonFile } = await generateHtmlReport(graph, { outDir: options.outDir })
        console.log(`\n  HTML report saved:`)
        console.log(`    ${htmlFile}`)
        console.log(`    ${jsonFile}`)
        console.log(`\n  Open in browser: file://${htmlFile}\n`)
      } else if (options.html) {
        const port = parseInt(options.port ?? '4242', 10)
        const url = await serveGraph(graph, { port })
        console.log(`\n  Serving graph at ${url}`)
        console.log(`  Press Ctrl+C to stop.\n`)
      } else if (options.deadCode) {
        renderToTerminal(graph, { deadCodeOnly: true })
        const dead = getDeadFiles(graph)
        if (dead.length > 0) process.exit(1)
      } else if (options.impact) {
        const targetId = resolveTargetInGraph(options.impact, graph)
        if (!targetId) {
          console.error(`\nError: Could not find "${options.impact}" in the scanned files.`)
          console.error(`  Tip: use a path relative to the project root, e.g. src/auth.ts\n`)
          process.exit(1)
        }
        const result = computeImpact(targetId, graph)
        renderImpact(result)
      } else {
        renderToTerminal(graph, { showExternal: options.showExternal })
        if (graph.violations.length > 0) process.exit(1)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`\nError: ${message}\n`)
      process.exit(1)
    }
  })

program.parse()
