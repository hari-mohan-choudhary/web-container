/**
 * Virtual File System (VFS) — unified API layer.
 * Combines OPFS (actual file data) with IndexedDB (metadata/file tree).
 * Emits events for UI synchronization.
 */
import {
  opfsReadFile,
  opfsWriteFile,
  opfsDeleteFile,
  opfsMkdir,
  opfsListAll,
  opfsFileSize,
} from './opfs'
import {
  idbPutEntry,
  idbGetEntry,
  idbGetAllEntries,
  idbGetChildren,
  idbDeleteEntry,
  idbDeleteTree,
} from './indexdb'
import type { FileEntry } from '../types'

// ─── Event Emitter ────────────────────────────────────────────────────────────

type VFSEventType = 'change' | 'create' | 'delete' | 'rename'

interface VFSEvent {
  type: VFSEventType
  path: string
}

type VFSListener = (event: VFSEvent) => void

const listeners: VFSListener[] = []

export function onVFSChange(listener: VFSListener): () => void {
  listeners.push(listener)
  return () => {
    const idx = listeners.indexOf(listener)
    if (idx !== -1) listeners.splice(idx, 1)
  }
}

function emit(type: VFSEventType, path: string) {
  const event: VFSEvent = { type, path }
  listeners.forEach((l) => l(event))
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parentPath(filePath: string): string {
  const parts = filePath.replace(/\/$/, '').split('/')
  parts.pop()
  return parts.join('/') || '/'
}

function basename(filePath: string): string {
  return filePath.replace(/\/$/, '').split('/').pop() || ''
}

// ─── VFS API ──────────────────────────────────────────────────────────────────

export async function vfsReadFile(path: string): Promise<string> {
  return opfsReadFile(path)
}

export async function vfsWriteFile(path: string, content: string): Promise<void> {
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
  })

  emit(existing ? 'change' : 'create', path)
}

export async function vfsMkdir(path: string): Promise<void> {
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
  })

  if (!existing) emit('create', path)
}

export async function vfsDeleteFile(path: string): Promise<void> {
  await opfsDeleteFile(path)
  await idbDeleteEntry(path)
  emit('delete', path)
}

export async function vfsDeleteDir(path: string): Promise<void> {
  await idbDeleteTree(path)
  // OPFS directory removal via iterative deletion
  const allFiles = await opfsListAll(path)
  for (const filePath of allFiles) {
    try {
      await opfsDeleteFile(filePath)
    } catch {
      // ignore individual errors
    }
  }
  emit('delete', path)
}

export async function vfsListAll(): Promise<FileEntry[]> {
  return idbGetAllEntries()
}

export async function vfsListDir(dirPath: string): Promise<FileEntry[]> {
  return idbGetChildren(dirPath)
}

export async function vfsGetEntry(path: string): Promise<FileEntry | undefined> {
  return idbGetEntry(path)
}

/** Load all files as a map of path → content (for esbuild virtual FS plugin) */
export async function vfsSnapshot(): Promise<Record<string, string>> {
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

/** Bootstrap: seed the VFS with default project files */
export async function vfsBootstrap(
  files: Record<string, string>
): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    const dirPath = parentPath(path)
    if (dirPath && dirPath !== '/') {
      await vfsMkdir(dirPath)
    }
    await vfsWriteFile(path, content)
  }
}
