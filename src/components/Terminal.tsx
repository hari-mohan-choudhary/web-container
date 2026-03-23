/**
 * Terminal — displays console output from code execution.
 * Uses @xterm/xterm for a rich terminal-like experience.
 */
import { useEffect, useRef } from 'react'
import { Terminal as XTerminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { OutputLine } from '../types'

interface TerminalProps {
  output: OutputLine[]
  onClear?: () => void
}

const LEVEL_COLORS: Record<string, string> = {
  log: '\x1b[37m',    // white
  info: '\x1b[36m',   // cyan
  warn: '\x1b[33m',   // yellow
  error: '\x1b[31m',  // red
  system: '\x1b[90m', // gray
}

const RESET = '\x1b[0m'

export function Terminal({ output, onClear }: TerminalProps) {
  const termRef = useRef<HTMLDivElement>(null)
  const xtermRef = useRef<XTerminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const lastOutputLenRef = useRef(0)

  // Initialize xterm
  useEffect(() => {
    if (!termRef.current) return

    const term = new XTerminal({
      theme: {
        background: '#1e1e1e',
        foreground: '#d4d4d4',
        black: '#000000',
        red: '#cd3131',
        green: '#0dbc79',
        yellow: '#e5e510',
        blue: '#2472c8',
        magenta: '#bc3fbc',
        cyan: '#11a8cd',
        white: '#e5e5e5',
        brightBlack: '#666666',
        cursor: '#d4d4d4',
      },
      fontFamily: '"Fira Code", "Cascadia Code", Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.4,
      cursorBlink: false,
      disableStdin: true,
    })

    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.open(termRef.current)
    fitAddon.fit()

    xtermRef.current = term
    fitAddonRef.current = fitAddon

    term.writeln('\x1b[90m─── WebContainer Terminal ───\x1b[0m')
    term.writeln('')

    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit()
    })
    resizeObserver.observe(termRef.current)

    return () => {
      resizeObserver.disconnect()
      term.dispose()
      xtermRef.current = null
    }
  }, [])

  // Write new output lines incrementally
  useEffect(() => {
    const term = xtermRef.current
    if (!term) return

    const newLines = output.slice(lastOutputLenRef.current)
    lastOutputLenRef.current = output.length

    for (const line of newLines) {
      const color = LEVEL_COLORS[line.level] ?? LEVEL_COLORS.log
      const prefix = line.level === 'system' ? '' : `${color}[${line.level.toUpperCase()}]${RESET} `
      const text = line.text.replace(/\n/g, '\r\n')
      term.writeln(prefix + color + text + RESET)
    }
  }, [output])

  // Handle clear
  const handleClear = () => {
    xtermRef.current?.clear()
    lastOutputLenRef.current = 0
    onClear?.()
  }

  return (
    <div style={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      background: '#1e1e1e',
    }}>
      {/* Toolbar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '4px 12px',
        background: '#2d2d2d',
        borderBottom: '1px solid #3c3c3c',
        flexShrink: 0,
      }}>
        <span style={{ color: '#cccccc', fontSize: 12 }}>TERMINAL</span>
        <button
          onClick={handleClear}
          title="Clear terminal"
          style={{
            background: 'none',
            border: 'none',
            color: '#888',
            cursor: 'pointer',
            fontSize: 11,
            padding: '2px 6px',
          }}
        >
          Clear
        </button>
      </div>
      {/* xterm container */}
      <div
        ref={termRef}
        style={{ flex: 1, overflow: 'hidden', padding: '4px 8px' }}
      />
    </div>
  )
}
