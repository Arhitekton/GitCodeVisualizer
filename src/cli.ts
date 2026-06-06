#!/usr/bin/env node
import { Command } from 'commander'
import { VERSION } from './index.js'
import { analyze } from './analyze.js'
import { renderToTerminal } from './renderer.js'
import { generateHtmlReport } from './html-report.js'

const program = new Command()

program
  .name('codeviz')
  .description('Analyze source code and generate interactive dependency graphs')
  .version(VERSION)
  .argument('[directory]', 'source directory to analyze', '.')
  .option('--html', 'generate an interactive HTML report in the report/ directory')
  .option('--out-dir <dir>', 'output directory for the HTML report', 'report')
  .option('--show-external', 'include external npm packages in the output')
  .option('--ignore <dirs>', 'comma-separated list of directory names to ignore', '')
  .action(async (
    directory: string,
    options: { html?: boolean; outDir?: string; showExternal?: boolean; ignore?: string },
  ) => {
    const ignore = options.ignore ? options.ignore.split(',').map((d) => d.trim()).filter(Boolean) : []

    try {
      const graph = await analyze(directory, { ignore })

      if (options.html) {
        const { htmlFile, jsonFile } = await generateHtmlReport(graph, { outDir: options.outDir })
        console.log(`\n  HTML report generated:`)
        console.log(`    ${htmlFile}`)
        console.log(`    ${jsonFile}`)
        console.log(`\n  Open in browser: file://${htmlFile}\n`)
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
