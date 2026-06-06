import { defineConfig } from 'tsup'

export default defineConfig([
  // CLI entry — built as CJS with .cjs extension so the shebang works
  // even when package.json has "type": "module"
  {
    entry: { cli: 'src/cli.ts' },
    format: ['cjs'],
    target: 'node18',
    outDir: 'dist',
    clean: false,
    dts: false,
    sourcemap: true,
    splitting: false,
    shims: true,
    outExtension: () => ({ js: '.cjs' }),
  },
  // Library entry — no shebang
  {
    entry: { index: 'src/index.ts' },
    format: ['esm'],
    target: 'node18',
    outDir: 'dist',
    clean: true,
    dts: true,
    sourcemap: true,
    splitting: false,
    shims: false,
  },
])
