/**
 * Container Orchestration Worker
 * The central hub that:
 * - Manages the VFS (OPFS + IndexedDB)
 * - Spawns/controls sub-workers (esbuild, quickjs)
 * - Manages the Rust WASM runtime
 * - Routes messages between UI and sub-workers
 *
 * Message protocol (UI → Worker):
 *   { id, type: WorkerMessageType, payload }
 *
 * Message protocol (Worker → UI):
 *   { id, type: WorkerResponseType, payload }
 *   { id, type: 'OUTPUT', payload: OutputLine }    ← streamed during execution
 *   { id, type: 'ERROR', error: string }
 */

import {
  opfsReadFile,
  opfsWriteFile,
  opfsDeleteFile,
  opfsMkdir,
} from '../fs/opfs'
import {
  idbPutEntry,
  idbGetEntry,
  idbGetAllEntries,
  idbGetChildren,
  idbDeleteEntry,
} from '../fs/indexdb'
import {
  initRustRuntime,
  spawnProcess,
  killProcess,
  listProcesses,
  resolveModule,
} from '../runtime/rust-container'
import type { BuildRequest, WorkerMessage, OutputLine, FileEntry } from '../types'

// ─── Sub-worker references ────────────────────────────────────────────────────

let esbuildWorker: Worker | null = null
let quickjsWorker: Worker | null = null

// Pending promise resolvers keyed by message id
const pendingEsbuild = new Map<string, (result: unknown) => void>()
const pendingQuickJS = new Map<string, (result: unknown) => void>()
// Output streaming callbacks keyed by message id
const outputCallbacks = new Map<string, (line: OutputLine) => void>()

function getEsbuildWorker(): Worker {
  if (!esbuildWorker) {
    esbuildWorker = new Worker(new URL('./esbuild.worker.ts', import.meta.url), {
      type: 'module',
    })
    esbuildWorker.onmessage = (e) => {
      const { id, type, payload, error } = e.data
      if (type === 'BUILD_RESULT' || type === 'ERROR') {
        const resolve = pendingEsbuild.get(id)
        if (resolve) {
          pendingEsbuild.delete(id)
          resolve(type === 'ERROR' ? { code: '', errors: [error], warnings: [] } : payload)
        }
      }
    }
  }
  return esbuildWorker
}

function getQuickJSWorker(): Worker {
  if (!quickjsWorker) {
    quickjsWorker = new Worker(new URL('./quickjs.worker.ts', import.meta.url), {
      type: 'module',
    })
    quickjsWorker.onmessage = (e) => {
      const { id, type, payload, error } = e.data

      if (type === 'OUTPUT') {
        // Forward streamed output to UI
        const cb = outputCallbacks.get(id)
        if (cb) cb(payload as OutputLine)
        // Also forward to main thread
        self.postMessage({ id, type: 'OUTPUT', payload })
      } else if (type === 'EXECUTE_RESULT' || type === 'ERROR') {
        outputCallbacks.delete(id)
        const resolve = pendingQuickJS.get(id)
        if (resolve) {
          pendingQuickJS.delete(id)
          resolve(type === 'ERROR'
            ? { output: [], error, exitCode: 1 }
            : payload)
        }
      }
    }
  }
  return quickjsWorker
}

function sendToEsbuild(id: string, type: string, payload: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    pendingEsbuild.set(id, resolve)
    getEsbuildWorker().postMessage({ id, type, payload })
  })
}

function sendToQuickJS(id: string, type: string, payload: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    pendingQuickJS.set(id, resolve)
    getQuickJSWorker().postMessage({ id, type, payload })
  })
}

// ─── VFS helpers ──────────────────────────────────────────────────────────────

function basename(filePath: string): string {
  return filePath.replace(/\/$/, '').split('/').pop() ?? ''
}

async function opfsFileSize(path: string): Promise<number> {
  try {
    const root = await navigator.storage.getDirectory()
    const parts = path.replace(/^\/+/, '').split('/')
    const name = parts.pop()!
    let dir = root
    for (const part of parts) {
      if (!part) continue
      dir = await dir.getDirectoryHandle(part)
    }
    const fh = await dir.getFileHandle(name)
    const f = await fh.getFile()
    return f.size
  } catch {
    return 0
  }
}

async function vfsWrite(path: string, content: string) {
  await opfsWriteFile(path, content)
  const size = await opfsFileSize(path)
  const existing = await idbGetEntry(path)
  const now = Date.now()
  await idbPutEntry({
    path,
    name: basename(path),
    type: 'file',
    size,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  } as FileEntry)
}

async function vfsMkdir(path: string) {
  await opfsMkdir(path)
  const existing = await idbGetEntry(path)
  const now = Date.now()
  await idbPutEntry({
    path,
    name: basename(path),
    type: 'directory',
    size: 0,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  } as FileEntry)
}

async function vfsSnapshot(): Promise<Record<string, string>> {
  const entries = await idbGetAllEntries()
  const files = entries.filter((e) => e.type === 'file')
  const result: Record<string, string> = {}
  await Promise.all(
    files.map(async (entry) => {
      try {
        result[entry.path] = await opfsReadFile(entry.path)
      } catch {
        result[entry.path] = ''
      }
    })
  )
  return result
}

// ─── Initialization ───────────────────────────────────────────────────────────

let initialized = false

async function init() {
  if (initialized) return

  // Load Rust WASM runtime
  await initRustRuntime()

  // Warm up sub-workers
  getEsbuildWorker()
  getQuickJSWorker()

  initialized = true
}

// ─── Main message handler ─────────────────────────────────────────────────────

self.onmessage = async (event: MessageEvent) => {
  const { id, type, payload } = event.data as WorkerMessage

  try {
    switch (type) {
      case 'INIT': {
        await init()
        self.postMessage({ id, type: 'INIT_DONE', payload: { ok: true } })
        break
      }

      case 'FS_READ': {
        const { path } = payload as { path: string }
        const content = await opfsReadFile(path)
        self.postMessage({ id, type: 'FS_READ_RESULT', payload: { path, content } })
        break
      }

      case 'FS_WRITE': {
        const { path, content } = payload as { path: string; content: string }
        await vfsWrite(path, content)
        self.postMessage({ id, type: 'FS_WRITE_RESULT', payload: { path, ok: true } })
        break
      }

      case 'FS_MKDIR': {
        const { path } = payload as { path: string }
        await vfsMkdir(path)
        self.postMessage({ id, type: 'FS_MKDIR_RESULT', payload: { path, ok: true } })
        break
      }

      case 'FS_DELETE': {
        const { path } = payload as { path: string }
        await opfsDeleteFile(path)
        await idbDeleteEntry(path)
        self.postMessage({ id, type: 'FS_DELETE_RESULT', payload: { path, ok: true } })
        break
      }

      case 'FS_LIST': {
        const { path } = payload as { path: string }
        const entries = path === '/'
          ? await idbGetAllEntries()
          : await idbGetChildren(path)
        self.postMessage({ id, type: 'FS_LIST_RESULT', payload: { path, entries } })
        break
      }

      case 'BUILD': {
        const req = payload as BuildRequest
        // Take a snapshot of all VFS files for esbuild
        const files = await vfsSnapshot()
        const buildReq: BuildRequest = { ...req, files: { ...files, ...req.files } }
        const result = await sendToEsbuild(id, 'BUILD', buildReq)
        self.postMessage({ id, type: 'BUILD_RESULT', payload: result })
        break
      }

      case 'EXECUTE': {
        const { code, context } = payload as { code: string; context?: Record<string, unknown> }
        const result = await sendToQuickJS(id, 'EXECUTE', { code, context })
        self.postMessage({ id, type: 'EXECUTE_RESULT', payload: result })
        break
      }

      case 'SPAWN_PROCESS': {
        const { cmd, args } = payload as { cmd: string; args?: string[] }
        const pid = spawnProcess(cmd, args ?? [])
        self.postMessage({ id, type: 'SPAWN_RESULT', payload: { pid } })
        break
      }

      case 'KILL_PROCESS': {
        const { pid } = payload as { pid: number }
        const ok = killProcess(pid)
        self.postMessage({ id, type: 'KILL_RESULT', payload: { pid, ok } })
        break
      }

      case 'LIST_PROCESSES': {
        const processes = listProcesses()
        self.postMessage({ id, type: 'PROCESS_LIST', payload: { processes } })
        break
      }

      case 'RESOLVE_MODULE': {
        const { from, specifier } = payload as { from: string; specifier: string }
        const resolved = resolveModule(from, specifier)
        self.postMessage({ id, type: 'MODULE_RESOLVED', payload: { resolved } })
        break
      }

      default:
        self.postMessage({
          id,
          type: 'ERROR',
          error: `Unknown message type: ${type}`,
        })
    }
  } catch (err) {
    self.postMessage({ id, type: 'ERROR', error: String(err) })
  }
}

// Auto-init on worker start
init().catch(console.error)
