import {
  COLORS,
  COLOR_LABELS,
  COLOR_HEX,
  DEFAULT_CONFIG,
  cloneConfig,
  normalizeConfig,
  parseJsonc,
  serializeConfig,
  mergeConfigs,
} from "../src/config.js";
import { loadConfig, saveConfig, saveBackup, loadBackup } from "../src/storage.js";
import { compileRules, isExcluded } from "../src/rules.js";
import { planForWindow, colorForTitle, TAB_GROUP_ID_NONE } from "../src/grouping.js";
import { hostFromUrl } from "../src/domain.js";

const $ = (id) => document.getElementById(id);

const SHORTCUT_LABELS = {
  "group-window": "整理当前窗口",
  "toggle-collapse": "展开 / 收起所有分组",
};

let state = cloneConfig(DEFAULT_CONFIG);
let saveTimer = null;
let previewTimer = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function splitEntries(value) {
  return String(value ?? "")
    .split(/[\n,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function setSaveState(text, kind = "") {
  const node = $("saveState");
  node.textContent = text;
  node.className = `status${kind ? ` ${kind}` : ""}`;
}

function showErrors(errors) {
  const box = $("errorBox");
  box.replaceChildren();
  if (!errors.length) {
    box.hidden = true;
    return;
  }
  box.append(el("strong", "", `有 ${errors.length} 处配置问题，暂时没有保存：`));
  const list = el("ul");
  for (const error of errors.slice(0, 12)) list.append(el("li", "", error));
  if (errors.length > 12) list.append(el("li", "", `…以及另外 ${errors.length - 12} 处`));
  box.append(list);
  box.hidden = false;
}

function clearErrors() {
  const box = $("errorBox");
  box.hidden = true;
  box.replaceChildren();
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  setSaveState("未保存…");
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void persist();
  }, 400);
}

async function persist({ quiet = false } = {}) {
  const { config: normalized, errors } = normalizeConfig(state);
  if (errors.length) {
    showErrors(errors);
    setSaveState(`未保存：${errors.length} 处问题`, "error");
    return false;
  }
  clearErrors();
  try {
    await saveConfig(state);
  } catch (error) {
    setSaveState("保存失败", "error");
    return false;
  }
  if (!quiet) setSaveState("已保存", "ok");
  schedulePreview();
  return true;
}

function schedulePreview() {
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    previewTimer = null;
    void renderPreview();
  }, 500);
}

function fillGeneral() {
  const options = state.options;
  $("optAuto").checked = options.autoGroup;
  $("optCollapse").checked = options.collapse;
  $("optSkipPinned").checked = options.skipPinned;
  $("optRespectManual").checked = options.respectManualGroups;
  $("optRulesOnly").checked = options.rulesOnly;
  $("optMinTabs").value = options.minTabs;
  $("optGroupOrder").value = options.groupOrder;
  $("optColorMode").value = options.colorMode;
  $("optScope").value = options.expandCollapseScope;
  $("exclude").value = state.exclude.join("\n");
  $("extraSuffixes").value = state.extraSuffixes.join("\n");
}

function bindGeneral() {
  const bindBoolean = (id, key) => {
    $(id).addEventListener("change", (event) => {
      state.options[key] = event.target.checked;
      scheduleSave();
    });
  };
  bindBoolean("optAuto", "autoGroup");
  bindBoolean("optCollapse", "collapse");
  bindBoolean("optSkipPinned", "skipPinned");
  bindBoolean("optRespectManual", "respectManualGroups");
  bindBoolean("optRulesOnly", "rulesOnly");

  $("optMinTabs").addEventListener("change", (event) => {
    const parsed = Number.parseInt(event.target.value, 10);
    const value = Number.isInteger(parsed) ? Math.min(10, Math.max(1, parsed)) : 1;
    state.options.minTabs = value;
    event.target.value = value;
    scheduleSave();
  });

  $("optGroupOrder").addEventListener("change", (event) => {
    state.options.groupOrder = event.target.value;
    scheduleSave();
  });

  $("optColorMode").addEventListener("change", (event) => {
    state.options.colorMode = event.target.value;
    scheduleSave();
  });

  $("optScope").addEventListener("change", (event) => {
    state.options.expandCollapseScope = event.target.value;
    scheduleSave();
  });

  $("exclude").addEventListener("input", (event) => {
    state.exclude = splitEntries(event.target.value);
    scheduleSave();
  });

  $("extraSuffixes").addEventListener("input", (event) => {
    state.extraSuffixes = splitEntries(event.target.value);
    scheduleSave();
  });
}

function iconButton(label, title, onClick, disabled = false) {
  const button = el("button", "icon-btn", label);
  button.type = "button";
  button.title = title;
  button.setAttribute("aria-label", title);
  button.disabled = disabled;
  button.addEventListener("click", onClick);
  return button;
}

function renderRules() {
  const container = $("rules");
  container.replaceChildren();
  $("rulesEmpty").hidden = state.rules.length > 0;

  state.rules.forEach((rule, index) => {
    const card = el("div", "rule");

    const head = el("div", "rule-head");
    const dot = el("span", "color-dot");
    dot.style.background = rule.color ? COLOR_HEX[rule.color] : "transparent";
    dot.style.borderStyle = rule.color ? "solid" : "dashed";
    dot.style.borderColor = rule.color ? COLOR_HEX[rule.color] : "var(--border-strong)";

    const title = el("input", "rule-title");
    title.type = "text";
    title.value = rule.title ?? "";
    title.placeholder = "分组名称";
    title.maxLength = 40;
    title.setAttribute("aria-label", "规则名称");
    title.addEventListener("input", () => {
      rule.title = title.value;
      scheduleSave();
    });

    const colorSelect = el("select", "color-select");
    colorSelect.setAttribute("aria-label", "分组颜色");
    const autoOption = el("option", "", "自动颜色");
    autoOption.value = "";
    colorSelect.append(autoOption);
    for (const color of COLORS) {
      const option = el("option", "", COLOR_LABELS[color]);
      option.value = color;
      colorSelect.append(option);
    }
    colorSelect.value = rule.color ?? "";
    colorSelect.addEventListener("change", () => {
      rule.color = colorSelect.value || undefined;
      dot.style.background = rule.color ? COLOR_HEX[rule.color] : "transparent";
      dot.style.borderStyle = rule.color ? "solid" : "dashed";
      dot.style.borderColor = rule.color ? COLOR_HEX[rule.color] : "var(--border-strong)";
      scheduleSave();
    });

    const tools = el("div", "rule-tools");
    tools.append(
      iconButton("↑", "上移", () => moveRule(index, -1), index === 0),
      iconButton("↓", "下移", () => moveRule(index, 1), index === state.rules.length - 1),
      iconButton("×", "删除规则", () => deleteRule(index), false),
    );
    tools.lastElementChild.classList.add("danger");

    head.append(dot, title, colorSelect, tools);

    const domains = el("input", "rule-domains");
    domains.type = "text";
    domains.value = (rule.domains ?? []).join(", ");
    domains.placeholder = "域名，逗号分隔，例如：github.com, gist.github.com（匹配子域）";
    domains.setAttribute("aria-label", "匹配域名");
    domains.addEventListener("input", () => {
      rule.domains = splitEntries(domains.value);
      scheduleSave();
    });

    const advanced = el("details", "rule-advanced");
    advanced.append(el("summary", "", "高级匹配（精确主机 / 通配符 / 正则）"));
    const grid = el("div", "adv-grid");

    const exactField = el("label", "field");
    exactField.append(el("span", "", "精确主机"));
    const exact = el("input");
    exact.type = "text";
    exact.value = (rule.exact ?? []).join(", ");
    exact.placeholder = "docs.google.com";
    exact.addEventListener("input", () => {
      rule.exact = splitEntries(exact.value);
      scheduleSave();
    });
    exactField.append(exact);

    const patternsField = el("label", "field");
    patternsField.append(el("span", "", "通配符"));
    const patterns = el("input");
    patterns.type = "text";
    patterns.value = (rule.patterns ?? []).join(", ");
    patterns.placeholder = "*.example.com";
    patterns.addEventListener("input", () => {
      rule.patterns = splitEntries(patterns.value);
      scheduleSave();
    });
    patternsField.append(patterns);

    const regexField = el("label", "field wide");
    regexField.append(el("span", "", "正则表达式（直接匹配主机名）"));
    const regex = el("input");
    regex.type = "text";
    regex.value = rule.regex ?? "";
    regex.placeholder = "^docs\\.google\\.com$";
    regex.addEventListener("input", () => {
      const value = regex.value.trim();
      rule.regex = value || undefined;
      let invalid = false;
      if (value) {
        try {
          new RegExp(value);
        } catch {
          invalid = true;
        }
      }
      regex.classList.toggle("invalid", invalid);
      scheduleSave();
    });
    regexField.append(regex);

    grid.append(exactField, patternsField, regexField);
    advanced.append(grid);

    card.append(head, domains, advanced);
    container.append(card);
  });
}

function moveRule(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= state.rules.length) return;
  const [rule] = state.rules.splice(index, 1);
  state.rules.splice(target, 0, rule);
  renderRules();
  scheduleSave();
}

function deleteRule(index) {
  const rule = state.rules[index];
  if (!rule) return;
  if (!confirm(`删除规则「${rule.title || "未命名"}」？`)) return;
  state.rules.splice(index, 1);
  renderRules();
  scheduleSave();
}

function addRule() {
  state.rules.push({
    title: "新规则",
    color: COLORS[state.rules.length % COLORS.length],
    domains: [],
    exact: [],
    patterns: [],
    regex: undefined,
  });
  renderRules();
  const card = $("rules").lastElementChild;
  const input = card?.querySelector(".rule-domains");
  input?.focus();
}

function setResult(message, kind = "") {
  const node = $("importResult");
  node.className = `result${kind ? ` ${kind}` : ""}`;
  node.replaceChildren();
  if (message) node.textContent = message;
}

function renderImportErrors(errors) {
  const node = $("importResult");
  node.className = "result error";
  node.replaceChildren();
  const title = el("div", "", `配置有 ${errors.length} 处问题，未导入：`);
  title.style.fontWeight = "600";
  const list = el("ul");
  for (const error of errors.slice(0, 20)) list.append(el("li", "", error));
  if (errors.length > 20) list.append(el("li", "", `…以及另外 ${errors.length - 20} 处`));
  node.append(title, list);
}

async function loadFile(file) {
  try {
    const text = await file.text();
    $("configText").value = text;
    setResult(`已载入 ${file.name}，确认后点击「校验并导入」。`, "ok");
  } catch (error) {
    setResult(`读取文件失败：${error.message}`, "error");
  }
}

async function runImport() {
  const text = $("configText").value.trim();
  if (!text) {
    setResult("请先粘贴配置内容，或选择/拖入一个配置文件。", "error");
    return;
  }

  let raw;
  try {
    raw = parseJsonc(text);
  } catch (error) {
    setResult(error.message, "error");
    return;
  }

  const { config: imported, errors } = normalizeConfig(raw);
  if (errors.length) {
    renderImportErrors(errors);
    return;
  }

  const mode = document.querySelector('input[name="importMode"]:checked')?.value ?? "replace";
  await saveBackup(state);
  state = mode === "merge" ? mergeConfigs(normalizeConfig(state).config, imported) : imported;

  const ok = await persist();
  if (!ok) return;

  fillGeneral();
  renderRules();
  renderPreview();
  $("restoreBtn").hidden = false;
  setResult(`导入成功：当前共 ${state.rules.length} 条规则。`, "ok");
}

async function exportText() {
  const ok = await persist();
  if (!ok) return null;
  return serializeConfig(state);
}

async function downloadConfig() {
  const text = await exportText();
  if (!text) return;
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "groupy.config.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setSaveState("已下载配置", "ok");
}

async function copyConfig() {
  const text = await exportText();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    setSaveState("已复制配置", "ok");
  } catch {
    setSaveState("复制失败，请改用下载", "error");
  }
}

async function restoreBackup() {
  const backup = await loadBackup();
  if (!backup) {
    setResult("没有可恢复的配置。", "error");
    return;
  }
  state = normalizeConfig(backup.config).config;
  const ok = await persist();
  if (!ok) return;
  fillGeneral();
  renderRules();
  renderPreview();
  setResult(`已恢复 ${new Date(backup.at).toLocaleString("zh-CN")} 的配置。`, "ok");
  $("restoreBtn").hidden = true;
}

async function renderPreview() {
  const container = $("preview");
  let win;
  try {
    win = await chrome.windows.getCurrent();
  } catch {
    win = null;
  }
  if (!win?.id) {
    container.replaceChildren(el("div", "preview-empty", "无法读取当前窗口。"));
    return;
  }

  let tabs;
  let groups;
  try {
    [tabs, groups] = await Promise.all([
      chrome.tabs.query({ windowId: win.id }),
      chrome.tabGroups.query({ windowId: win.id }),
    ]);
  } catch {
    container.replaceChildren(el("div", "preview-empty", "无法读取当前窗口的标签页。"));
    return;
  }

  const { config } = normalizeConfig(state);
  const rules = compileRules(config);
  const plan = planForWindow({ tabs, groups, config, rules, windowId: win.id });
  const existingByTitle = new Map(groups.map((group) => [group.title, group]));
  const createdByTitle = new Map(plan.creates.map((item) => [item.title, item.color]));

  const fragment = document.createDocumentFragment();
  const limit = 60;
  const list = tabs.slice().sort((a, b) => a.index - b.index).slice(0, limit);

  for (const tab of list) {
    const row = el("div", "preview-row");
    const title = el("span", "preview-title", tab.title || tab.url || "无标题");
    title.title = tab.url || "";
    const host = hostFromUrl(tab.url);
    row.append(title, el("span", "preview-host", host ?? ""));

    const assignment = plan.assignments.get(tab.id);
    let badgeText;
    let color = null;

    if (assignment) {
      badgeText = assignment.title;
      color =
        assignment.color ??
        createdByTitle.get(assignment.title) ??
        existingByTitle.get(assignment.title)?.color ??
        colorForTitle(assignment.title);
    } else if (tab.pinned && config.options.skipPinned) {
      badgeText = "固定标签";
    } else if (tab.groupId !== TAB_GROUP_ID_NONE) {
      const group = groups.find((item) => item.id === tab.groupId);
      badgeText = group?.title || "现有分组";
      color = group?.color ?? null;
    } else if (!host) {
      badgeText = "不参与";
    } else if (isExcluded(config, host)) {
      badgeText = "已排除";
    } else {
      badgeText = "不分组";
    }

    const badge = el("span", "badge");
    if (color && COLOR_HEX[color]) {
      const dot = el("span", "dot");
      dot.style.background = COLOR_HEX[color];
      badge.append(dot);
    }
    badge.append(document.createTextNode(badgeText));
    row.append(badge);
    fragment.append(row);
  }

  if (!list.length) {
    fragment.append(el("div", "preview-empty", "当前窗口没有标签页。"));
  } else if (tabs.length > limit) {
    fragment.append(el("div", "preview-empty", `还有 ${tabs.length - limit} 个标签未显示…`));
  }

  container.replaceChildren(fragment);
}

async function refreshShortcuts() {
  const container = $("shortcuts");
  container.replaceChildren();
  let commands = [];
  try {
    commands = await chrome.commands.getAll();
  } catch {
    commands = [];
  }
  for (const command of commands) {
    const label = SHORTCUT_LABELS[command.name];
    if (!label) continue;
    const row = el("div", "shortcut-row");
    row.append(el("span", "", label));
    row.append(el("kbd", "", command.shortcut || "未设置"));
    container.append(row);
  }
}

async function send(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

async function applyNow() {
  const ok = await persist();
  if (!ok) return;
  let win = null;
  try {
    win = await chrome.windows.getCurrent();
  } catch {
    win = null;
  }
  const result = await send({ type: "group-window", windowId: win?.id });
  if (!result?.ok) {
    setSaveState(result?.error ?? "整理失败", "error");
    return;
  }
  if (result.affected > 0) setSaveState(`已整理 ${result.affected} 个标签`, "ok");
  else if (result.reordered > 0) setSaveState(`已调整 ${result.reordered} 个分组顺序`, "ok");
  else setSaveState("所有标签已就位", "ok");
  setTimeout(() => void renderPreview(), 400);
}

function bindActions() {
  $("addRuleBtn").addEventListener("click", addRule);

  $("resetBtn").addEventListener("click", async () => {
    if (!confirm("恢复默认配置？当前规则、排除列表和选项都会被清空。")) return;
    state = cloneConfig(DEFAULT_CONFIG);
    fillGeneral();
    renderRules();
    const ok = await persist({ quiet: true });
    if (ok) {
      setSaveState("已恢复默认", "ok");
      void renderPreview();
    }
  });

  $("fileInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await loadFile(file);
    event.target.value = "";
  });

  $("importBtn").addEventListener("click", () => void runImport());
  $("downloadBtn").addEventListener("click", () => void downloadConfig());
  $("copyBtn").addEventListener("click", () => void copyConfig());
  $("restoreBtn").addEventListener("click", () => void restoreBackup());
  $("refreshPreviewBtn").addEventListener("click", () => void renderPreview());
  $("applyBtn").addEventListener("click", () => void applyNow());

  const code = $("configText");
  for (const type of ["dragenter", "dragover"]) {
    code.addEventListener(type, (event) => {
      event.preventDefault();
      code.classList.add("dragover");
    });
  }
  for (const type of ["dragleave", "drop"]) {
    code.addEventListener(type, (event) => {
      event.preventDefault();
      code.classList.remove("dragover");
    });
  }
  code.addEventListener("drop", (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) void loadFile(file);
  });
}

async function init() {
  state = await loadConfig();
  bindGeneral();
  bindActions();
  fillGeneral();
  renderRules();
  void refreshShortcuts();
  void renderPreview();
  setSaveState("");
}

void init();
