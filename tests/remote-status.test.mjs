import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/remote-status.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { remoteStatus, remoteWebUrl } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

test("sync status distinguishes both commit directions, divergence and unavailable data", () => {
  const status = (counts, fetch_error = null) => remoteStatus({ branch: "main", counts, fetch_error }).text;
  assert.equal(status([0, 0]), "✓ 已同步");
  assert.equal(status([2, 0]), "↑2 待推送");
  assert.equal(status([0, 3]), "↓3 待拉取");
  assert.equal(status([2, 3]), "↑2 ↓3 已分叉");
  assert.equal(status(null), "暂无记录");
  assert.equal(status([0, 0], "连接失败"), "连接失败");
  assert.equal(status([0, 0], "远程无此分支"), "远程无此分支");
  assert.equal(remoteStatus({ branch: null, counts: null }).text, "无可比较分支");
});

test("browser links for HTTPS and SSH point to the repository page", () => {
  for (const url of [
    "https://github.com/team/project.git",
    "https://token@github.com/team/project.git?access_token=secret",
    "git@github.com:team/project.git",
    "deploy@github.com:team/project.git",
    "ssh://git@github.com:22/team/project.git",
    "git://github.com/team/project",
  ]) assert.equal(remoteWebUrl(url), "https://github.com/team/project");
  assert.equal(remoteWebUrl("http://git.example.org:8080/a/b.git/"), "http://git.example.org:8080/a/b");
});

test("local paths, invalid and non-web addresses are never opened", () => {
  for (const url of ["C:\\repo.git", "/tmp/repo", "file:///tmp/repo", "javascript:alert(1)", "ext::cmd", "https://"]) {
    assert.equal(remoteWebUrl(url), null);
  }
});
