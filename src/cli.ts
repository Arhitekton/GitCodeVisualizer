#!/usr/bin/env node
import { Command } from 'commander'
import { VERSION } from './index.js'
import { analyze } from './analyze.js'
import { renderToTerminal } from './renderer.js'

const program = new Command()

program
  .name('codeviz')
  .description('Analyze source code and generate interactive dependency graphs')
  .version(VERSION)
  .argument('[directory]', 'source directory to analyze', '.')
  .option('--html', 'generate an interactive HTML report (coming in Phase 2)')
  .option('--show-external', 'include external npm packages in the output')
  .option('--ignore <dirs>', 'comma-separated list of directory names to ignore', '')
  .action(async (directory: string, options: { html?: boolean; showExternal?: boolean; ignore?: string }) => {
    if (options.html) {
      console.warn('--html report generation is not yet implemented (Phase 2).')
    }

    const ignore = options.ignore ? options.ignore.split(',').map((d) => d.trim()).filter(Boolean) : []

    try {
      const graph = await analyze(directory, { ignore })
      renderToTerminal(graph, { showExternal: options.showExternal })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`\nError: ${message}\n`)
      process.exit(1)
    }
  })

program.parse()
