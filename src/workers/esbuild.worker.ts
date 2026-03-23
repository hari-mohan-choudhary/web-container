/**
 * esbuild Web Worker
 * Runs esbuild-wasm in a dedicated worker to bundle/transform code
 * without blocking the main thread.
 *
 * Message protocol:
 *   IN:  { id, type: 'BUILD', payload: BuildRequest }
 *   OUT: { id, type: 'BUILD_RESULT', payload: BuildResult }
 *        { id, type: 'ERROR', error: string }
 */

// Import from the ESM browser entry (not the CJS main entry)
import * as esbuild from 'esbuild-wasm/esm/browser.js'
// Vite ?url suffix: gives us the correct served URL for the WASM binary
import wasmURL from 'esbuild-wasm/esbuild.wasm?url'
import type { BuildRequest, BuildResult } from '../types'

let initialized = false
let initPromise: Promise<void> | null = null

async function ensureInitialized() {
  if (initialized) return
  if (initPromise) return initPromise

  initPromise = esbuild
    .initialize({
      wasmURL,
      worker: false, // We're already in a dedicated worker
    })
    .then(() => {
      initialized = true
    })

  return initPromise
}

/** Create an esbuild plugin that resolves imports from the virtual FS snapshot */
function createVFSPlugin(files: Record<string, string>): esbuild.Plugin {
  return {
    name: 'vfs-plugin',
    setup(build) {
      // Resolve all paths — check VFS first
      build.onResolve({ filter: /.*/ }, (args) => {
        // Relative imports from a VFS file
        if (args.importer && args.path.startsWith('.')) {
          const dir = args.importer.replace(/\/[^/]+$/, '')
          const resolved = resolveVFSPath(dir, args.path, files)
          if (resolved !== null) {
            return { path: resolved, namespace: 'vfs' }
          }
        }

        // Absolute paths that exist in VFS
        if (files[args.path] !== undefined) {
          return { path: args.path, namespace: 'vfs' }
        }

        // Bare module specifiers → mark external (CDN or ignored)
        if (!args.path.startsWith('.') && !args.path.startsWith('/')) {
          return { path: args.path, external: true }
        }

        return undefined
      })

      // Load content from VFS
      build.onLoad({ filter: /.*/, namespace: 'vfs' }, (args) => {
        const content = files[args.path]
        if (content === undefined) {
          return { errors: [{ text: `File not found in VFS: ${args.path}` }] }
        }

        const ext = args.path.split('.').pop() ?? ''
        const loaderMap: Record<string, esbuild.Loader> = {
          ts: 'ts',
          tsx: 'tsx',
          js: 'js',
          jsx: 'jsx',
          json: 'json',
          css: 'css',
        }

        return {
          contents: content,
          loader: loaderMap[ext] ?? 'js',
        }
      })
    },
  }
}

/**
 * Resolve a relative path against a base directory, trying common extensions.
 * Returns the resolved VFS path if found, or null.
 */
function resolveVFSPath(
  base: string,
  relative: string,
  files: Record<string, string>
): string | null {
  const parts = [...base.split('/'), ...relative.split('/')]
  const resolved: string[] = []

  for (const part of parts) {
    if (part === '..') {
      resolved.pop()
    } else if (part !== '.' && part !== '') {
      resolved.push(part)
    }
  }

  const basePath = '/' + resolved.join('/')

  // Has extension → try exact match
  if (/\.[a-z]+$/i.test(basePath)) {
    return files[basePath] !== undefined ? basePath : null
  }

  // No extension → probe in priority order
  for (const ext of ['ts', 'tsx', 'js', 'jsx']) {
    const candidate = `${basePath}.${ext}`
    if (files[candidate] !== undefined) return candidate
  }

  // Try index file
  for (const ext of ['ts', 'tsx', 'js', 'jsx']) {
    const candidate = `${basePath}/index.${ext}`
    if (files[candidate] !== undefined) return candidate
  }

  return null
}

async function buildFiles(request: BuildRequest): Promise<BuildResult> {
  await ensureInitialized()

  const { entryPoint, files, format = 'esm', platform = 'browser' } = request

  try {
    const result = await esbuild.build({
      entryPoints: [entryPoint],
      bundle: true,
      write: false,
      format,
      platform,
      sourcemap: 'inline',
      target: ['es2020'],
      plugins: [createVFSPlugin(files)],
      inject: [],
      define: {
        'process.env.NODE_ENV': '"development"',
        'process.browser': 'true',
      },
    })

    const code = result.outputFiles[0]?.text ?? ''
    const errors = result.errors.map((e) => e.text)
    const warnings = result.warnings.map((w) => w.text)

    return { code, errors, warnings }
  } catch (err: unknown) {
    const errors =
      (err as { errors?: { text: string }[] }).errors?.map((e) => e.text) ?? [String(err)]
    return { code: '', errors, warnings: [] }
  }
}

// ─── Worker Message Handler ───────────────────────────────────────────────────

self.onmessage = async (event: MessageEvent) => {
  const { id, type, payload } = event.data

  if (type === 'BUILD') {
    try {
      const result = await buildFiles(payload as BuildRequest)
      self.postMessage({ id, type: 'BUILD_RESULT', payload: result })
    } catch (err) {
      self.postMessage({ id, type: 'ERROR', error: String(err) })
    }
  }
}

// Signal ready
self.postMessage({ id: 'init', type: 'READY' })
