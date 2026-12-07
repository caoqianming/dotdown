use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::{Channel, InvokeResponseBody};

struct Session {
    master: Box<dyn MasterPty + Send>,
    input: Arc<Mutex<Box<dyn Write + Send>>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Clone, Default)]
pub struct Terminals(Arc<Mutex<HashMap<u32, Session>>>);

impl Terminals {
    pub fn close_all(&self) {
        let sessions = std::mem::take(&mut *self.0.lock().unwrap());
        for (_, mut session) in sessions {
            let _ = session.killer.kill();
        }
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.clamp(2, 1000),
        rows: rows.clamp(1, 500),
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn project_shell(root: &str) -> Result<CommandBuilder, String> {
    if !Path::new(root).is_absolute() || !Path::new(root).is_dir() {
        return Err(format!("项目文件夹不可用：{root}"));
    }
    #[cfg(windows)]
    let mut command = {
        let system = std::env::var_os("SystemRoot").ok_or("无法定位 Windows 系统目录")?;
        let mut shell = CommandBuilder::new(
            Path::new(&system).join(r"System32\WindowsPowerShell\v1.0\powershell.exe"),
        );
        shell.args([
            "-NoLogo",
            "-NoExit",
            "-Command",
            "Set-Location -LiteralPath ([Environment]::CurrentDirectory)",
        ]);
        shell
    };
    #[cfg(not(windows))]
    let mut command =
        CommandBuilder::new(std::env::var_os("SHELL").unwrap_or_else(|| "/bin/sh".into()));
    command.cwd(root);
    command.env("TERM", "xterm-256color");
    Ok(command)
}

#[tauri::command(async)]
pub fn start_terminal(
    root: String,
    cols: u16,
    rows: u16,
    output: Channel<InvokeResponseBody>,
    terminals: tauri::State<'_, Terminals>,
) -> Result<u32, String> {
    spawn_terminal(&root, size(cols, rows), output, terminals.inner().clone())
}

fn spawn_terminal(
    root: &str,
    dimensions: PtySize,
    output: Channel<InvokeResponseBody>,
    sessions: Terminals,
) -> Result<u32, String> {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let command = project_shell(root)?;
    let pair = native_pty_system()
        .openpty(dimensions)
        .map_err(|e| e.to_string())?;
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let mut child = pair
        .slave
        .spawn_command(command)
        .map_err(|e| e.to_string())?;
    drop(pair.slave);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    sessions.0.lock().unwrap().insert(
        id,
        Session {
            master: pair.master,
            input: Arc::new(Mutex::new(writer)),
            killer: child.clone_killer(),
        },
    );
    std::thread::spawn(move || {
        let mut buf = [0; 16384];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0
                || output
                    .send(InvokeResponseBody::Raw(buf[..n].to_vec()))
                    .is_err()
            {
                break;
            }
        }
        let _ = output.send(InvokeResponseBody::Raw(Vec::new()));
    });
    std::thread::spawn(move || {
        let _ = child.wait();
        let session = sessions.0.lock().unwrap().remove(&id);
        drop(session);
    });
    Ok(id)
}

#[tauri::command(async)]
pub fn write_terminal(
    id: u32,
    data: String,
    terminals: tauri::State<'_, Terminals>,
) -> Result<(), String> {
    let input = terminals
        .0
        .lock()
        .unwrap()
        .get(&id)
        .ok_or("终端已退出")?
        .input
        .clone();
    let mut writer = input.lock().unwrap();
    writer.write_all(data.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn resize_terminal(
    id: u32,
    cols: u16,
    rows: u16,
    terminals: tauri::State<'_, Terminals>,
) -> Result<(), String> {
    if let Some(session) = terminals.0.lock().unwrap().get(&id) {
        session
            .master
            .resize(size(cols, rows))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn close_terminal(id: u32, terminals: tauri::State<'_, Terminals>) -> Result<(), String> {
    let session = terminals.0.lock().unwrap().remove(&id);
    if let Some(mut session) = session {
        session.killer.kill().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn powershell_runs_in_project_and_reports_exit() {
        let dir = tempfile::Builder::new()
            .prefix("终端 [demo] ")
            .tempdir()
            .unwrap();
        let sessions = Terminals::default();
        let (send, recv) = mpsc::channel();
        let output = Channel::new(move |body| {
            if let InvokeResponseBody::Raw(bytes) = body {
                let _ = send.send(bytes);
            }
            Ok(())
        });
        let id = spawn_terminal(
            dir.path().to_str().unwrap(),
            size(100, 24),
            output,
            sessions.clone(),
        )
        .unwrap();
        let input = sessions.0.lock().unwrap()[&id].input.clone();
        let mut screen = String::new();
        let mut sent = false;
        loop {
            match recv.recv_timeout(Duration::from_secs(25)) {
                Ok(bytes) if bytes.is_empty() => break,
                Ok(bytes) => {
                    screen.push_str(&String::from_utf8_lossy(&bytes));
                    // ConPTY 启动时向终端模拟器查询光标位置。
                    if screen.contains("\x1b[6n") {
                        input.lock().unwrap().write_all(b"\x1b[1;1R").unwrap();
                        screen = screen.replace("\x1b[6n", "");
                    }
                    if !sent && screen.contains(">") {
                        input
                            .lock()
                            .unwrap()
                            .write_all(
                                b"Set-Content -LiteralPath result.txt -Value (21 * 2); exit\r",
                            )
                            .unwrap();
                        sent = true;
                    }
                }
                Err(e) => {
                    sessions.close_all();
                    panic!("terminal output: {e}, {screen:?}");
                }
            }
        }
        assert!(sent);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("result.txt"))
                .unwrap()
                .trim(),
            "42"
        );
        assert!(sessions.0.lock().unwrap().is_empty());
    }
}
