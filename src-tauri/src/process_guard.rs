use std::path::Path;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

/// Returns true if any running process matches `executable_path` or resides inside `install_dir`.
pub fn is_executable_running(install_dir: &Path, executable_path: &Path) -> bool {
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
    );

    let target_exe = std::fs::canonicalize(executable_path)
        .unwrap_or_else(|_| executable_path.to_path_buf());
    let target_dir = std::fs::canonicalize(install_dir)
        .unwrap_or_else(|_| install_dir.to_path_buf());

    system.processes().values().any(|process| {
        let Some(exe) = process.exe() else {
            return false;
        };
        let proc_exe = std::fs::canonicalize(exe).unwrap_or_else(|_| exe.to_path_buf());
        proc_exe == target_exe || proc_exe.starts_with(&target_dir)
    })
}
