import { defineConfig } from 'tsup'

export default defineConfig([
  // CLI entry — shebang injected via banner
  {
    entry: { cli: 'src/cli.ts' },
    format: ['esm'],
    target: 'node18',
    outDir: 'dist',
    clean: false,
    dts: false,
    sourcemap: true,
    splitting: false,
    shims: false,
    banner: { js: '#!/usr/bin/env node' },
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
