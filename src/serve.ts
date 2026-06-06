import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { DependencyGraph } from './graph.js'
import { serializeGraph, buildHtml } from './html-report.js'

export interface ServeOptions {
  /** Preferred port — falls back to a random free port if taken. Defaults to 4242. */
  port?: number
  /** Page title */
  title?: string
}

/**
 * Starts an in-process HTTP server that serves the interactive graph report,
 * opens the browser automatically, and keeps running until the user hits Ctrl+C.
 *
 * Returns the bound URL.
 */
export async function serveGraph(graph: DependencyGraph, options: ServeOptions = {}): Promise<string> {
  const title = options.title ?? 'codeviz — Dependency Graph'
  const graphJson = JSON.stringify(serializeGraph(graph))
  const html = buildHtml(title, graphJson)

  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
  })

  const port = await listen(server, options.port ?? 4242)
  const url = `http://localhost:${port}`

  // Dynamic import so the ESM-only `open` package works inside a CJS bundle
  const { default: open } = await import('open')
  await open(url)

  process.on('SIGINT', () => {
    server.close()
    process.exit(0)
  })

  return url
}

/** Binds the server to `preferredPort`, retrying on a random port if EADDRINUSE. */
function listen(server: ReturnType<typeof createServer>, preferredPort: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1', () => {
          resolve((server.address() as AddressInfo).port)
        })
      } else {
        reject(err)
      }
    })
    server.listen(preferredPort, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port)
    })
  })
}
