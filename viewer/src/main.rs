//! Optional Windows Explorer preview component installed by MerrickBro's Model-Viewer.
//! The COM apartment owns the handler and its window for the entire preview.
use std::{path::PathBuf, sync::mpsc, time::Duration};
use windows::{
    core::{Interface, GUID, HSTRING},
    Win32::{
        Foundation::{HWND, RECT},
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::{
            Shell::{IPreviewHandler, PropertiesSystem::IInitializeWithFile},
            WindowsAndMessaging::{
                DispatchMessageW, PeekMessageW, TranslateMessage, MSG, PM_REMOVE,
            },
        },
    },
};
use winreg::{enums::*, RegKey};

const VIEWER: GUID = GUID::from_u128(0x8d0f9c57_3b0e_4e0b_9b53_6a1f7c2e4d90);
const KEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{A2E9C6B4-71D3-4C58-9F0E-5B8D1C3E7A46}_is1";

pub fn installed(needs_roblox: bool) -> Option<PathBuf> {
    let dirs = [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER]
        .into_iter()
        .filter_map(|hive| {
            RegKey::predef(hive)
                .open_subkey(KEY)
                .ok()?
                .get_value::<String, _>("InstallLocation")
                .ok()
                .map(PathBuf::from)
        });
    let standard = ["ProgramW6432", "ProgramFiles", "LOCALAPPDATA"]
        .into_iter()
        .filter_map(|k| {
            std::env::var_os(k).map(|dir| {
                if k == "LOCALAPPDATA" {
                    PathBuf::from(dir).join("Programs")
                } else {
                    dir.into()
                }
            })
        })
        .map(|dir| dir.join("Model-Viewer"));
    dirs.chain(standard)
        .find(|dir| {
            dir.join("Model-Viewer.exe").is_file()
                && (!needs_roblox || dir.join("ui/ext/roblox.js").is_file())
        })
        .map(|dir| dir.join("Model-Viewer.exe"))
}

mod texture;
use serde_json::json;
use std::io::{self, BufRead, Write};
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};

fn report(value: serde_json::Value) {
    println!("{value}");
    let _ = io::stdout().flush();
}

// The main process supplies a history file and a fresh scratch path. Never
// change a download or overwrite an existing file when adapting its format.
fn run() -> Result<(), &'static str> {
    let mut args = std::env::args_os().skip(1);
    let hwnd = args
        .next()
        .and_then(|s| s.to_str()?.parse::<isize>().ok())
        .filter(|v| *v != 0)
        .ok_or("No preview window")?;
    let source = PathBuf::from(args.next().ok_or("No file")?);
    let ext = args.next().ok_or("No format")?;
    let temp = PathBuf::from(args.next().ok_or("No scratch path")?);
    let roblox = ext.to_string_lossy().starts_with("rbx");
    let viewer = installed(roblox).ok_or_else(|| {
        if roblox && installed(false).is_some() {
            "Enable the Roblox expansion in Model-Viewer to preview this file."
        } else {
            "Install Model-Viewer to preview this file."
        }
    })?;
    let mut info = String::new();
    let path = if ext == "ktx"
        || ext == "ktx2"
        || !source
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case(&ext))
    {
        let bytes = std::fs::read(&source).map_err(|_| "Cannot read this download.")?;
        let bytes = if ext == "ktx" || ext == "ktx2" {
            let (glb, label) = texture::model(&bytes)?;
            info = label;
            glb
        } else {
            bytes
        };
        std::fs::File::create_new(&temp)
            .and_then(|mut f| f.write_all(&bytes))
            .map_err(|_| "Cannot create preview file.")?;
        temp
    } else {
        source
    };
    report(json!({"viewer":viewer,"path":path,"info":info}));
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            let Ok([left, top, right, bottom]) = serde_json::from_str::<[i32; 4]>(&line) else {
                break;
            };
            if tx
                .send(RECT {
                    left,
                    top,
                    right,
                    bottom,
                })
                .is_err()
            {
                break;
            }
        }
    });
    let Ok(first) = rx.recv() else { return Ok(()) };
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|_| "Cannot initialize preview.")?;
        let preview = || -> windows::core::Result<()> {
            let handler: IPreviewHandler = CoCreateInstance(&VIEWER, None, CLSCTX_INPROC_SERVER)?;
            let file: IInitializeWithFile = handler.cast()?;
            file.Initialize(&HSTRING::from(path.as_os_str()), 0)?;
            handler.SetWindow(HWND(hwnd as _), &first)?;
            handler.DoPreview()?;
            report(json!({"ready":true}));
            let mut msg = MSG::default();
            loop {
                while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
                match rx.recv_timeout(Duration::from_millis(16)) {
                    Ok(mut rect) => {
                        while let Ok(next) = rx.try_recv() {
                            rect = next;
                        }
                        if let Err(err) = handler.SetRect(&rect) {
                            let _ = handler.Unload();
                            return Err(err);
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                }
            }
            handler.Unload()
        };
        let result = preview();
        CoUninitialize();
        result.map_err(|_| "Inline preview unavailable. Open in Model-Viewer instead.")?;
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        report(json!({"error":error}));
    }
}
