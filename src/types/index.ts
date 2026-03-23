// ─── File System Types ────────────────────────────────────────────────────────

export type FileType = 'file' | 'directory'

export interface FileEntry {
  path: string
  name: string
  type: FileType
  size: number
  createdAt: number
  updatedAt: number
}

export interface DirectoryEntry {
  path: string
  name: string
  type: 'directory'
  children: (FileEntry | DirectoryEntry)[]
}

// ─── Worker Message Types ─────────────────────────────────────────────────────

export type WorkerMessageType =
  | 'FS_READ'
  | 'FS_WRITE'
  | 'FS_LIST'
  | 'FS_DELETE'
  | 'FS_MKDIR'
  | 'BUILD'
  | 'EXECUTE'
  | 'SPAWN_PROCESS'
  | 'KILL_PROCESS'
  | 'LIST_PROCESSES'
  | 'RESOLVE_MODULE'
  | 'INIT'

export type WorkerResponseType =
  | 'FS_READ_RESULT'
  | 'FS_WRITE_RESULT'
  | 'FS_LIST_RESULT'
  | 'FS_DELETE_RESULT'
  | 'FS_MKDIR_RESULT'
  | 'BUILD_RESULT'
  | 'EXECUTE_RESULT'
  | 'SPAWN_RESULT'
  | 'KILL_RESULT'
  | 'PROCESS_LIST'
  | 'MODULE_RESOLVED'
  | 'OUTPUT'
  | 'ERROR'
  | 'INIT_DONE'

export interface WorkerMessage {
  id: string
  type: WorkerMessageType
  payload: unknown
}

export interface WorkerResponse {
  id: string
  type: WorkerResponseType
  payload: unknown
  error?: string
}

// ─── Process Types ────────────────────────────────────────────────────────────

export type ProcessStatus = 'running' | 'stopped' | 'error'

export interface Process {
  pid: number
  cmd: string
  args: string[]
  status: ProcessStatus
  startedAt: number
}

// ─── Build Types ──────────────────────────────────────────────────────────────

export interface BuildRequest {
  entryPoint: string
  files: Record<string, string> // path → content
  format?: 'esm' | 'cjs' | 'iife'
  platform?: 'browser' | 'node'
}

export interface BuildResult {
  code: string
  map?: string
  errors: string[]
  warnings: string[]
}

// ─── Execution Types ──────────────────────────────────────────────────────────

export interface ExecuteRequest {
  code: string
  context?: Record<string, unknown>
}

export interface ExecuteResult {
  output: OutputLine[]
  error?: string
  exitCode: number
}

// ─── Terminal Types ───────────────────────────────────────────────────────────

export type OutputLevel = 'log' | 'warn' | 'error' | 'info' | 'system'

export interface OutputLine {
  level: OutputLevel
  text: string
  timestamp: number
}

// ─── Container State ──────────────────────────────────────────────────────────

export interface ContainerState {
  initialized: boolean
  files: FileEntry[]
  processes: Process[]
  output: OutputLine[]
  isBuilding: boolean
  isExecuting: boolean
  currentFile: string | null
  openFiles: string[]
}
