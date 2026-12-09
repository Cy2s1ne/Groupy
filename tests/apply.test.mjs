import test from "node:test";
import assert from "node:assert/strict";
import { applyPlan, reorderGroups } from "../src/apply.js";
import { createMockChrome } from "./mock-chrome.mjs";

const tab = (id, index, extra = {}) => ({
  id,
  index,
  windowId: 1,
  url: "https://example.com/",
  pinned: false,
  groupId: -1,
  ...extra,
});

test("新建分组并写入标题、颜色、折叠状态", async () => {
  const { api } = createMockChrome({ tabs: [tab(1, 0), tab(2, 1)] });
  const origins = new Map([
    [1, -1],
    [2, -1],
  ]);
  const result = await applyPlan(
    api,
    1,
    {
      creates: [{ title: "GitHub", color: "blue", collapse: true, tabIds: [1, 2] }],
      joins: [],
      updates: [],
    },
    origins,
  );

  assert.equal(result.affected, 2);
  assert.equal(result.createdGroups.length, 1);
  const groups = await api.tabGroups.query({ windowId: 1 });
  assert.equal(groups[0].title, "GitHub");
  assert.equal(groups[0].color, "blue");
  assert.equal(groups[0].collapsed, true);
  const tabs = await api.tabs.query({ windowId: 1 });
  assert.deepEqual(tabs.map((item) => item.groupId), [groups[0].id, groups[0].id]);
  assert.equal(result.undo.tabs.length, 2);
  assert.equal(result.undo.tabs[0].fromGroupId, -1);
});

test("加入已有分组，并先脱离原分组", async () => {
  const { api } = createMockChrome({
    tabs: [tab(1, 0, { groupId: 20 }), tab(2, 1, { groupId: 30 })],
    groups: [
      { id: 20, windowId: 1, title: "Old" },
      { id: 30, windowId: 1, title: "Target" },
    ],
  });
  const origins = new Map([
    [1, 20],
    [2, 30],
  ]);
  const result = await applyPlan(api, 1, { creates: [], joins: [{ groupId: 30, tabIds: [1] }], updates: [] }, origins);

  assert.equal(result.affected, 1);
  const tabs = await api.tabs.query({ windowId: 1 });
  assert.equal(tabs.find((item) => item.id === 1).groupId, 30);
  const groups = await api.tabGroups.query({ windowId: 1 });
  assert.deepEqual(groups.map((group) => group.id), [30]);
});

test("重新归置时从旧分组移出，空分组自动消失", async () => {
  const { api } = createMockChrome({
    tabs: [tab(1, 0, { groupId: 20 })],
    groups: [{ id: 20, windowId: 1, title: "Manual" }],
  });
  await applyPlan(
    api,
    1,
    { creates: [{ title: "GitHub", color: "red", collapse: false, tabIds: [1] }], joins: [], updates: [] },
    new Map([[1, 20]]),
  );

  const groups = await api.tabGroups.query({ windowId: 1 });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "GitHub");
  const tabs = await api.tabs.query({ windowId: 1 });
  assert.equal(tabs[0].groupId, groups[0].id);
});

test("更新已有分组的颜色", async () => {
  const { api } = createMockChrome({ tabs: [tab(1, 0, { groupId: 7 })], groups: [{ id: 7, windowId: 1, title: "GitHub" }] });
  await applyPlan(api, 1, { creates: [], joins: [], updates: [{ groupId: 7, color: "green" }] }, new Map());
  const groups = await api.tabGroups.query({ windowId: 1 });
  assert.equal(groups[0].color, "green");
});

test("分组调用瞬时失败后会延时重试并成功", async () => {
  const { api } = createMockChrome({ tabs: [tab(1, 0), tab(2, 1)] });
  const realGroup = api.tabs.group.bind(api.tabs);
  let failed = false;
  api.tabs.group = async (options) => {
    if (!failed) {
      failed = true;
      throw new Error("Tabs cannot be edited right now");
    }
    return realGroup(options);
  };

  const result = await applyPlan(
    api,
    1,
    { creates: [{ title: "AI", color: "blue", collapse: false, tabIds: [1, 2] }], joins: [], updates: [] },
    new Map([
      [1, -1],
      [2, -1],
    ]),
  );

  assert.equal(result.createdGroups.length, 1);
  const groups = await api.tabGroups.query({ windowId: 1 });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].title, "AI");
});

test("空计划不产生撤销数据", async () => {
  const { api } = createMockChrome({ tabs: [tab(1, 0)] });
  const result = await applyPlan(api, 1, { creates: [], joins: [], updates: [] }, new Map());
  assert.equal(result.affected, 0);
  assert.equal(result.undo, null);
});

test("按顺序重排分组：组块整体移动到前面", async () => {
  const { api } = createMockChrome({
    tabs: [
      tab(1, 0, { groupId: 10 }),
      tab(2, 1, { groupId: 10 }),
      tab(3, 2, { groupId: 20 }),
      tab(4, 3, { groupId: 20 }),
      tab(5, 4),
    ],
    groups: [
      { id: 10, windowId: 1, title: "A" },
      { id: 20, windowId: 1, title: "B" },
    ],
  });

  const moved = await reorderGroups(api, 1, [20, 10]);
  assert.equal(moved, 1);
  const tabs = await api.tabs.query({ windowId: 1 });
  assert.deepEqual(tabs.map((item) => item.groupId), [20, 20, 10, 10, -1]);
});

test("重排时固定标签页保持最前", async () => {
  const { api } = createMockChrome({
    tabs: [
      tab(1, 0, { pinned: true }),
      tab(2, 1, { groupId: 20 }),
      tab(3, 2, { groupId: 10 }),
      tab(4, 3),
    ],
    groups: [
      { id: 10, windowId: 1, title: "A" },
      { id: 20, windowId: 1, title: "B" },
    ],
  });

  await reorderGroups(api, 1, [10, 20]);
  const tabs = await api.tabs.query({ windowId: 1 });
  assert.deepEqual(tabs.map((item) => item.id), [1, 3, 2, 4]);
});
