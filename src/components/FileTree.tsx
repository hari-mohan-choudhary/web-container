/**
 * FileTree — sidebar file explorer.
 * Displays the VFS tree with create/delete/rename actions.
 */
import { useState } from 'react'
import type { FileEntry } from '../types'

interface FileTreeProps {
  files: FileEntry[]
  currentFile: string | null
  onOpenFile: (path: string) => void
  onCreateFile: (path: string) => void
  onCreateDir: (path: string) => void
  onDeleteFile: (path: string) => void
}

const FILE_ICONS: Record<string, string> = {
  ts: '📄',
  tsx: '⚛️',
  js: '📜',
  jsx: '⚛️',
  json: '📋',
  css: '🎨',
  html: '🌐',
  md: '📝',
  rs: '🦀',
  toml: '⚙️',
}

function getFileIcon(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return FILE_ICONS[ext] ?? '📄'
}

function buildTree(files: FileEntry[]): TreeNode {
  const root: TreeNode = { name: '/', path: '/', type: 'directory', children: {} }

  for (const entry of files) {
    const parts = entry.path.replace(/^\//, '').split('/')
    let node = root

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      if (!node.children![part]) {
        node.children![part] = {
          name: part,
          path: '/' + parts.slice(0, i + 1).join('/'),
          type: i === parts.length - 1 ? entry.type : 'directory',
          children: {},
        }
      }
      node = node.children![part]
    }
  }

  return root
}

interface TreeNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: Record<string, TreeNode>
}

interface TreeNodeViewProps {
  node: TreeNode
  depth: number
  currentFile: string | null
  onOpenFile: (path: string) => void
  onDeleteFile: (path: string) => void
}

function TreeNodeView({ node, depth, currentFile, onOpenFile, onDeleteFile }: TreeNodeViewProps) {
  const [expanded, setExpanded] = useState(true)
  const [hovered, setHovered] = useState(false)
  const isActive = node.path === currentFile
  const indent = depth * 16

  if (node.path === '/') {
    // Render root's children directly
    const children = Object.values(node.children ?? {}).sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return (
      <div>
        {children.map((child) => (
          <TreeNodeView
            key={child.path}
            node={child}
            depth={0}
            currentFile={currentFile}
            onOpenFile={onOpenFile}
            onDeleteFile={onDeleteFile}
          />
        ))}
      </div>
    )
  }

  if (node.type === 'directory') {
    const children = Object.values(node.children ?? {}).sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
      return a.name.localeCompare(b.name)
    })

    return (
      <div>
        <div
          onClick={() => setExpanded(!expanded)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '3px 8px',
            paddingLeft: indent + 8,
            cursor: 'pointer',
            color: '#cccccc',
            fontSize: 13,
            userSelect: 'none',
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          <span style={{ fontSize: 10, color: '#888' }}>{expanded ? '▾' : '▸'}</span>
          <span style={{ marginRight: 4 }}>📁</span>
          <span style={{ flex: 1 }}>{node.name}</span>
        </div>
        {expanded && children.map((child) => (
          <TreeNodeView
            key={child.path}
            node={child}
            depth={depth + 1}
            currentFile={currentFile}
            onOpenFile={onOpenFile}
            onDeleteFile={onDeleteFile}
          />
        ))}
      </div>
    )
  }

  return (
    <div
      onClick={() => onOpenFile(node.path)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: '3px 8px',
        paddingLeft: indent + 24,
        cursor: 'pointer',
        background: isActive ? '#2a2d2e' : hovered ? '#1f2023' : 'transparent',
        color: isActive ? '#ffffff' : '#cccccc',
        fontSize: 13,
        borderLeft: isActive ? '2px solid #007acc' : '2px solid transparent',
        userSelect: 'none',
      }}
    >
      <span style={{ marginRight: 4 }}>{getFileIcon(node.path)}</span>
      <span style={{ flex: 1 }}>{node.name}</span>
      {hovered && (
        <button
          onClick={(e) => { e.stopPropagation(); onDeleteFile(node.path) }}
          title="Delete file"
          style={{
            background: 'none',
            border: 'none',
            color: '#ff6b6b',
            cursor: 'pointer',
            padding: '0 2px',
            fontSize: 12,
            lineHeight: 1,
          }}
        >
          ✕
        </button>
      )}
    </div>
  )
}

export function FileTree({ files, currentFile, onOpenFile, onCreateFile, onDeleteFile }: FileTreeProps) {
  const [newFileName, setNewFileName] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  const tree = buildTree(files)

  const handleCreate = () => {
    const name = newFileName.trim()
    if (!name) return
    const path = name.startsWith('/') ? name : '/' + name
    onCreateFile(path)
    setNewFileName('')
    setIsCreating(false)
  }

  return (
    <div style={{
      height: '100%',
      background: '#252526',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        padding: '8px 12px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottom: '1px solid #3c3c3c',
        flexShrink: 0,
      }}>
        <span style={{ color: '#bbbbbb', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1 }}>
          Explorer
        </span>
        <button
          onClick={() => setIsCreating(true)}
          title="New file"
          style={{
            background: 'none',
            border: 'none',
            color: '#cccccc',
            cursor: 'pointer',
            fontSize: 16,
            lineHeight: 1,
            padding: '2px 4px',
          }}
        >
          +
        </button>
      </div>

      {/* New file input */}
      {isCreating && (
        <div style={{ padding: '6px 8px', borderBottom: '1px solid #3c3c3c', flexShrink: 0 }}>
          <input
            autoFocus
            value={newFileName}
            onChange={(e) => setNewFileName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreate()
              if (e.key === 'Escape') { setIsCreating(false); setNewFileName('') }
            }}
            onBlur={() => { if (!newFileName) setIsCreating(false) }}
            placeholder="filename.ts"
            style={{
              width: '100%',
              background: '#3c3c3c',
              border: '1px solid #007acc',
              color: '#cccccc',
              padding: '4px 6px',
              fontSize: 12,
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
      )}

      {/* Tree */}
      <div style={{ flex: 1, overflowY: 'auto', paddingTop: 4 }}>
        {files.length === 0 ? (
          <div style={{ color: '#6b6b6b', fontSize: 12, padding: '12px 16px', textAlign: 'center' }}>
            No files yet. Click + to create one.
          </div>
        ) : (
          <TreeNodeView
            node={tree}
            depth={0}
            currentFile={currentFile}
            onOpenFile={onOpenFile}
            onDeleteFile={onDeleteFile}
          />
        )}
      </div>
    </div>
  )
}
