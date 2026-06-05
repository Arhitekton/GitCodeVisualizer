import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseImports } from './parser.js'

let tmpDir: string

beforeAll(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), 'codeviz-parser-'))
})

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true })
})

async function parse(filename: string, source: string) {
  const file = join(tmpDir, filename)
  await writeFile(file, source)
  return parseImports(file)
}

describe('parseImports', () => {
  it('captures static import declarations', async () => {
    const records = await parse('static.ts', `
      import { foo } from './foo'
      import bar from '../bar/index.js'
      import 'side-effect'
    `)
    const specs = records.map((r) => r.moduleSpecifier)
    expect(specs).toContain('./foo')
    expect(specs).toContain('../bar/index.js')
    expect(specs).toContain('side-effect')
  })

  it('marks relative imports as isRelative=true', async () => {
    const records = await parse('relative.ts', `import x from './x'`)
    expect(records[0]?.isRelative).toBe(true)
  })

  it('marks external packages as isRelative=false', async () => {
    const records = await parse('external.ts', `import x from 'commander'`)
    expect(records[0]?.isRelative).toBe(false)
  })

  it('captures re-exports', async () => {
    const records = await parse('reexport.ts', `
      export { foo } from './utils'
      export * from './helpers'
    `)
    const specs = records.map((r) => r.moduleSpecifier)
    expect(specs).toContain('./utils')
    expect(specs).toContain('./helpers')
  })

  it('captures CommonJS require calls', async () => {
    const records = await parse('cjs.js', `const fs = require('fs')`)
    expect(records[0]?.moduleSpecifier).toBe('fs')
  })

  it('returns empty array for files with no imports', async () => {
    const records = await parse('empty.ts', `const x = 1\nexport { x }`)
    expect(records).toHaveLength(0)
  })
})
