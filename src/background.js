/**
 * Groupy 后台 Service Worker。
 * 事件驱动、无常驻定时器；所有写操作串行执行，避免并发建出重复分组。
 */

import { compileRules } from "./rules.js";
import { planForWindow, rankGroupIds } from "./grouping.js";
import { applyPlan, reorderGroups } from "./apply.js";
import {
  loadConfig,
  ensureConfig,
  saveUndo,
  loadUndo,
  clearUndo,
} from "./storage.js";

const AUTO_DELAY_MS = 500;

let configCache = null;
let chain = Promise.resolve();
const pendingTabs = new Set();
let pendingTimer = null;
const followUpTabs = new Map();
let followUpTimer = null;

function enqueue(task) {
  chain = chain.then(task).catch((error) => console.warn("[Groupy]", error));
  return chain;
}

async function getConfig() {
  if (!configCache) configCache = await loadConfig();
  return configCache;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.config) configCache = null;
});

async function resolveWindowId(preferred) {
  if (typeof preferred === "number" && preferred >= 0) return preferred;
  try {
    const win = await chrome.windows.getLastFocused({ populate: false });
    if (win?.id != null) return win.id;
  } catch {
    /* fall through */
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.windowId != null) return tab.windowId;
  } catch {
    /* fall through */
  }
  return null;
}

async function groupTabsInWindow(windowId, { only = null, reorder = false, reconcile = false, persistUndo = true } = {}) {
  if (windowId == null) return { affected: 0, created: 0, reordered: 0 };
  const config = await getConfig();

  let tabs;
  let groups;
  try {
    [tabs, groups] = await Promise.all([
      chrome.tabs.query({ windowId }),
      chrome.tabGroups.query({ windowId }),
    ]);
  } catch {
    return { affected: 0, created: 0, reordered: 0 };
  }

  const rules = compileRules(config);
  const plan = planForWindow({
    tabs,
    groups,
    config,
    rules,
    windowId,
    ignoreManualGroups: reconcile,
    distinctColors: reconcile && only === null,
  });

  let effective = plan;
  if (only) {
    const involvesOnly = (item) => item.tabIds.some((id) => only.has(id));
    effective = {
      creates: plan.creates.filter(involvesOnly),
      joins: plan.joins.filter(involvesOnly),
      updates: [],
      assignments: plan.assignments,
      byKey: plan.byKey,
    };
  }

  const origin = new Map(tabs.map((tab) => [tab.id, tab.groupId]));
  const result = await applyPlan(chrome, windowId, effective, origin);
  if (result.undo && persistUndo) await saveUndo(result.undo);

  let affected = result.affected;
  let created = result.createdGroups.length;
  let pendingIds = plan.pending ?? [];

  if (reconcile && only === null) {
    // 自动对账一次：处理瞬时失败、或刚加载出地址的标签，避免用户再点第二次
    const buildRetry = async () => {
      const [retryTabs, retryGroups] = await Promise.all([
        chrome.tabs.query({ windowId }),
        chrome.tabGroups.query({ windowId }),
      ]);
      return {
        origin: new Map(retryTabs.map((tab) => [tab.id, tab.groupId])),
        plan: planForWindow({
          tabs: retryTabs,
          groups: retryGroups,
          config,
          rules,
          windowId,
          ignoreManualGroups: true,
          distinctColors: false,
        }),
      };
    };

    let retry = await buildRetry();
    if (retry.plan.creates.length || retry.plan.joins.length) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      retry = await buildRetry();
      if (retry.plan.creates.length || retry.plan.joins.length) {
        console.info(
          `[Groupy] 自动补整理：新建 ${retry.plan.creates.length} 组，加入 ${retry.plan.joins.length} 组`,
        );
        const retryResult = await applyPlan(chrome, windowId, retry.plan, retry.origin);
        affected += retryResult.affected;
        created += retryResult.createdGroups.length;
        if (retryResult.undo && !result.undo && persistUndo) {
          await saveUndo(retryResult.undo);
        }
      }
    }
    pendingIds = [...new Set([...pendingIds, ...(retry.plan.pending ?? [])])];
    if (pendingIds.length) schedulePendingFollowUp(windowId, pendingIds);
  }

  let reordered = 0;
  if (reorder && config.options.groupOrder === "rule") {
    try {
      const freshGroups = await chrome.tabGroups.query({ windowId });
      reordered = await reorderGroups(chrome, windowId, rankGroupIds(freshGroups, rules));
    } catch (error) {
      console.warn("[Groupy] 分组排序失败", error);
    }
  }

  return { affected, created, reordered };
}

function schedulePendingFollowUp(windowId, tabIds) {
  if (!followUpTabs.has(windowId)) followUpTabs.set(windowId, new Set());
  const bucket = followUpTabs.get(windowId);
  for (const id of tabIds) bucket.add(id);
  if (followUpTimer) clearTimeout(followUpTimer);
  followUpTimer = setTimeout(() => {
    followUpTimer = null;
    const batches = [...followUpTabs.entries()].map(([win, ids]) => [win, new Set(ids)]);
    followUpTabs.clear();
    for (const [win, ids] of batches) {
      enqueue(() => groupTabsInWindow(win, { only: ids, persistUndo: false }));
    }
  }, 1500);
}

async function autoGroupTabs(tabIds) {
  const config = await getConfig();
  if (!config.options.autoGroup) return;

  const byWindow = new Map();
  for (const tabId of tabIds) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab?.windowId == null) continue;
      if (!byWindow.has(tab.windowId)) byWindow.set(tab.windowId, new Set());
      byWindow.get(tab.windowId).add(tabId);
    } catch {
      /* 标签已关闭 */
    }
  }

  for (const [windowId, ids] of byWindow) {
    await groupTabsInWindow(windowId, { only: ids });
  }
}

function scheduleAutoGroup(tabId) {
  if (tabId == null) return;
  pendingTabs.add(tabId);
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    const ids = [...pendingTabs];
    pendingTabs.clear();
    if (!ids.length) return;
    enqueue(() => autoGroupTabs(ids));
  }, AUTO_DELAY_MS);
}

async function getScopeGroups(windowId) {
  const config = await getConfig();
  let windows;
  if (config.options.expandCollapseScope === "all") {
    windows = await chrome.windows.getAll({ populate: false });
  } else {
    const id = await resolveWindowId(windowId);
    windows = id == null ? [] : [{ id }];
  }

  const groups = [];
  for (const win of windows) {
    if (win?.id == null) continue;
    try {
      groups.push(...(await chrome.tabGroups.query({ windowId: win.id })));
    } catch {
      /* 窗口已关闭 */
    }
  }
  return groups;
}

async function applyCollapsed(groups, collapsed) {
  let count = 0;
  for (const group of groups) {
    if (group.collapsed === collapsed) continue;
    try {
      await chrome.tabGroups.update(group.id, { collapsed });
      count++;
    } catch {
      /* 分组已不存在 */
    }
  }
  return count;
}

async function setCollapsedAll(collapsed, windowId) {
  return applyCollapsed(await getScopeGroups(windowId), collapsed);
}

/**
 * 一个键切换：只要还有展开的组就全部收起；全部已收起则全部展开。
 */
async function toggleCollapsedAll(windowId) {
  const groups = await getScopeGroups(windowId);
  if (!groups.length) return { count: 0, collapsed: false };
  const collapsed = !groups.every((group) => group.collapsed);
  return { count: await applyCollapsed(groups, collapsed), collapsed };
}

async function undoLast() {
  const undo = await loadUndo();
  if (!undo) return { restored: 0 };

  let restored = 0;
  for (const entry of undo.tabs ?? []) {
    let tab;
    try {
      tab = await chrome.tabs.get(entry.tabId);
    } catch {
      continue;
    }
    try {
      let targetExists = false;
      if (entry.fromGroupId >= 0) {
        try {
          await chrome.tabGroups.get(entry.fromGroupId);
          targetExists = true;
        } catch {
          targetExists = false;
        }
      }
      if (targetExists) {
        await chrome.tabs.group({ tabIds: [tab.id], groupId: entry.fromGroupId });
      } else if (tab.groupId >= 0) {
        await chrome.tabs.ungroup([tab.id]);
      }
      restored++;
    } catch {
      /* 单个标签失败不影响其它标签 */
    }
  }

  await clearUndo();
  return { restored };
}

async function getState(windowId) {
  const id = await resolveWindowId(windowId);
  if (id == null) {
    return { tabCount: 0, groupCount: 0, collapsedCount: 0, ruleCount: 0, canUndo: false, autoGroup: true };
  }
  try {
    const [tabs, groups, config, undo] = await Promise.all([
      chrome.tabs.query({ windowId: id }),
      chrome.tabGroups.query({ windowId: id }),
      getConfig(),
      loadUndo(),
    ]);
    return {
      tabCount: tabs.length,
      groupCount: groups.length,
      collapsedCount: groups.filter((group) => group.collapsed).length,
      ruleCount: config.rules.length,
      autoGroup: config.options.autoGroup,
      canUndo: Boolean(undo?.tabs?.length),
      windowId: id,
    };
  } catch {
    return { tabCount: 0, groupCount: 0, collapsedCount: 0, ruleCount: 0, canUndo: false, autoGroup: true };
  }
}

async function handleMessage(message) {
  switch (message?.type) {
    case "state":
      return getState(message.windowId);

    case "group-window": {
      const windowId = await resolveWindowId(message.windowId);
      return groupTabsInWindow(windowId, { reorder: true, reconcile: true });
    }

    case "group-tab": {
      const windowId = await resolveWindowId(message.windowId);
      if (message.tabId == null) return { affected: 0, created: 0 };
      return groupTabsInWindow(windowId, { only: new Set([message.tabId]), reconcile: true });
    }

    case "expand-all": {
      const count = await setCollapsedAll(false, message.windowId);
      return { count };
    }

    case "collapse-all": {
      const count = await setCollapsedAll(true, message.windowId);
      return { count };
    }

    case "toggle-collapse":
      return toggleCollapsedAll(message.windowId);

    case "undo":
      return undoLast();

    default:
      throw new Error(`未知的请求：${message?.type}`);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  chain = chain
    .then(() => handleMessage(message, sender))
    .then((response) => sendResponse({ ok: true, ...response }))
    .catch((error) => sendResponse({ ok: false, error: String(error?.message ?? error) }));
  return true;
});

function setupMenus() {
  chrome.contextMenus.removeAll(() => {
    void chrome.runtime.lastError;
    const items = [
      { id: "group-window", title: "整理本窗口标签页", contexts: ["page", "action"] },
      { id: "group-tab", title: "只整理此标签页", contexts: ["page"] },
      { id: "separator-1", type: "separator", contexts: ["page", "action"] },
      { id: "expand-all", title: "展开所有分组", contexts: ["page", "action"] },
      { id: "collapse-all", title: "收起所有分组", contexts: ["page", "action"] },
    ];
    for (const item of items) {
      chrome.contextMenus.create(item, () => void chrome.runtime.lastError);
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  enqueue(async () => {
    await ensureConfig();
    configCache = null;
    setupMenus();
  });
});

chrome.commands.onCommand.addListener((command, tab) => {
  enqueue(async () => {
    const windowId = await resolveWindowId(tab?.windowId);
    if (command === "group-window") {
      await groupTabsInWindow(windowId, { reorder: true, reconcile: true });
    } else if (command === "toggle-collapse") {
      await toggleCollapsedAll(windowId);
    }
  });
});

chrome.tabs.onCreated.addListener((tab) => {
  scheduleAutoGroup(tab.id);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo.url) return;
  scheduleAutoGroup(tabId);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  enqueue(async () => {
    const windowId = await resolveWindowId(tab?.windowId);
    switch (info.menuItemId) {
      case "group-window":
        await groupTabsInWindow(windowId, { reorder: true, reconcile: true });
        break;
      case "group-tab":
        if (tab?.id != null) {
          await groupTabsInWindow(windowId, { only: new Set([tab.id]), reconcile: true });
        }
        break;
      case "expand-all":
        await setCollapsedAll(false, windowId);
        break;
      case "collapse-all":
        await setCollapsedAll(true, windowId);
        break;
      default:
        break;
    }
  });
});

// 首次安装前也保证配置可读（SW 在安装事件之前被唤醒时）
enqueue(async () => {
  await ensureConfig();
});
