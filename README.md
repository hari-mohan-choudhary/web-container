# WebContainer

A browser-based code execution environment built with React, TypeScript, and WebAssembly. Write, build, and run TypeScript/JavaScript code entirely in the browser — no server required.

## Features

- **Monaco Editor** — VS Code's editor with syntax highlighting and IntelliSense
- **In-browser bundler** — esbuild-wasm bundles TypeScript/JSX files via a Virtual File System
- **Sandboxed execution** — Code runs inside a QuickJS WASM sandbox (isolated from the browser's JS engine)
- **Rust WASM runtime** — Process management and module resolution handled by a Rust-compiled WASM module
- **Persistent file system** — Files are stored in OPFS (Origin Private File System) and indexed in IndexedDB; they survive page reloads
- **Preview panel** — DOM-targeting code is rendered in a live preview iframe
- **Terminal output** — Streaming `console.log` / `warn` / `error` output from executed code
- **File tree** — Create, open, and delete files and directories

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│                     React UI (main thread)               │
│  FileTree │ Monaco Editor │ Terminal / Preview           │
└──────────────────────┬───────────────────────────────────┘
                       │ postMessage
          ┌────────────▼─────────────┐
          │   container.worker.ts    │  ← orchestration hub
          │  - VFS (OPFS + IndexedDB)│
          │  - Rust WASM runtime     │
          └──────┬──────────┬────────┘
                 │          │
    ┌────────────▼──┐  ┌────▼──────────────┐
    │ esbuild.worker│  │ quickjs.worker    │
    │ (bundling)    │  │ (safe execution)  │
    └───────────────┘  └───────────────────┘
```

| Layer | Technology | Role |
|---|---|---|
| UI | React 19 + Monaco Editor | Editor, file tree, terminal, preview |
| Build | esbuild-wasm | Bundles TS/JS/JSX from VFS |
| Execute | quickjs-emscripten | Sandboxed JS runtime |
| Runtime | Rust → WASM (wasm-pack) | Process table, module resolution, path utils |
| Storage | OPFS + IndexedDB | Persistent virtual file system |

## Getting Started

### Prerequisites

- Node.js 18+
- npm

### Install & Run

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

> **Note:** The dev server sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` headers — required for OPFS synchronous access and `SharedArrayBuffer`.

### Build for Production

```bash
npm run build
```

Output is in `dist/`. The same COOP/COEP headers must be set by your production server.

## Usage

1. **Edit** — Select a file in the file tree and edit it in the Monaco editor. Files auto-save on `Ctrl+S` / `Cmd+S`.
2. **Run** — Click **▶ Run** in the toolbar to bundle and execute the current file.
3. **Terminal** — Switch to the Terminal tab to see `console.log` output, errors, and build diagnostics.
4. **Preview** — Code that writes to the DOM (uses `document` / `innerHTML`) automatically switches to the Preview tab.
5. **Files** — Use the file tree toolbar to create files, create directories, or delete entries.

## Project Structure

```
src/
├── components/
│   ├── Editor.tsx        # Monaco editor wrapper
│   ├── FileTree.tsx      # File explorer
│   ├── Terminal.tsx      # Output terminal
│   └── Preview.tsx       # DOM preview iframe
├── hooks/
│   └── useContainer.ts   # React hook — wires UI to the container worker
├── workers/
│   ├── container.worker.ts  # Orchestration hub (VFS, build, execute routing)
│   ├── esbuild.worker.ts    # esbuild-wasm bundler worker
│   └── quickjs.worker.ts    # QuickJS sandboxed execution worker
├── fs/
│   ├── opfs.ts           # Origin Private File System helpers
│   ├── indexdb.ts        # IndexedDB metadata store
│   └── vfs.ts            # Virtual File System abstraction
├── runtime/
│   └── rust-container.ts # TypeScript wrapper for the Rust WASM module
└── types/
    └── index.ts          # Shared TypeScript types
```

The Rust WASM runtime lives in `rust-runtime/` and is served from `public/wasm/`.

## Tech Stack

- [React 19](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [Vite 7](https://vite.dev/)
- [@monaco-editor/react](https://github.com/suren-atoyan/monaco-react)
- [esbuild-wasm](https://esbuild.github.io/)
- [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten)
- [xterm.js](https://xtermjs.org/)
- [idb](https://github.com/jakearchibald/idb)
