import { describe, it, expect } from 'vitest'
import { buildGraph } from './graph.js'
import { validateArchitecture } from './validator.js'
import type { Dependency } from './extractor.js'

describe('validateArchitecture', () => {
  const rootDir = '/root'
  const allFiles = [
    '/root/src/ui/Button.ts',
    '/root/src/ui/Modal.ts',
    '/root/src/api/client.ts',
    '/root/src/api/auth.ts',
    '/root/src/utils/logger.ts',
  ]

  const deps: Dependency[] = [
    { from: '/root/src/ui/Button.ts', to: '/root/src/api/client.ts', specifier: '../api/client', external: false },
    { from: '/root/src/api/client.ts', to: '/root/src/utils/logger.ts', specifier: '../utils/logger', external: false },
  ]

  const graph = buildGraph(deps, allFiles, rootDir)

  it('should detect disallowed dependencies', () => {
    const rules = {
      layers: {
        ui: 'src/ui/**',
        api: 'src/api/**',
      },
      rules: [
        { from: 'ui', disallow: ['api'] },
      ],
    }

    const violations = validateArchitecture(graph, rules)
    expect(violations).toHaveLength(1)
    expect(violations[0]).toMatchObject({
      fromLayer: 'ui',
      toLayer: 'api',
      ruleType: 'disallow',
      fromLabel: 'src/ui/Button.ts',
      toLabel: 'src/api/client.ts',
    })
  })

  it('should detect violations of allowOnly rules', () => {
    const rules = {
      layers: {
        api: 'src/api/**',
        utils: 'src/utils/**',
        ui: 'src/ui/**',
      },
      rules: [
        { from: 'api', allowOnly: ['ui'] }, // api is NOT allowed to depend on utils
      ],
    }

    const violations = validateArchitecture(graph, rules)
    expect(violations).toHaveLength(1)
    expect(violations[0]).toMatchObject({
      fromLayer: 'api',
      toLayer: 'utils',
      ruleType: 'allowOnly',
    })
  })

  it('should ignore dependencies to external packages', () => {
    const depsWithExternal: Dependency[] = [
      ...deps,
      { from: '/root/src/ui/Button.ts', to: undefined, specifier: 'react', external: true },
    ]
    const g = buildGraph(depsWithExternal, allFiles, rootDir)

    const rules = {
      layers: {
        ui: 'src/ui/**',
        api: 'src/api/**',
      },
      rules: [
        { from: 'ui', disallow: ['api'] },
      ],
    }

    const violations = validateArchitecture(g, rules)
    // Should still only have 1 violation (to api), ignoring 'react'
    expect(violations).toHaveLength(1)
    expect(violations[0].toLayer).toBe('api')
  })

  it('should support array of patterns for layers', () => {
    const rules = {
      layers: {
        source: ['src/ui/**', 'src/api/**'],
        utils: 'src/utils/**',
      },
      rules: [
        { from: 'source', disallow: ['utils'] },
      ],
    }

    const violations = validateArchitecture(graph, rules)
    // src/ui/Button -> src/api/client (ignored, both in 'source')
    // src/api/client -> src/utils/logger (violation)
    expect(violations).toHaveLength(1)
    expect(violations[0].fromLayer).toBe('source')
    expect(violations[0].toLayer).toBe('utils')
  })
})
