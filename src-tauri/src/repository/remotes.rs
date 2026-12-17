use super::{git, git_command, run_git};
use serde::Serialize;
use std::time::Duration;

#[derive(Serialize)]
pub struct Remote {
    name: String,
    url: String,
    push_url: String,
    branch: Option<String>,
    upstream: bool,
    // 左侧为本地独有提交，右侧为远程独有提交。缺少记录时不能默认为零。
    counts: Option<[u32; 2]>,
    fetch_error: Option<&'static str>,
}

// 地址会用于悬浮提示、剪贴板和浏览器。凭据、查询串和片段不送到 WebView。
fn display_url(raw: &str) -> String {
    let raw = raw.trim().split(['?', '#']).next().unwrap_or_default();
    if raw.chars().any(char::is_control) {
        return String::new();
    }
    if let Some((scheme, rest)) = raw.split_once("://") {
        let authority = rest.split('/').next().unwrap_or_default();
        if let Some((user, _)) = authority.rsplit_once('@') {
            if scheme != "ssh" || user.contains(':') {
                return format!("{scheme}://{}", &rest[user.len() + 1..]);
            }
        }
    } else if let Some((user, address)) = raw.split_once('@') {
        // scp 风格的 user@host:path 需要保留 SSH 用户名。
        if user.contains(':') && !user.contains(['/', '\\']) && address.contains(':') {
            return address.to_owned();
        }
    }
    raw.to_owned()
}

fn counts(root: &str, head: &str, tracking: &str) -> Option<[u32; 2]> {
    let range = format!("{head}...{tracking}");
    let result = git(root, &["rev-list", "--left-right", "--count", &range, "--"]).ok()?;
    let (ahead, behind) = result.trim().split_once('\t')?;
    Some([ahead.parse().ok()?, behind.parse().ok()?])
}

fn fetch_branch(root: &str, name: &str, branch: &str, tracking: &str) -> Result<(), &'static str> {
    // 只更新本次比较的远程跟踪分支，忽略仓库配置中额外的 refspec、标签和子模块。
    if !tracking.starts_with("refs/remotes/") {
        return Err("不支持此跟踪路径");
    }
    let refspec = format!("+refs/heads/{branch}:{tracking}");
    let mut command = git_command(root);
    command
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")
        .env("GIT_ALLOW_PROTOCOL", "https:http:ssh:git:file")
        .args([
            "-c",
            "core.hooksPath=/dev/null",
            "fetch",
            "--quiet",
            "--no-tags",
            "--no-prune",
            "--no-recurse-submodules",
            "--no-write-fetch-head",
            "--no-auto-maintenance",
            "--refmap=",
            "--",
            name,
            &refspec,
        ]);
    // Git 错误可能包含原始地址或认证信息，仅返回分类后的提示。
    run_git(&mut command, Duration::from_secs(30))
        .map(|_| ())
        .map_err(|error| {
            if error.contains("couldn't find remote ref") {
                "远程无此分支"
            } else if error.contains("超时") {
                "连接超时"
            } else if error.contains("Authentication failed")
                || error.contains("Permission denied")
                || error.contains("terminal prompts disabled")
            {
                "认证失败"
            } else if error.contains("cannot lock ref")
                || error.contains("unable to update local ref")
            {
                "本地更新失败"
            } else {
                "连接失败"
            }
        })
}

fn list_remotes(root: &str, fetch: bool) -> Result<Vec<Remote>, String> {
    let names = git(root, &["remote"])?;
    if names.is_empty() {
        return Ok(vec![]);
    }
    let format = concat!(
        "--format=%(HEAD)%09%(objectname)%09%(refname:lstrip=2)%09",
        "%(upstream:remotename)%09%(upstream:remoteref)%09%(upstream)"
    );
    let branches = git(root, &["for-each-ref", format, "refs/heads"])?;
    let current = branches.lines().find_map(|line| {
        let mut fields = line.strip_prefix("*\t")?.split('\t');
        Some((
            fields.next()?,
            fields.next()?,
            fields.next()?,
            fields.next()?,
            fields.next()?,
        ))
    });
    let mut remotes = Vec::new();
    for name in names.lines() {
        let url = git(root, &["remote", "get-url", "--", name])
            .map(|s| display_url(&s))
            .unwrap_or_default();
        let push_url = git(root, &["remote", "get-url", "--push", "--", name])
            .map(|s| display_url(&s))
            .unwrap_or_default();
        let mut remote = Remote {
            name: name.into(),
            url,
            push_url,
            branch: None,
            upstream: false,
            counts: None,
            fetch_error: None,
        };
        if let Some((head, local, upstream, source, destination)) = current {
            remote.upstream = name == upstream;
            let (branch, tracking) = if remote.upstream {
                let Some(branch) = source.strip_prefix("refs/heads/") else {
                    remotes.push(remote);
                    continue;
                };
                (branch, destination.to_owned())
            } else {
                (local, format!("refs/remotes/{name}/{local}"))
            };
            remote.branch = Some(branch.into());
            if fetch {
                remote.fetch_error = fetch_branch(root, name, branch, &tracking).err();
            }
            remote.counts = counts(root, head, &tracking);
        }
        remotes.push(remote);
    }
    remotes.sort_by_key(|remote| !remote.upstream);
    Ok(remotes)
}

#[tauri::command]
pub async fn repository_remotes(root: String, fetch: bool) -> Result<Vec<Remote>, String> {
    tauri::async_runtime::spawn_blocking(move || list_remotes(&root, fetch))
        .await
        .map_err(|_| "无法读取远程仓库")?
        .map_err(|_| "无法读取远程仓库".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn commit(root: &str, message: &str) {
        git(
            root,
            &[
                "-c",
                "user.name=Dotdown Test",
                "-c",
                "user.email=test@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "--allow-empty",
                "-m",
                message,
            ],
        )
        .unwrap();
    }

    #[test]
    fn strips_credentials_before_sending_urls_to_the_ui() {
        assert_eq!(
            display_url("https://user:p@ss@example.org/org/repo.git?key=secret#fragment\n"),
            "https://example.org/org/repo.git"
        );
        assert_eq!(
            display_url("https://token@example.org/repo"),
            "https://example.org/repo"
        );
        assert_eq!(
            display_url("ssh://git:pass@example.org:22/repo.git"),
            "ssh://example.org:22/repo.git"
        );
        for url in [
            "git@github.com:org/repo.git",
            "deploy@example.org:org/repo.git",
            "ssh://deploy@example.org:2222/team/repo.git",
            "ssh://git@example.org:22/team/repo",
            r"C:\repo",
        ] {
            assert_eq!(display_url(url), url);
        }
    }

    #[test]
    fn checks_each_remote_without_changing_worktree_index_or_head() {
        let local = tempfile::tempdir().unwrap();
        let server = tempfile::tempdir().unwrap();
        let root = local.path().to_str().unwrap();
        let other = server.path().to_str().unwrap();
        git(root, &["init", "--initial-branch=main"]).unwrap();
        assert!(list_remotes(root, false).unwrap().is_empty());
        git(other, &["init", "--initial-branch=trunk"]).unwrap();
        commit(other, "shared");
        git(other, &["branch", "main"]).unwrap();
        git(root, &["remote", "add", "origin", other]).unwrap();
        git(root, &["remote", "add", "mirror", other]).unwrap();
        git(
            root,
            &[
                "remote",
                "set-url",
                "--push",
                "mirror",
                "https://secret@example.org/push.git",
            ],
        )
        .unwrap();
        assert!(list_remotes(root, false).unwrap()[0].branch.is_none());
        git(root, &["fetch", "origin", "trunk"]).unwrap();
        git(root, &["checkout", "-b", "main", "--track", "origin/trunk"]).unwrap();
        let cached = list_remotes(root, false).unwrap();
        assert_eq!(cached[0].name, "origin");
        assert!(cached[0].upstream);
        assert_eq!(cached[0].branch.as_deref(), Some("trunk"));
        assert_eq!(cached[0].counts, Some([0, 0]));
        assert_eq!(cached[1].push_url, "https://example.org/push.git");
        assert_eq!(cached[1].counts, None);

        commit(other, "upstream");
        assert_eq!(list_remotes(root, false).unwrap()[0].counts, Some([0, 0]));
        let fetched = list_remotes(root, true).unwrap();
        assert_eq!(fetched[0].fetch_error, None);
        assert_eq!(fetched[0].counts, Some([0, 1]));
        assert_eq!(fetched[1].counts, Some([0, 0]));

        commit(root, "local");
        let file = local.path().join("notes.md");
        std::fs::write(&file, "staged").unwrap();
        git(root, &["add", "notes.md"]).unwrap();
        std::fs::write(&file, "working").unwrap();
        let head = git(root, &["rev-parse", "HEAD"]).unwrap();
        let fetched = list_remotes(root, true).unwrap();
        assert_eq!(fetched[0].counts, Some([1, 1]));
        assert_eq!(fetched[1].counts, Some([1, 0]));
        assert_eq!(git(root, &["rev-parse", "HEAD"]).unwrap(), head);
        assert_eq!(git(root, &["show", ":notes.md"]).unwrap(), "staged");
        assert_eq!(std::fs::read_to_string(file).unwrap(), "working");

        git(other, &["branch", "-d", "main"]).unwrap();
        git(root, &["remote", "add", "offline", "./missing.git"]).unwrap();
        let failed = list_remotes(root, true).unwrap();
        assert_eq!(failed[0].counts, Some([1, 1]));
        assert_eq!(failed[0].fetch_error, None);
        assert_eq!(failed[1].fetch_error, Some("远程无此分支"));
        assert_eq!(failed[2].fetch_error, Some("连接失败"));
        git(root, &["checkout", "--detach"]).unwrap();
        assert!(list_remotes(root, false)
            .unwrap()
            .iter()
            .all(|r| r.counts.is_none()));
    }
}
