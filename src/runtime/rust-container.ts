/**
 * TypeScript wrapper for the Rust WASM container runtime.
 * Loads the WASM module and exposes a typed API.
 */
import type { Process } from '../types'

// Types matching Rust serialization
interface RustProcess {
  pid: number
  cmd: string
  args: string[]
  status: 'Running' | 'Stopped' | 'Error'
  started_at: number
  stdout: string[]
  stderr: string[]
}

// Rust WASM module interface
interface WasmModule {
  ContainerRuntime: new () => WasmContainerRuntime
  normalize_path: (path: string) => string
  file_extension: (path: string) => string
  path_dirname: (path: string) => string
  path_basename: (path: string) => string
}

interface WasmContainerRuntime {
  spawn_process: (cmd: string, args: string[], startedAt: number) => number
  kill_process: (pid: number) => boolean
  error_process: (pid: number) => boolean
  write_stdout: (pid: number, line: string) => boolean
  write_stderr: (pid: number, line: string) => boolean
  get_stdout: (pid: number) => string
  get_stderr: (pid: number) => string
  get_process: (pid: number) => string | undefined
  list_processes: () => string
  resolve_module: (from: string, specifier: string) => string
  kill_all: () => void
  clear: () => void
  running_count: () => number
}

let wasmModule: WasmModule | null = null
let runtimeInstance: WasmContainerRuntime | null = null

/** Load and initialize the Rust WASM module */
export async function initRustRuntime(): Promise<void> {
  if (wasmModule) return

  // Dynamic import of the wasm-pack generated JS glue.
  // Uses Function constructor to bypass Rollup/Vite static analysis —
  // the file lives in public/wasm/ and is served at runtime, not bundled.
  // eslint-disable-next-line no-new-func
  const dynamicImport = new Function('url', 'return import(url)') as (url: string) => Promise<unknown>
  const mod = await dynamicImport('/wasm/web_container_runtime.js') as WasmModule

  // Initialize the WASM binary
  const wasmInit = (mod as unknown as { default: (input?: unknown) => Promise<void> }).default
  await wasmInit('/wasm/web_container_runtime_bg.wasm')

  wasmModule = mod
  runtimeInstance = new mod.ContainerRuntime()
}

function getRuntime(): WasmContainerRuntime {
  if (!runtimeInstance) {
    throw new Error('Rust runtime not initialized. Call initRustRuntime() first.')
  }
  return runtimeInstance
}

// ─── Process API ──────────────────────────────────────────────────────────────

export function spawnProcess(cmd: string, args: string[] = []): number {
  const rt = getRuntime()
  return rt.spawn_process(cmd, args, Date.now())
}

export function killProcess(pid: number): boolean {
  return getRuntime().kill_process(pid)
}

export function errorProcess(pid: number): boolean {
  return getRuntime().error_process(pid)
}

export function writeStdout(pid: number, line: string): boolean {
  return getRuntime().write_stdout(pid, line)
}

export function writeStderr(pid: number, line: string): boolean {
  return getRuntime().write_stderr(pid, line)
}

export function getStdout(pid: number): string[] {
  return JSON.parse(getRuntime().get_stdout(pid))
}

export function getStderr(pid: number): string[] {
  return JSON.parse(getRuntime().get_stderr(pid))
}

export function listProcesses(): Process[] {
  const raw: RustProcess[] = JSON.parse(getRuntime().list_processes())
  return raw.map(toProcess)
}

export function getProcess(pid: number): Process | null {
  const raw = getRuntime().get_process(pid)
  if (!raw) return null
  return toProcess(JSON.parse(raw))
}

export function killAll(): void {
  getRuntime().kill_all()
}

export function clearProcesses(): void {
  getRuntime().clear()
}

export function runningCount(): number {
  return getRuntime().running_count()
}

// ─── Module Resolution API ────────────────────────────────────────────────────

export function resolveModule(from: string, specifier: string): string {
  return getRuntime().resolve_module(from, specifier)
}

// ─── Path Utilities ───────────────────────────────────────────────────────────

export function normalizePath(path: string): string {
  if (!wasmModule) return path
  return wasmModule.normalize_path(path)
}

export function fileExtension(path: string): string {
  if (!wasmModule) return ''
  return wasmModule.file_extension(path)
}

export function pathDirname(path: string): string {
  if (!wasmModule) return ''
  return wasmModule.path_dirname(path)
}

export function pathBasename(path: string): string {
  if (!wasmModule) return ''
  return wasmModule.path_basename(path)
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function toProcess(r: RustProcess): Process {
  return {
    pid: r.pid,
    cmd: r.cmd,
    args: r.args,
    status: r.status === 'Running' ? 'running' : r.status === 'Error' ? 'error' : 'stopped',
    startedAt: r.started_at,
  }
}
