/**
 * App — main layout and orchestration.
 *
 * Layout:
 *   ┌──────────┬──────────────────────┬──────────────────┐
 *   │ FileTree │     Monaco Editor    │  Terminal/Preview│
 *   │ (220px)  │     (flex 1)         │   (420px)        │
 *   └──────────┴──────────────────────┴──────────────────┘
 */
import { useCallback, useEffect, useState } from 'react'
import { Editor } from './components/Editor'
import { FileTree } from './components/FileTree'
import { Terminal } from './components/Terminal'
import { Preview } from './components/Preview'
import { useContainer } from './hooks/useContainer'
import './App.css'

type RightPanelTab = 'terminal' | 'preview'

export default function App() {
  const {
    initialized,
    files,
    currentFile,
    openFiles,
    output,
    isBuilding,
    isExecuting,
    readFile,
    writeFile,
    createFile,
    createDir,
    deleteFile,
    openFile,
    closeFile,
    buildAndRun,
    clearOutput,
  } = useContainer()

  const [fileContents, setFileContents] = useState<Record<string, string>>({})
  const [rightTab, setRightTab] = useState<RightPanelTab>('terminal')
  const [previewCode, setPreviewCode] = useState<string | null>(null)

  // Load file content when active file changes
  useEffect(() => {
    if (!currentFile || fileContents[currentFile] !== undefined) return
    readFile(currentFile)
      .then((content) => setFileContents((prev) => ({ ...prev, [currentFile]: content })))
      .catch(console.error)
  }, [currentFile, fileContents, readFile])

  // Load content for all open files
  useEffect(() => {
    for (const path of openFiles) {
      if (fileContents[path] === undefined) {
        readFile(path)
          .then((content) => setFileContents((prev) => ({ ...prev, [path]: content })))
          .catch(console.error)
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFiles])

  const handleFileSave = useCallback(
    async (path: string, content: string) => {
      await writeFile(path, content)
      setFileContents((prev) => ({ ...prev, [path]: content }))
    },
    [writeFile]
  )

  const handleRun = useCallback(async () => {
    if (!currentFile) return
    clearOutput()
    setRightTab('terminal')

    const { buildResult, execResult } = await buildAndRun(currentFile)

    if (buildResult.errors.length === 0 && buildResult.code) {
      setPreviewCode(buildResult.code)
    }

    if (execResult && execResult.exitCode === 0) {
      // Auto-switch to preview for DOM-targeting code
      if (buildResult.code.includes('document') || buildResult.code.includes('innerHTML')) {
        setRightTab('preview')
      }
    }
  }, [currentFile, buildAndRun, clearOutput])

  if (!initialized) {
    return (
      <div className="loading-screen">
        <div className="loading-icon">⚙️</div>
        <div>Initializing WebContainer...</div>
        <div className="loading-sub">Loading WASM runtimes</div>
      </div>
    )
  }

  return (
    <div className="app">
      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <div className="toolbar">
        <span className="toolbar-title">🐳 WebContainer</span>

        <button
          className={`run-btn ${isBuilding || isExecuting ? 'running' : ''}`}
          onClick={handleRun}
          disabled={isBuilding || isExecuting || !currentFile}
        >
          {isBuilding ? '⚙ Building...' : isExecuting ? '▶ Running...' : '▶ Run'}
        </button>

        <div className="toolbar-spacer" />

        <div className="tab-group">
          {(['terminal', 'preview'] as RightPanelTab[]).map((tab) => (
            <button
              key={tab}
              className={`tab-btn ${rightTab === tab ? 'active' : ''}`}
              onClick={() => setRightTab(tab)}
            >
              {tab === 'terminal' ? '⬛ Terminal' : '🔲 Preview'}
            </button>
          ))}
        </div>
      </div>

      {/* ── Main content ─────────────────────────────────────────────────── */}
      <div className="main-content">
        {/* File Tree */}
        <div className="file-tree-panel">
          <FileTree
            files={files}
            currentFile={currentFile}
            onOpenFile={openFile}
            onCreateFile={createFile}
            onCreateDir={createDir}
            onDeleteFile={deleteFile}
          />
        </div>

        {/* Editor pane */}
        <div className="editor-pane">
          {/* File tabs */}
          <div className="file-tabs">
            {openFiles.map((path) => {
              const name = path.split('/').pop() ?? path
              const isActive = path === currentFile
              return (
                <div
                  key={path}
                  className={`file-tab ${isActive ? 'active' : ''}`}
                  onClick={() => openFile(path)}
                >
                  <span>{name}</span>
                  <button
                    className="close-tab"
                    onClick={(e) => { e.stopPropagation(); closeFile(path) }}
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>

          {/* Monaco editor */}
          <div className="editor-body">
            <Editor
              key={currentFile}
              filePath={currentFile}
              initialContent={currentFile ? (fileContents[currentFile] ?? '') : ''}
              onSave={(content) => {
                if (currentFile) handleFileSave(currentFile, content)
              }}
            />
          </div>
        </div>

        {/* Right panel: Terminal or Preview */}
        <div className="right-panel">
          {rightTab === 'terminal' ? (
            <Terminal output={output} onClear={clearOutput} />
          ) : (
            <Preview code={previewCode} />
          )}
        </div>
      </div>
    </div>
  )
}
