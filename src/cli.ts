#!/usr/bin/env node
import { Command } from 'commander'
import { VERSION } from './index.js'
import { analyze } from './analyze.js'
import { renderToTerminal } from './renderer.js'
import { serveGraph } from './serve.js'
import { generateHtmlReport } from './html-report.js'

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
  .option('--show-external', 'include external npm packages in the output')
  .option('--ignore <dirs>', 'comma-separated list of directory names to ignore', '')
  .action(async (
    directory: string,
    options: { html?: boolean; save?: boolean; outDir?: string; port?: string; showExternal?: boolean; ignore?: string },
  ) => {
    const ignore = options.ignore ? options.ignore.split(',').map((d) => d.trim()).filter(Boolean) : []

    try {
      const graph = await analyze(directory, { ignore })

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
      } else {
        renderToTerminal(graph, { showExternal: options.showExternal })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`\nError: ${message}\n`)
      process.exit(1)
    }
  })

program.parse()
