/**
 * QuickJS Execution Worker
 * Runs user code in an isolated QuickJS sandbox.
 *
 * Message protocol:
 *   IN:  { id, type: 'EXECUTE', payload: ExecuteRequest }
 *   OUT: { id, type: 'EXECUTE_RESULT', payload: ExecuteResult }
 *        { id, type: 'OUTPUT', payload: OutputLine }   ← streaming output
 *        { id, type: 'ERROR', error: string }
 */
import { getQuickJS, type QuickJSContext } from 'quickjs-emscripten'
import type { ExecuteRequest, ExecuteResult, OutputLine } from '../types'

let quickJS: Awaited<ReturnType<typeof getQuickJS>> | null = null

async function ensureQuickJS() {
  if (!quickJS) {
    quickJS = await getQuickJS()
  }
  return quickJS
}

function postOutput(id: string, level: OutputLine['level'], text: string) {
  const line: OutputLine = { level, text, timestamp: Date.now() }
  self.postMessage({ id, type: 'OUTPUT', payload: line })
}

async function executeCode(id: string, request: ExecuteRequest): Promise<ExecuteResult> {
  const QJS = await ensureQuickJS()
  const output: OutputLine[] = []

  const vm: QuickJSContext = QJS.newContext()

  try {
    // ── Console shim ────────────────────────────────────────────────────────
    const consoleObj = vm.newObject()

    const makeConsoleFn = (level: OutputLine['level']) =>
      vm.newFunction(level, (...args) => {
        const text = args
          .map((arg) => {
            const dumped = vm.dump(arg)
            if (typeof dumped === 'string') return dumped
            try {
              return JSON.stringify(dumped, null, 2)
            } catch {
              return String(dumped)
            }
          })
          .join(' ')

        const line: OutputLine = { level, text, timestamp: Date.now() }
        output.push(line)
        postOutput(id, level, text)
        return vm.undefined
      })

    vm.setProp(consoleObj, 'log', makeConsoleFn('log'))
    vm.setProp(consoleObj, 'warn', makeConsoleFn('warn'))
    vm.setProp(consoleObj, 'error', makeConsoleFn('error'))
    vm.setProp(consoleObj, 'info', makeConsoleFn('info'))
    vm.setProp(vm.global, 'console', consoleObj)
    consoleObj.dispose()

    // ── Process shim (Node compat) ───────────────────────────────────────────
    const processObj = vm.newObject()
    const envObj = vm.newObject()
    vm.setProp(envObj, 'NODE_ENV', vm.newString('development'))
    vm.setProp(processObj, 'env', envObj)
    vm.setProp(processObj, 'browser', vm.true)
    vm.setProp(vm.global, 'process', processObj)
    envObj.dispose()
    processObj.dispose()

    // ── Inject context variables ─────────────────────────────────────────────
    if (request.context) {
      for (const [key, value] of Object.entries(request.context)) {
        const jsVal = vm.newString(JSON.stringify(value))
        vm.setProp(vm.global, key, jsVal)
        jsVal.dispose()
      }
    }

    // ── Execute ──────────────────────────────────────────────────────────────
    const result = vm.evalCode(request.code, 'main.js', {
      type: 'module',
    })

    if (result.error) {
      const errDump = vm.dump(result.error)
      result.error.dispose()
      const errMsg = typeof errDump === 'object'
        ? (errDump as { message?: string; stack?: string })?.message ?? String(errDump)
        : String(errDump)

      postOutput(id, 'error', errMsg)
      output.push({ level: 'error', text: errMsg, timestamp: Date.now() })

      return { output, error: errMsg, exitCode: 1 }
    } else {
      result.value.dispose()
      return { output, exitCode: 0 }
    }
  } catch (err) {
    const errMsg = String(err)
    postOutput(id, 'error', errMsg)
    return { output, error: errMsg, exitCode: 1 }
  } finally {
    vm.dispose()
  }
}

// ─── Worker Message Handler ───────────────────────────────────────────────────

self.onmessage = async (event: MessageEvent) => {
  const { id, type, payload } = event.data

  if (type === 'EXECUTE') {
    try {
      const result = await executeCode(id, payload as ExecuteRequest)
      self.postMessage({ id, type: 'EXECUTE_RESULT', payload: result })
    } catch (err) {
      self.postMessage({ id, type: 'ERROR', error: String(err) })
    }
  }
}

// Signal ready
self.postMessage({ id: 'init', type: 'READY' })
