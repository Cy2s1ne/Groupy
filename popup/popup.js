import { loadConfig, saveConfig } from "../src/storage.js";

const $ = (id) => document.getElementById(id);

let windowId = null;
let busy = false;
let statusTimer = null;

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

function setBusy(value) {
  busy = value;
  for (const id of ["groupBtn", "expandBtn", "collapseBtn", "undoBtn"]) {
    const node = $(id);
    if (node) node.disabled = value;
  }
}

function updateAutoHint(enabled) {
  $("autoHint").textContent = enabled ? "新标签页自动归组" : "自动归组已关闭";
}

async function refresh() {
  const state = await send({ type: "state", windowId });
  if (!state?.ok) {
    setStatus("后台未响应", "error");
    return;
  }
  $("statTabs").textContent = state.tabCount;
  $("statGroups").textContent = state.groupCount;
  $("statRules").textContent = state.ruleCount;
  $("undoBtn").hidden = !state.canUndo;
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
    run({ type: "group-window", windowId }, "正在整理…", (result) =>
      result.affected > 0 ? `已整理 ${result.affected} 个标签` : "没有需要整理的标签",
    ),
  );

  $("expandBtn").addEventListener("click", () =>
    run({ type: "expand-all", windowId }, "正在展开…", (result) =>
      result.count > 0 ? `已展开 ${result.count} 个分组` : "没有需要展开的分组",
    ),
  );

  $("collapseBtn").addEventListener("click", () =>
    run({ type: "collapse-all", windowId }, "正在收起…", (result) =>
      result.count > 0 ? `已收起 ${result.count} 个分组` : "没有需要收起的分组",
    ),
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
}

void init();
