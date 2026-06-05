import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { scanFiles } from './scanner.js'

let tmpDir: string

beforeAll(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), 'codeviz-scanner-'))
  // Supported files
  await writeFile(join(tmpDir, 'a.ts'), '')
  await writeFile(join(tmpDir, 'b.tsx'), '')
  await writeFile(join(tmpDir, 'c.js'), '')
  await writeFile(join(tmpDir, 'c.mjs'), '')
  // Unsupported
  await writeFile(join(tmpDir, 'README.md'), '')
  await writeFile(join(tmpDir, 'data.json'), '')
  // Nested
  await mkdir(join(tmpDir, 'src'))
  await writeFile(join(tmpDir, 'src', 'index.ts'), '')
  // Should be ignored by default
  await mkdir(join(tmpDir, 'node_modules'))
  await writeFile(join(tmpDir, 'node_modules', 'pkg.ts'), '')
  await mkdir(join(tmpDir, 'dist'))
  await writeFile(join(tmpDir, 'dist', 'out.js'), '')
})

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true })
})

describe('scanFiles', () => {
  it('collects supported source files', async () => {
    const files = await scanFiles(tmpDir)
    const names = files.map((f) => f.replace(tmpDir + '/', ''))
    expect(names).toContain('a.ts')
    expect(names).toContain('b.tsx')
    expect(names).toContain('c.js')
    expect(names).toContain('c.mjs')
    expect(names).toContain('src/index.ts')
  })

  it('ignores node_modules and dist by default', async () => {
    const files = await scanFiles(tmpDir)
    const names = files.map((f) => f.replace(tmpDir + '/', ''))
    expect(names).not.toContain('node_modules/pkg.ts')
    expect(names).not.toContain('dist/out.js')
  })

  it('excludes unsupported extensions', async () => {
    const files = await scanFiles(tmpDir)
    const names = files.map((f) => f.replace(tmpDir + '/', ''))
    expect(names).not.toContain('README.md')
    expect(names).not.toContain('data.json')
  })

  it('returns sorted paths', async () => {
    const files = await scanFiles(tmpDir)
    const sorted = [...files].sort()
    expect(files).toEqual(sorted)
  })

  it('respects custom ignore list', async () => {
    await mkdir(join(tmpDir, 'custom-ignore'))
    await writeFile(join(tmpDir, 'custom-ignore', 'x.ts'), '')
    const files = await scanFiles(tmpDir, { ignore: ['custom-ignore'] })
    expect(files.some((f) => f.includes('custom-ignore'))).toBe(false)
  })

  it('throws when path is not a directory', async () => {
    await expect(scanFiles(join(tmpDir, 'a.ts'))).rejects.toThrow('Expected a directory')
  })
})
