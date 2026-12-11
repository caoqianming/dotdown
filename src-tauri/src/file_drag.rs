use std::path::PathBuf;
use tauri::{async_runtime::channel, WebviewWindow};
use windows::{
    core::{Result as WinResult, HSTRING},
    Win32::{
        System::{
            Com::IDataObject,
            Ole::{OleInitialize, OleUninitialize, DROPEFFECT_COPY},
        },
        UI::Shell::{
            BHID_DataObject, Common::ITEMIDLIST, ILFree, SHCreateShellItemArrayFromIDLists,
            SHDoDragDrop, SHParseDisplayName,
        },
    },
};

struct ShellId(*mut ITEMIDLIST);

impl Drop for ShellId {
    fn drop(&mut self) {
        unsafe { ILFree(Some(self.0)) };
    }
}

// The Shell data object exposes CF_HDROP for filesystem items, including directories.
fn file_data(paths: &[PathBuf]) -> WinResult<IDataObject> {
    let mut ids = Vec::with_capacity(paths.len());
    for path in paths {
        let mut id = std::ptr::null_mut();
        unsafe { SHParseDisplayName(&HSTRING::from(path.as_os_str()), None, &mut id, 0, None)? };
        ids.push(ShellId(id));
    }
    let pointers: Vec<_> = ids.iter().map(|id| id.0.cast_const()).collect();
    unsafe { SHCreateShellItemArrayFromIDLists(&pointers)?.BindToHandler(None, &BHID_DataObject) }
}

#[tauri::command]
pub async fn drag_files(window: WebviewWindow, paths: Vec<PathBuf>) -> Result<(), String> {
    if paths.is_empty() || paths.iter().any(|p| !p.is_absolute()) {
        return Err("请选择本地文件或文件夹".into());
    }
    let (sender, mut receiver) = channel(1);
    window
        .run_on_main_thread(move || {
            // Run the Shell's modal drag loop on the window's STA and balance its OLE reference.
            let result = unsafe {
                OleInitialize(None).and_then(|()| {
                    let drag = file_data(&paths)
                        .and_then(|data| SHDoDragDrop(None, &data, None, DROPEFFECT_COPY));
                    OleUninitialize();
                    drag.map(|_| ())
                })
            };
            let _ = sender.try_send(result.map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    receiver.recv().await.ok_or("文件拖放已中断")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::{
        System::{
            Com::{DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL},
            Ole::{ReleaseStgMedium, CF_HDROP},
        },
        UI::Shell::{DragQueryFileW, HDROP},
    };

    #[test]
    fn mixed_items_from_different_directories_expose_real_drop_paths() {
        let sandbox = tempfile::tempdir().unwrap();
        let folder = sandbox.path().join("空 目录");
        let other = sandbox.path().join("nested");
        std::fs::create_dir(&folder).unwrap();
        std::fs::create_dir(&other).unwrap();
        let file = other.join("说明.txt");
        std::fs::write(&file, "sample").unwrap();
        let paths = vec![folder, file];
        unsafe {
            OleInitialize(None).unwrap();
            let data = file_data(&paths).unwrap();
            let format = FORMATETC {
                cfFormat: CF_HDROP.0,
                dwAspect: DVASPECT_CONTENT.0,
                lindex: -1,
                tymed: TYMED_HGLOBAL.0 as u32,
                ..Default::default()
            };
            let mut medium = data.GetData(&format).unwrap();
            let drop_files = HDROP(medium.u.hGlobal.0);
            let count = DragQueryFileW(drop_files, u32::MAX, None);
            let mut received = Vec::new();
            for index in 0..count {
                let length = DragQueryFileW(drop_files, index, None) as usize;
                let mut buffer = vec![0; length + 1];
                DragQueryFileW(drop_files, index, Some(&mut buffer));
                received.push(PathBuf::from(
                    String::from_utf16(&buffer[..length]).unwrap(),
                ));
            }
            ReleaseStgMedium(&mut medium);
            drop(data);
            OleUninitialize();
            let resolved = |paths: Vec<PathBuf>| {
                paths
                    .iter()
                    .map(|p| p.canonicalize().unwrap())
                    .collect::<Vec<_>>()
            };
            assert_eq!(resolved(received), resolved(paths));
        }
    }
}
