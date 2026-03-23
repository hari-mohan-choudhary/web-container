/**
 * OPFS (Origin Private File System) helpers.
 * Provides async read/write/delete/list over the browser's private FS.
 * Works from both main thread and Web Workers.
 */

// FileSystemDirectoryHandle async iteration helpers
type DirEntry = [string, FileSystemHandle]

async function iterateDir(dir: FileSystemDirectoryHandle): Promise<DirEntry[]> {
  const entries: DirEntry[] = []
  for await (const entry of dir.entries()) {
    entries.push(entry as DirEntry)
  }
  return entries
}

async function getRootDir(): Promise<FileSystemDirectoryHandle> {
  return navigator.storage.getDirectory()
}

/**
 * Resolve a path like "/src/index.ts" into nested directory handles,
 * creating intermediate directories if requested.
 */
async function resolvePath(
  path: string,
  create = false
): Promise<{ dir: FileSystemDirectoryHandle; name: string }> {
  const parts = path.replace(/^\/+/, '').split('/')
  const name = parts.pop()!
  let dir = await getRootDir()

  for (const part of parts) {
    if (!part) continue
    dir = await dir.getDirectoryHandle(part, { create })
  }

  return { dir, name }
}

export async function opfsReadFile(path: string): Promise<string> {
  const { dir, name } = await resolvePath(path)
  const fileHandle = await dir.getFileHandle(name)
  const file = await fileHandle.getFile()
  return file.text()
}

export async function opfsWriteFile(path: string, content: string): Promise<void> {
  const { dir, name } = await resolvePath(path, true)
  const fileHandle = await dir.getFileHandle(name, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(content)
  await writable.close()
}

export async function opfsDeleteFile(path: string): Promise<void> {
  const { dir, name } = await resolvePath(path)
  await dir.removeEntry(name)
}

export async function opfsMkdir(path: string): Promise<void> {
  const parts = path.replace(/^\/+/, '').split('/')
  let dir = await getRootDir()
  for (const part of parts) {
    if (!part) continue
    dir = await dir.getDirectoryHandle(part, { create: true })
  }
}

export async function opfsListDir(path: string): Promise<string[]> {
  const parts = path.replace(/^\/+/, '').split('/').filter(Boolean)
  let dir = await getRootDir()

  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part)
  }

  const entries = await iterateDir(dir)
  return entries.map(([name]) => name)
}

export async function opfsExists(path: string): Promise<boolean> {
  try {
    const { dir, name } = await resolvePath(path)
    try {
      await dir.getFileHandle(name)
      return true
    } catch {
      await dir.getDirectoryHandle(name)
      return true
    }
  } catch {
    return false
  }
}

export async function opfsFileSize(path: string): Promise<number> {
  const { dir, name } = await resolvePath(path)
  const fileHandle = await dir.getFileHandle(name)
  const file = await fileHandle.getFile()
  return file.size
}

/** Recursively list all file paths under a directory */
export async function opfsListAll(basePath = '/'): Promise<string[]> {
  const parts = basePath.replace(/^\/+/, '').split('/').filter(Boolean)
  let dir = await getRootDir()

  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part)
  }

  return collectPaths(dir, basePath.endsWith('/') ? basePath : basePath + '/')
}

async function collectPaths(
  dir: FileSystemDirectoryHandle,
  prefix: string
): Promise<string[]> {
  const result: string[] = []
  const entries = await iterateDir(dir)

  for (const [name, handle] of entries) {
    const fullPath = prefix + name
    if (handle.kind === 'file') {
      result.push(fullPath)
    } else {
      const nested = await collectPaths(handle as FileSystemDirectoryHandle, fullPath + '/')
      result.push(...nested)
    }
  }
  return result
}
