use serde::Deserialize;
use std::path::PathBuf;

#[derive(Clone, Deserialize, Eq, Hash, PartialEq)]
pub struct Directory {
    path: PathBuf,
    recursive: bool,
}

#[cfg(windows)]
mod platform {
    use super::Directory;
    use std::collections::{HashMap, HashSet};
    use std::sync::Mutex;
    use windows::core::HSTRING;
    use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT};
    use windows::Win32::Storage::FileSystem::{
        FindCloseChangeNotification, FindFirstChangeNotificationW, FindNextChangeNotification,
        FILE_NOTIFY_CHANGE_DIR_NAME, FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE,
        FILE_NOTIFY_CHANGE_SIZE,
    };
    use windows::Win32::System::Threading::WaitForSingleObject;

    struct Notification(HANDLE);
    // Kernel notification handles are thread-independent; access is serialized by Watches.
    unsafe impl Send for Notification {}

    impl Drop for Notification {
        fn drop(&mut self) {
            unsafe {
                let _ = FindCloseChangeNotification(self.0);
            }
        }
    }

    #[derive(Default)]
    pub struct Watches(Mutex<HashMap<Directory, Notification>>);

    impl Watches {
        pub fn changed(&self, directories: &[Directory]) -> Vec<usize> {
            let mut watches = self.0.lock().unwrap();
            let wanted: HashSet<_> = directories.iter().collect();
            watches.retain(|dir, _| wanted.contains(dir));
            let mut changed = Vec::new();
            for (index, dir) in directories.iter().enumerate() {
                if let Some(notification) = watches.get(dir) {
                    match unsafe { WaitForSingleObject(notification.0, 0) } {
                        WAIT_TIMEOUT => continue,
                        WAIT_OBJECT_0
                            if unsafe { FindNextChangeNotification(notification.0) }.is_ok() =>
                        {
                            changed.push(index);
                            continue;
                        }
                        _ => {
                            watches.remove(dir);
                        }
                    }
                }
                let filter = FILE_NOTIFY_CHANGE_DIR_NAME
                    | FILE_NOTIFY_CHANGE_FILE_NAME
                    | FILE_NOTIFY_CHANGE_LAST_WRITE
                    | FILE_NOTIFY_CHANGE_SIZE;
                if let Ok(handle) = unsafe {
                    FindFirstChangeNotificationW(
                        &HSTRING::from(dir.path.as_os_str()),
                        dir.recursive,
                        filter,
                    )
                } {
                    watches.insert(dir.clone(), Notification(handle));
                }
                // Reconcile after subscribing, including when notifications are unavailable.
                changed.push(index);
            }
            changed
        }
    }
}

#[cfg(not(windows))]
mod platform {
    use super::Directory;
    #[derive(Default)]
    pub struct Watches;
    impl Watches {
        pub fn changed(&self, directories: &[Directory]) -> Vec<usize> {
            (0..directories.len()).collect()
        }
    }
}

pub use platform::Watches;

#[tauri::command]
pub async fn changed_directories(
    state: tauri::State<'_, Watches>,
    directories: Vec<Directory>,
) -> Result<Vec<usize>, ()> {
    Ok(state.changed(&directories))
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::{
        fs, thread,
        time::{Duration, Instant},
    };

    #[test]
    fn detects_nested_writes_and_git_metadata_then_releases_watches() {
        let temp = tempfile::tempdir().unwrap();
        let src = temp.path().join("src");
        let git = temp.path().join(".git");
        fs::create_dir(&src).unwrap();
        fs::create_dir(&git).unwrap();
        let file = src.join("example.ts");
        fs::write(&file, "before").unwrap();
        let dirs = [
            Directory {
                path: temp.path().into(),
                recursive: true,
            },
            Directory {
                path: src.clone(),
                recursive: false,
            },
        ];
        let watches = Watches::default();
        assert_eq!(watches.changed(&dirs), [0, 1]);
        assert!(watches.changed(&dirs).is_empty());

        let expect_changes = |expected: &[usize]| {
            let deadline = Instant::now() + Duration::from_secs(3);
            let mut seen = std::collections::BTreeSet::new();
            let mut last_event = Instant::now();
            while Instant::now() < deadline {
                let events = watches.changed(&dirs);
                if !events.is_empty() {
                    seen.extend(events);
                    last_event = Instant::now();
                }
                // A single save can signal both size and last-write changes.
                if seen.len() >= expected.len()
                    && last_event.elapsed() >= Duration::from_millis(100)
                {
                    break;
                }
                thread::sleep(Duration::from_millis(10));
            }
            assert_eq!(seen.into_iter().collect::<Vec<_>>(), expected);
        };
        fs::write(&file, "after").unwrap();
        expect_changes(&[0, 1]);
        fs::write(git.join("index.lock"), "staged").unwrap();
        expect_changes(&[0]);
        fs::rename(git.join("index.lock"), git.join("index")).unwrap();
        expect_changes(&[0]);
        assert!(watches.changed(&[]).is_empty());
        assert_eq!(watches.changed(&dirs), [0, 1]);
    }
}
