/**
 * 用 mock chrome 完整跑一遍 Service Worker 的装配：
 * 自动分组、消息接口、展开/收起、撤销。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createMockChrome } from "./mock-chrome.mjs";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createExtensionMock() {
  const { api, state } = createMockChrome({ tabs: [], groups: [] });
  const listeners = { installed: [], message: [], command: [], menu: [], storage: [], created: [], updated: [] };
  const stores = { local: new Map(), session: new Map() };
  let nextTabId = 0;

  const area = (name) => ({
    async get(keys) {
      const map = stores[name];
      if (keys === undefined || keys === null) return Object.fromEntries(map);
      if (typeof keys === "string") return map.has(keys) ? { [keys]: map.get(keys) } : {};
      if (Array.isArray(keys)) {
        const out = {};
        for (const key of keys) if (map.has(key)) out[key] = map.get(key);
        return out;
      }
      const out = {};
      for (const [key, fallback] of Object.entries(keys)) out[key] = map.has(key) ? map.get(key) : fallback;
      return out;
    },
    async set(values) {
      const changes = {};
      for (const [key, value] of Object.entries(values)) {
        changes[key] = { oldValue: stores[name].get(key), newValue: value };
        stores[name].set(key, value);
      }
      if (name === "local") {
        for (const listener of listeners.storage) listener(changes, "local");
      }
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) stores[name].delete(key);
    },
  });

  const chrome = {
    storage: {
      local: area("local"),
      session: area("session"),
      onChanged: { addListener: (fn) => listeners.storage.push(fn) },
    },
    tabs: {
      ...api.tabs,
      onCreated: { addListener: (fn) => listeners.created.push(fn) },
      onUpdated: { addListener: (fn) => listeners.updated.push(fn) },
    },
    tabGroups: api.tabGroups,
    runtime: {
      lastError: undefined,
      onInstalled: { addListener: (fn) => listeners.installed.push(fn) },
      onMessage: { addListener: (fn) => listeners.message.push(fn) },
    },
    commands: { onCommand: { addListener: (fn) => listeners.command.push(fn) } },
    contextMenus: {
      removeAll(callback) {
        menus.length = 0;
        callback?.();
      },
      create(item, callback) {
        menus.push(item);
        callback?.();
      },
      onClicked: { addListener: (fn) => listeners.menu.push(fn) },
    },
    windows: {
      async getLastFocused() {
        return { id: 1 };
      },
      async getAll() {
        return [{ id: 1 }];
      },
    },
  };

  const menus = [];

  function addTab(url, extra = {}) {
    const windowId = extra.windowId ?? 1;
    const index = state.tabs.filter((tab) => tab.windowId === windowId).length;
    const tab = {
      id: ++nextTabId,
      index,
      url,
      windowId,
      pinned: false,
      groupId: -1,
      title: url,
      ...extra,
    };
    state.tabs.push(tab);
    return tab;
  }

  function fireCreated(tab) {
    for (const listener of listeners.created) listener({ ...tab });
  }

  function fireUpdated(tabId, changeInfo) {
    const tab = state.tabs.find((item) => item.id === tabId);
    for (const listener of listeners.updated) listener(tabId, changeInfo, { ...tab });
  }

  function send(message) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("消息超时")), 3000);
      const listener = listeners.message[0];
      listener(message, {}, (response) => {
        clearTimeout(timer);
        resolve(response);
      });
    });
  }

  return { chrome, state, menus, addTab, fireCreated, fireUpdated, send, listeners, stores };
}

test("Service Worker：自动分组、消息、展开收起与撤销", async () => {
  const mock = createExtensionMock();
  globalThis.chrome = mock.chrome;
  await import(new URL("../src/background.js", import.meta.url).href);

  await delay(100);
  assert.ok(mock.stores.local.has("config"), "首次启动应写入默认配置");

  // 自动分组：GitHub 两个子域应合入一个组
  const github = mock.addTab("https://github.com/explore");
  mock.fireCreated(github);
  mock.fireUpdated(github.id, { url: github.url });
  await delay(800);

  let tabs = await mock.chrome.tabs.query({ windowId: 1 });
  let groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  assert.equal(groups.length, 1, "应创建一个分组");
  assert.equal(groups[0].title, "github.com");
  assert.equal(tabs[0].groupId, groups[0].id);

  const gist = mock.addTab("https://gist.github.com/abc");
  mock.fireCreated(gist);
  mock.fireUpdated(gist.id, { url: gist.url });
  await delay(800);

  const bilibili = mock.addTab("https://www.bilibili.com/video/BV1");
  mock.fireCreated(bilibili);
  mock.fireUpdated(bilibili.id, { url: bilibili.url });
  await delay(800);

  tabs = await mock.chrome.tabs.query({ windowId: 1 });
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  assert.equal(groups.length, 2, "GitHub 与 Bilibili 各一个组");
  const githubGroup = groups.find((group) => group.title === "github.com");
  const githubTabs = tabs.filter((tab) => tab.groupId === githubGroup.id);
  assert.equal(githubTabs.length, 2, "gist.github.com 应合并到 github.com 组");

  // 手动把标签放进自定义分组：显式整理应把它拉回 github.com
  const gistTab = tabs.find((tab) => tab.url.includes("gist"));
  await mock.chrome.tabs.ungroup([gistTab.id]);
  const manualGroupId = await mock.chrome.tabs.group({
    tabIds: [gistTab.id],
    createProperties: { windowId: 1 },
  });
  await mock.chrome.tabGroups.update(manualGroupId, { title: "手动分组", color: "red" });

  const groupResult = await mock.send({ type: "group-window", windowId: 1 });
  assert.equal(groupResult.ok, true);
  tabs = await mock.chrome.tabs.query({ windowId: 1 });
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  const gistAfter = tabs.find((tab) => tab.id === gistTab.id);
  const gistGroup = groups.find((group) => group.id === gistAfter.groupId);
  assert.equal(gistGroup?.title, "github.com", "显式整理应把标签从手动分组移回 github.com");
  assert.ok(!groups.some((group) => group.title === "手动分组"), "空的手动分组应消失");

  const state = await mock.send({ type: "state", windowId: 1 });
  assert.equal(state.ok, true);
  assert.equal(state.tabCount, 3);
  assert.equal(state.groupCount, 2);

  // 收起 / 展开
  const collapsed = await mock.send({ type: "collapse-all", windowId: 1 });
  assert.equal(collapsed.count, 2);
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  assert.ok(groups.every((group) => group.collapsed));

  const expanded = await mock.send({ type: "expand-all", windowId: 1 });
  assert.equal(expanded.count, 2);
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  assert.ok(groups.every((group) => !group.collapsed));

  // 同一个键切换：全部收起 → 再按全部展开
  const toggledClosed = await mock.send({ type: "toggle-collapse", windowId: 1 });
  assert.equal(toggledClosed.collapsed, true);
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  assert.ok(groups.every((group) => group.collapsed));

  const toggledOpen = await mock.send({ type: "toggle-collapse", windowId: 1 });
  assert.equal(toggledOpen.collapsed, false);
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  assert.ok(groups.every((group) => !group.collapsed));

  // 混合状态：只要还有展开的组，切换键应全部收起
  await mock.chrome.tabGroups.update(groups[0].id, { collapsed: true });
  const toggledMixed = await mock.send({ type: "toggle-collapse", windowId: 1 });
  assert.equal(toggledMixed.collapsed, true);
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  assert.ok(groups.every((group) => group.collapsed));

  // 撤销：恢复自动分组前的状态
  const undo = await mock.send({ type: "undo" });
  assert.equal(undo.ok, true);
  assert.ok(undo.restored > 0);
  tabs = await mock.chrome.tabs.query({ windowId: 1 });
  const undoneTabs = tabs.filter((tab) => tab.groupId === -1);
  assert.ok(undoneTabs.length >= 1, "撤销后至少应有一个标签回到未分组状态");

  // 整理时还没加载出地址的标签：加载完成后由补分组自动收进去
  const config = (await mock.chrome.storage.local.get("config")).config;
  config.options.autoGroup = false;
  await mock.chrome.storage.local.set({ config });

  const late = mock.addTab("", { status: "loading" });
  await mock.send({ type: "group-window", windowId: 1 });
  await delay(200);

  const lateTabState = mock.state.tabs.find((tab) => tab.id === late.id);
  lateTabState.url = "https://gist.github.com/late";
  lateTabState.status = "complete";
  await delay(1800);

  tabs = await mock.chrome.tabs.query({ windowId: 1 });
  const lateTab = tabs.find((tab) => tab.id === late.id);
  assert.ok(lateTab.groupId >= 0, "加载完成后应自动补进分组");
  groups = await mock.chrome.tabGroups.query({ windowId: 1 });
  const lateGroup = groups.find((group) => group.id === lateTab.groupId);
  assert.equal(lateGroup?.title, "github.com");
});
