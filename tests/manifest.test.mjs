import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = JSON.parse(readFileSync(resolve(root, "manifest.json"), "utf8"));

test("manifest 是合法的 MV3 配置", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.background.type, "module");
  assert.deepEqual(manifest.permissions, ["tabs", "tabGroups", "storage", "contextMenus"]);
  assert.equal(manifest.host_permissions, undefined, "不应申请主机权限");
});

test("快捷键只有整理与展开/收起两个，且合法", () => {
  assert.deepEqual(Object.keys(manifest.commands).sort(), ["group-window", "toggle-collapse"]);
  for (const [name, command] of Object.entries(manifest.commands)) {
    assert.ok(command.description, `${name} 缺少描述`);
    assert.match(command.suggested_key.default, /^(Ctrl|Alt|Command|MacCtrl)\+Shift\+[A-Z0-9]$/);
  }
  assert.equal(manifest.commands["toggle-collapse"].suggested_key.default, "Alt+Shift+T");
});

test("manifest 引用的文件都存在", () => {
  const refs = [
    manifest.background.service_worker,
    manifest.options_page,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
  ];
  for (const ref of refs) {
    assert.ok(existsSync(resolve(root, ref)), `缺少文件：${ref}`);
  }
});
