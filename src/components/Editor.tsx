/**
 * Monaco Editor wrapper component.
 * - Detects language from file extension
 * - Saves to VFS on change (debounced)
 * - Supports TypeScript, JSX, JSON, CSS
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import MonacoEditor, { type OnMount, type OnChange } from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'

interface EditorProps {
  filePath: string | null
  initialContent?: string
  onChange?: (content: string) => void
  onSave?: (content: string) => void
  readOnly?: boolean
}

function getLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    css: 'css',
    html: 'html',
    md: 'markdown',
    yaml: 'yaml',
    yml: 'yaml',
    rs: 'rust',
    toml: 'ini',
  }
  return map[ext] ?? 'plaintext'
}

export function Editor({ filePath, initialContent = '', onChange, onSave, readOnly = false }: EditorProps) {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const monacoRef = useRef<typeof Monaco | null>(null)
  const [content, setContent] = useState(initialContent)
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Update content when file changes
  useEffect(() => {
    setContent(initialContent)
    if (editorRef.current) {
      const currentVal = editorRef.current.getValue()
      if (currentVal !== initialContent) {
        editorRef.current.setValue(initialContent)
      }
    }
  }, [filePath, initialContent])

  const handleMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor
    monacoRef.current = monaco

    // TypeScript compiler options
    monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
      target: monaco.languages.typescript.ScriptTarget.ES2020,
      module: monaco.languages.typescript.ModuleKind.ESNext,
      moduleResolution: monaco.languages.typescript.ModuleResolutionKind.Bundler,
      jsx: monaco.languages.typescript.JsxEmit.React,
      strict: true,
      allowJs: true,
      esModuleInterop: true,
      allowSyntheticDefaultImports: true,
    })

    monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
      noSemanticValidation: false,
      noSyntaxValidation: false,
    })

    // Keyboard shortcut: Ctrl/Cmd+S to save
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const val = editor.getValue()
      onSave?.(val)
    })

    editor.focus()
  }, [onSave])

  const handleChange: OnChange = useCallback((value) => {
    const val = value ?? ''
    setContent(val)
    onChange?.(val)

    // Auto-save after 500ms of inactivity
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = setTimeout(() => {
      onSave?.(val)
    }, 500)
  }, [onChange, onSave])

  if (!filePath) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        background: '#1e1e1e',
        color: '#6b6b6b',
        fontFamily: 'monospace',
        fontSize: 14,
      }}>
        Select a file to edit
      </div>
    )
  }

  return (
    <MonacoEditor
      height="100%"
      language={getLanguage(filePath)}
      value={content}
      theme="vs-dark"
      onChange={handleChange}
      onMount={handleMount}
      options={{
        fontSize: 14,
        fontFamily: '"Fira Code", "Cascadia Code", Consolas, monospace',
        fontLigatures: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        wordWrap: 'on',
        lineNumbers: 'on',
        renderLineHighlight: 'all',
        cursorBlinking: 'smooth',
        smoothScrolling: true,
        tabSize: 2,
        insertSpaces: true,
        readOnly,
        padding: { top: 12, bottom: 12 },
        automaticLayout: true,
      }}
    />
  )
}
