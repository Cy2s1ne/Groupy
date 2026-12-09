import { loadConfig, saveConfig } from "../src/storage.js";

const $ = (id) => document.getElementById(id);

let windowId = null;
let busy = false;
let statusTimer = null;
let groupCount = 0;
let collapsedCount = 0;

async function send(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

function setStatus(text, kind = "") {
  const node = $("status");
  node.textContent = text;
  node.className = `status${kind ? ` ${kind}` : ""}`;
  if (statusTimer) clearTimeout(statusTimer);
  if (text) {
    statusTimer = setTimeout(() => {
      if (node.textContent === text) {
        node.textContent = "";
        node.className = "status";
      }
    }, 4000);
  }
}

function updateControls() {
  const groupBtn = $("groupBtn");
  const toggleBtn = $("toggleBtn");
  const undoBtn = $("undoBtn");
  if (groupBtn) groupBtn.disabled = busy;
  if (toggleBtn) toggleBtn.disabled = busy || groupCount === 0;
  if (undoBtn) undoBtn.disabled = busy;
}

function setBusy(value) {
  busy = value;
  updateControls();
}

function updateToggleLabel() {
  const allCollapsed = groupCount === 0 || collapsedCount === groupCount;
  $("toggleLabel").textContent = allCollapsed ? "展开所有组" : "收起所有组";
  $("toggleBtn").title =
    groupCount === 0
      ? "当前窗口还没有分组"
      : allCollapsed
        ? "展开当前窗口的全部分组"
        : "收起当前窗口的全部分组";
}

function updateAutoHint(enabled) {
  $("autoHint").textContent = enabled ? "新标签页自动归组" : "自动归组已关闭";
}

function applyShortcut(id, shortcut) {
  const node = $(id);
  if (!node) return;
  if (shortcut) {
    node.textContent = shortcut;
    node.classList.remove("unset");
  } else {
    node.textContent = "未绑定";
    node.classList.add("unset");
  }
}

async function renderShortcuts() {
  let commands = [];
  try {
    commands = await chrome.commands.getAll();
  } catch {
    return;
  }
  const byName = new Map(commands.map((command) => [command.name, command.shortcut]));
  applyShortcut("shortcutGroup", byName.get("group-window"));
  applyShortcut("shortcutToggle", byName.get("toggle-collapse"));
}

async function refresh() {
  const state = await send({ type: "state", windowId });
  if (!state?.ok) {
    setStatus("后台未响应", "error");
    return;
  }
  groupCount = state.groupCount ?? 0;
  collapsedCount = state.collapsedCount ?? 0;
  $("statTabs").textContent = state.tabCount;
  $("statGroups").textContent = groupCount;
  $("statRules").textContent = state.ruleCount;
  $("undoBtn").hidden = !state.canUndo;
  updateToggleLabel();
  updateControls();
}

async function run(message, pending, describe) {
  if (busy) return;
  setBusy(true);
  setStatus(pending);
  try {
    const result = await send(message);
    if (!result?.ok) {
      setStatus(result?.error ?? "操作失败", "error");
      return;
    }
    setStatus(describe(result), "ok");
  } finally {
    setBusy(false);
    await refresh();
  }
}

async function onToggleAuto() {
  const enabled = $("autoToggle").checked;
  const config = await loadConfig();
  config.options.autoGroup = enabled;
  await saveConfig(config);
  updateAutoHint(enabled);
  setStatus(enabled ? "已开启自动分组" : "已关闭自动分组", "ok");
}

async function init() {
  try {
    const win = await chrome.windows.getCurrent();
    windowId = win?.id ?? null;
  } catch {
    windowId = null;
  }

  const config = await loadConfig();
  $("autoToggle").checked = config.options.autoGroup;
  updateAutoHint(config.options.autoGroup);

  $("groupBtn").addEventListener("click", () =>
    run({ type: "group-window", windowId }, "正在整理…", (result) => {
      if (result.affected > 0) return `已整理 ${result.affected} 个标签`;
      if (result.reordered > 0) return `已调整 ${result.reordered} 个分组顺序`;
      return "所有标签已就位";
    }),
  );

  $("toggleBtn").addEventListener("click", () =>
    run({ type: "toggle-collapse", windowId }, "正在切换…", (result) => {
      if (!result.count) return "没有可切换的分组";
      return result.collapsed ? `已收起 ${result.count} 个分组` : `已展开 ${result.count} 个分组`;
    }),
  );

  $("undoBtn").addEventListener("click", () =>
    run({ type: "undo" }, "正在撤销…", (result) =>
      result.restored > 0 ? `已还原 ${result.restored} 个标签` : "没有可撤销的操作",
    ),
  );

  $("autoToggle").addEventListener("change", onToggleAuto);

  $("optionsLink").addEventListener("click", (event) => {
    event.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  await refresh();
  void renderShortcuts();
}

void init();
