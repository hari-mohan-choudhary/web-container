use std::collections::HashMap;
use wasm_bindgen::prelude::*;
use serde::{Deserialize, Serialize};

// ─── Panic hook setup ─────────────────────────────────────────────────────────

#[wasm_bindgen(start)]
pub fn init() {
    #[cfg(feature = "console_error_panic_hook")]
    console_error_panic_hook::set_once();
}

// ─── Process Model ────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub enum ProcessStatus {
    Running,
    Stopped,
    Error,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Process {
    pub pid: u32,
    pub cmd: String,
    pub args: Vec<String>,
    pub status: ProcessStatus,
    pub started_at: f64, // Unix timestamp (ms)
    pub stdout: Vec<String>,
    pub stderr: Vec<String>,
}

// ─── Container Runtime ────────────────────────────────────────────────────────

#[wasm_bindgen]
pub struct ContainerRuntime {
    processes: HashMap<u32, Process>,
    next_pid: u32,
}

#[wasm_bindgen]
impl ContainerRuntime {
    #[wasm_bindgen(constructor)]
    pub fn new() -> ContainerRuntime {
        ContainerRuntime {
            processes: HashMap::new(),
            next_pid: 1,
        }
    }

    /// Spawn a new process and return its PID.
    #[wasm_bindgen]
    pub fn spawn_process(&mut self, cmd: &str, args: js_sys::Array, started_at: f64) -> u32 {
        let pid = self.next_pid;
        self.next_pid += 1;

        let args_vec: Vec<String> = args
            .iter()
            .map(|v| v.as_string().unwrap_or_default())
            .collect();

        let process = Process {
            pid,
            cmd: cmd.to_string(),
            args: args_vec,
            status: ProcessStatus::Running,
            started_at,
            stdout: Vec::new(),
            stderr: Vec::new(),
        };

        self.processes.insert(pid, process);
        pid
    }

    /// Mark a process as stopped.
    #[wasm_bindgen]
    pub fn kill_process(&mut self, pid: u32) -> bool {
        if let Some(proc) = self.processes.get_mut(&pid) {
            proc.status = ProcessStatus::Stopped;
            true
        } else {
            false
        }
    }

    /// Mark a process as errored.
    #[wasm_bindgen]
    pub fn error_process(&mut self, pid: u32) -> bool {
        if let Some(proc) = self.processes.get_mut(&pid) {
            proc.status = ProcessStatus::Error;
            true
        } else {
            false
        }
    }

    /// Append a line to process stdout.
    #[wasm_bindgen]
    pub fn write_stdout(&mut self, pid: u32, line: &str) -> bool {
        if let Some(proc) = self.processes.get_mut(&pid) {
            proc.stdout.push(line.to_string());
            true
        } else {
            false
        }
    }

    /// Append a line to process stderr.
    #[wasm_bindgen]
    pub fn write_stderr(&mut self, pid: u32, line: &str) -> bool {
        if let Some(proc) = self.processes.get_mut(&pid) {
            proc.stderr.push(line.to_string());
            true
        } else {
            false
        }
    }

    /// Get stdout lines for a process as a JSON array string.
    #[wasm_bindgen]
    pub fn get_stdout(&self, pid: u32) -> String {
        if let Some(proc) = self.processes.get(&pid) {
            serde_json::to_string(&proc.stdout).unwrap_or_default()
        } else {
            "[]".to_string()
        }
    }

    /// Get stderr lines for a process.
    #[wasm_bindgen]
    pub fn get_stderr(&self, pid: u32) -> String {
        if let Some(proc) = self.processes.get(&pid) {
            serde_json::to_string(&proc.stderr).unwrap_or_default()
        } else {
            "[]".to_string()
        }
    }

    /// Get process info as a JSON string.
    #[wasm_bindgen]
    pub fn get_process(&self, pid: u32) -> Option<String> {
        self.processes
            .get(&pid)
            .and_then(|p| serde_json::to_string(p).ok())
    }

    /// Get all processes as a JSON string.
    #[wasm_bindgen]
    pub fn list_processes(&self) -> String {
        let processes: Vec<&Process> = self.processes.values().collect();
        serde_json::to_string(&processes).unwrap_or_else(|_| "[]".to_string())
    }

    /// Node.js-style module resolution algorithm.
    /// Given a requiring file path and a specifier, returns the resolved path.
    #[wasm_bindgen]
    pub fn resolve_module(&self, from: &str, specifier: &str) -> String {
        // Relative imports
        if specifier.starts_with("./") || specifier.starts_with("../") {
            let base = parent_dir(from);
            let joined = join_paths(&base, specifier);
            return resolve_with_extensions(&joined);
        }

        // Absolute path
        if specifier.starts_with('/') {
            return resolve_with_extensions(specifier);
        }

        // Node module (bare specifier) — return as-is, esbuild will handle it
        specifier.to_string()
    }

    /// Kill all running processes.
    #[wasm_bindgen]
    pub fn kill_all(&mut self) {
        for proc in self.processes.values_mut() {
            if proc.status == ProcessStatus::Running {
                proc.status = ProcessStatus::Stopped;
            }
        }
    }

    /// Clear all processes.
    #[wasm_bindgen]
    pub fn clear(&mut self) {
        self.processes.clear();
        self.next_pid = 1;
    }

    /// Return count of running processes.
    #[wasm_bindgen]
    pub fn running_count(&self) -> u32 {
        self.processes
            .values()
            .filter(|p| p.status == ProcessStatus::Running)
            .count() as u32
    }
}

// ─── Path Utilities ───────────────────────────────────────────────────────────

fn parent_dir(path: &str) -> String {
    let path = path.trim_end_matches('/');
    if let Some(idx) = path.rfind('/') {
        path[..idx].to_string()
    } else {
        "/".to_string()
    }
}

fn join_paths(base: &str, relative: &str) -> String {
    let mut parts: Vec<&str> = base.split('/').collect();
    for segment in relative.split('/') {
        match segment {
            "." | "" => {}
            ".." => {
                parts.pop();
            }
            seg => parts.push(seg),
        }
    }
    parts.join("/")
}

fn resolve_with_extensions(path: &str) -> String {
    // If path already has a file extension, return as-is
    if path.contains('.') && !path.ends_with('/') {
        let ext = path.rsplit('.').next().unwrap_or("");
        if matches!(ext, "js" | "ts" | "jsx" | "tsx" | "json" | "css") {
            return path.to_string();
        }
    }

    // Try extensions in order
    for ext in &["ts", "tsx", "js", "jsx", "json"] {
        let candidate = format!("{}.{}", path, ext);
        // In a real runtime we'd check the VFS; here we just return the first candidate
        return candidate;
    }

    path.to_string()
}

// ─── Utility exports ──────────────────────────────────────────────────────────

/// Normalize a file path (resolve . and ..)
#[wasm_bindgen]
pub fn normalize_path(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for segment in path.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            seg => parts.push(seg),
        }
    }
    format!("/{}", parts.join("/"))
}

/// Get the file extension from a path
#[wasm_bindgen]
pub fn file_extension(path: &str) -> String {
    path.rsplit('.').next().unwrap_or("").to_string()
}

/// Get the parent directory of a path
#[wasm_bindgen]
pub fn path_dirname(path: &str) -> String {
    parent_dir(path)
}

/// Get the basename of a path
#[wasm_bindgen]
pub fn path_basename(path: &str) -> String {
    path.trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("")
        .to_string()
}
