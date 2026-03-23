/**
 * useContainer — React hook that wires the UI to the container worker.
 * Exposes a typed API: readFile, writeFile, listFiles, build, execute, etc.
 * Manages streaming output and worker lifecycle.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  BuildRequest,
  BuildResult,
  ContainerState,
  ExecuteResult,
  FileEntry,
  OutputLine,
  Process,
  WorkerMessage,
  WorkerResponse,
} from '../types'

// ─── Request ID generator ────────────────────────────────────────────────────

let msgCounter = 0
function nextId(): string {
  return `msg-${++msgCounter}-${Date.now()}`
}

// ─── Default starter files ────────────────────────────────────────────────────

const STARTER_FILES: Record<string, string> = {
  '/index.ts': `// Welcome to WebContainer!
// Write your code here and press Run.

console.log("Hello from WebContainer!")

function greet(name: string): string {
  return \`Hello, \${name}!\`
}

console.log(greet("World"))
`,
  '/utils.ts': `export function add(a: number, b: number): number {
  return a + b
}

export function multiply(a: number, b: number): number {
  return a * b
}
`,
  '/package.json': `{
  "name": "my-webcontainer-project",
  "version": "1.0.0",
  "type": "module"
}
`,
}

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useContainer() {
  const workerRef = useRef<Worker | null>(null)
  const pendingRef = useRef<Map<string, (response: WorkerResponse) => void>>(new Map())

  const [state, setState] = useState<ContainerState>({
    initialized: false,
    files: [],
    processes: [],
    output: [],
    isBuilding: false,
    isExecuting: false,
    currentFile: null,
    openFiles: [],
  })

  // ─── Worker communication ────────────────────────────────────────────────

  const sendMessage = useCallback(
    <T = unknown>(type: WorkerMessage['type'], payload: unknown): Promise<T> => {
      return new Promise((resolve, reject) => {
        const id = nextId()
        const worker = workerRef.current
        if (!worker) {
          reject(new Error('Container worker not initialized'))
          return
        }

        pendingRef.current.set(id, (response) => {
          if (response.error) {
            reject(new Error(response.error))
          } else {
            resolve(response.payload as T)
          }
        })

        worker.postMessage({ id, type, payload } as WorkerMessage)
      })
    },
    []
  )

  // ─── Worker setup ────────────────────────────────────────────────────────

  useEffect(() => {
    const worker = new Worker(
      new URL('../workers/container.worker.ts', import.meta.url),
      { type: 'module' }
    )

    workerRef.current = worker

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const { id, type, payload } = event.data

      // Handle streaming output (not tied to a promise)
      if (type === 'OUTPUT') {
        const line = payload as OutputLine
        setState((prev) => ({
          ...prev,
          output: [...prev.output, line],
        }))
        return
      }

      // Resolve pending promise
      const resolver = pendingRef.current.get(id)
      if (resolver) {
        pendingRef.current.delete(id)
        resolver(event.data)
      }
    }

    worker.onerror = (err) => {
      console.error('[Container Worker Error]', err)
      setState((prev) => ({
        ...prev,
        output: [
          ...prev.output,
          {
            level: 'error',
            text: `Worker error: ${err.message}`,
            timestamp: Date.now(),
          },
        ],
      }))
    }

    // Initialize worker and seed starter files
    ;(async () => {
      try {
        await sendMessage('INIT', {})
        await bootstrapStarterFiles(worker)

        const entries = await listFilesInternal(worker)
        setState((prev) => ({
          ...prev,
          initialized: true,
          files: entries,
          currentFile: entries.find((e) => e.type === 'file')?.path ?? null,
          openFiles: entries
            .filter((e) => e.type === 'file')
            .slice(0, 1)
            .map((e) => e.path),
        }))
      } catch (err) {
        console.error('[Container Init Error]', err)
      }
    })()

    return () => {
      worker.terminate()
      workerRef.current = null
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ─── Internal helpers ────────────────────────────────────────────────────

  async function bootstrapStarterFiles(worker: Worker) {
    // Check if files already exist (persisted from previous session)
    const checkId = nextId()
    const hasFiles = await new Promise<boolean>((resolve) => {
      pendingRef.current.set(checkId, (res) => {
        const entries = (res.payload as { entries: FileEntry[] }).entries
        resolve(entries && entries.length > 0)
      })
      worker.postMessage({ id: checkId, type: 'FS_LIST', payload: { path: '/' } })
    })

    if (hasFiles) return // Files already exist from previous session

    // Seed starter files
    for (const [path, content] of Object.entries(STARTER_FILES)) {
      await new Promise<void>((resolve) => {
        const id = nextId()
        pendingRef.current.set(id, () => resolve())
        worker.postMessage({ id, type: 'FS_WRITE', payload: { path, content } })
      })
    }
  }

  async function listFilesInternal(worker: Worker): Promise<FileEntry[]> {
    return new Promise((resolve) => {
      const id = nextId()
      pendingRef.current.set(id, (res) => {
        resolve((res.payload as { entries: FileEntry[] }).entries ?? [])
      })
      worker.postMessage({ id, type: 'FS_LIST', payload: { path: '/' } })
    })
  }

  // ─── Public API ──────────────────────────────────────────────────────────

  const readFile = useCallback(
    async (path: string): Promise<string> => {
      const result = await sendMessage<{ content: string }>('FS_READ', { path })
      return result.content
    },
    [sendMessage]
  )

  const writeFile = useCallback(
    async (path: string, content: string): Promise<void> => {
      await sendMessage('FS_WRITE', { path, content })
      // Refresh file list
      const entries = await sendMessage<{ entries: FileEntry[] }>('FS_LIST', { path: '/' })
      setState((prev) => ({ ...prev, files: entries.entries ?? [] }))
    },
    [sendMessage]
  )

  const deleteFile = useCallback(
    async (path: string): Promise<void> => {
      await sendMessage('FS_DELETE', { path })
      const entries = await sendMessage<{ entries: FileEntry[] }>('FS_LIST', { path: '/' })
      setState((prev) => ({
        ...prev,
        files: entries.entries ?? [],
        currentFile: prev.currentFile === path ? null : prev.currentFile,
        openFiles: prev.openFiles.filter((f) => f !== path),
      }))
    },
    [sendMessage]
  )

  const createFile = useCallback(
    async (path: string, content = ''): Promise<void> => {
      await sendMessage('FS_WRITE', { path, content })
      const entries = await sendMessage<{ entries: FileEntry[] }>('FS_LIST', { path: '/' })
      setState((prev) => ({
        ...prev,
        files: entries.entries ?? [],
        currentFile: path,
        openFiles: prev.openFiles.includes(path) ? prev.openFiles : [...prev.openFiles, path],
      }))
    },
    [sendMessage]
  )

  const createDir = useCallback(
    async (path: string): Promise<void> => {
      await sendMessage('FS_MKDIR', { path })
      const entries = await sendMessage<{ entries: FileEntry[] }>('FS_LIST', { path: '/' })
      setState((prev) => ({ ...prev, files: entries.entries ?? [] }))
    },
    [sendMessage]
  )

  const build = useCallback(
    async (entryPoint: string, extraFiles?: Record<string, string>): Promise<BuildResult> => {
      setState((prev) => ({ ...prev, isBuilding: true }))
      try {
        const req: BuildRequest = {
          entryPoint,
          files: extraFiles ?? {},
          format: 'iife',
          platform: 'browser',
        }
        return await sendMessage<BuildResult>('BUILD', req)
      } finally {
        setState((prev) => ({ ...prev, isBuilding: false }))
      }
    },
    [sendMessage]
  )

  const execute = useCallback(
    async (code: string): Promise<ExecuteResult> => {
      setState((prev) => ({ ...prev, isExecuting: true }))
      try {
        return await sendMessage<ExecuteResult>('EXECUTE', { code })
      } finally {
        setState((prev) => ({ ...prev, isExecuting: false }))
      }
    },
    [sendMessage]
  )

  const buildAndRun = useCallback(
    async (entryPoint: string): Promise<{ buildResult: BuildResult; execResult?: ExecuteResult }> => {
      const buildResult = await build(entryPoint)
      if (buildResult.errors.length > 0) {
        const errLines: OutputLine[] = buildResult.errors.map((e) => ({
          level: 'error',
          text: `[Build] ${e}`,
          timestamp: Date.now(),
        }))
        setState((prev) => ({ ...prev, output: [...prev.output, ...errLines] }))
        return { buildResult }
      }

      const execResult = await execute(buildResult.code)
      return { buildResult, execResult }
    },
    [build, execute]
  )

  const spawnProcess = useCallback(
    async (cmd: string, args: string[] = []): Promise<number> => {
      const result = await sendMessage<{ pid: number }>('SPAWN_PROCESS', { cmd, args })
      const processes = await sendMessage<{ processes: Process[] }>('LIST_PROCESSES', {})
      setState((prev) => ({ ...prev, processes: processes.processes ?? [] }))
      return result.pid
    },
    [sendMessage]
  )

  const killProcess = useCallback(
    async (pid: number): Promise<void> => {
      await sendMessage('KILL_PROCESS', { pid })
      const processes = await sendMessage<{ processes: Process[] }>('LIST_PROCESSES', {})
      setState((prev) => ({ ...prev, processes: processes.processes ?? [] }))
    },
    [sendMessage]
  )

  const clearOutput = useCallback(() => {
    setState((prev) => ({ ...prev, output: [] }))
  }, [])

  const openFile = useCallback((path: string) => {
    setState((prev) => ({
      ...prev,
      currentFile: path,
      openFiles: prev.openFiles.includes(path) ? prev.openFiles : [...prev.openFiles, path],
    }))
  }, [])

  const closeFile = useCallback((path: string) => {
    setState((prev) => {
      const openFiles = prev.openFiles.filter((f) => f !== path)
      const currentFile =
        prev.currentFile === path ? (openFiles[openFiles.length - 1] ?? null) : prev.currentFile
      return { ...prev, openFiles, currentFile }
    })
  }, [])

  return {
    // State
    ...state,
    // File operations
    readFile,
    writeFile,
    deleteFile,
    createFile,
    createDir,
    openFile,
    closeFile,
    // Build & Execute
    build,
    execute,
    buildAndRun,
    // Process management
    spawnProcess,
    killProcess,
    // Output
    clearOutput,
  }
}
