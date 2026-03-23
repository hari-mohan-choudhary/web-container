/**
 * IndexedDB metadata store using the `idb` library.
 * Stores file/directory metadata: path, type, timestamps, size.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { FileEntry } from '../types'

const DB_NAME = 'webcontainer-fs'
const DB_VERSION = 1
const STORE_NAME = 'file-entries'

interface WebContainerDB extends DBSchema {
  [STORE_NAME]: {
    key: string // path
    value: FileEntry
    indexes: {
      'by-parent': string // parent directory path
    }
  }
}

let dbInstance: IDBPDatabase<WebContainerDB> | null = null

async function getDB(): Promise<IDBPDatabase<WebContainerDB>> {
  if (dbInstance) return dbInstance

  dbInstance = await openDB<WebContainerDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      const store = db.createObjectStore(STORE_NAME, { keyPath: 'path' })
      store.createIndex('by-parent', 'path') // will be used for parent lookup
    },
  })

  return dbInstance
}

export async function idbPutEntry(entry: FileEntry): Promise<void> {
  const db = await getDB()
  await db.put(STORE_NAME, entry)
}

export async function idbGetEntry(path: string): Promise<FileEntry | undefined> {
  const db = await getDB()
  return db.get(STORE_NAME, path)
}

export async function idbDeleteEntry(path: string): Promise<void> {
  const db = await getDB()
  await db.delete(STORE_NAME, path)
}

export async function idbGetAllEntries(): Promise<FileEntry[]> {
  const db = await getDB()
  return db.getAll(STORE_NAME)
}

export async function idbGetChildren(parentPath: string): Promise<FileEntry[]> {
  const all = await idbGetAllEntries()
  const normalized = parentPath.endsWith('/') ? parentPath : parentPath + '/'

  return all.filter((entry) => {
    if (entry.path === parentPath) return false
    if (!entry.path.startsWith(normalized)) return false
    // Direct children only (no deeper nesting)
    const rest = entry.path.slice(normalized.length)
    return !rest.includes('/')
  })
}

export async function idbDeleteTree(dirPath: string): Promise<void> {
  const db = await getDB()
  const all = await db.getAll(STORE_NAME)
  const prefix = dirPath.endsWith('/') ? dirPath : dirPath + '/'

  const tx = db.transaction(STORE_NAME, 'readwrite')
  for (const entry of all) {
    if (entry.path === dirPath || entry.path.startsWith(prefix)) {
      tx.store.delete(entry.path)
    }
  }
  await tx.done
}

export async function idbClear(): Promise<void> {
  const db = await getDB()
  await db.clear(STORE_NAME)
}
