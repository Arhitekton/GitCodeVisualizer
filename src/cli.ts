#!/usr/bin/env node
import { Command } from 'commander'
import { VERSION } from './index.js'

const program = new Command()

program
  .name('codeviz')
  .description('Analyze source code and generate interactive dependency graphs')
  .version(VERSION)
  .argument('[directory]', 'source directory to analyze', '.')
  .option('--html', 'generate an interactive HTML report')
  .action((directory: string, options: { html?: boolean }) => {
    console.log(`codeviz: analysis not implemented yet (${directory}${options.html ? ', --html' : ''})`)
  })

program.parse()
