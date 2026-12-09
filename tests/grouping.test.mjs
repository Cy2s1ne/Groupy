import test from "node:test";
import assert from "node:assert/strict";
import { normalizeConfig } from "../src/config.js";
import { compileRules } from "../src/rules.js";
import { planForWindow, rankGroupIds, colorForTitle } from "../src/grouping.js";

const WINDOW = 1;

function makeTab(id, index, url, extra = {}) {
  return {
    id,
    index,
    url,
    pinned: false,
    groupId: -1,
    windowId: WINDOW,
    title: url,
    ...extra,
  };
}

function makeGroup(id, title, extra = {}) {
  return { id, title, color: "grey", collapsed: false, windowId: WINDOW, ...extra };
}

function plan(configInput, tabs, groups = []) {
  const { config } = normalizeConfig(configInput);
  return planForWindow({
    tabs,
    groups,
    config,
    rules: compileRules(config),
    windowId: WINDOW,
  });
}

test("默认按二级域名分组", () => {
  const result = plan({}, [
    makeTab(1, 0, "https://www.bilibili.com/video/1"),
    makeTab(2, 1, "https://live.bilibili.com/2"),
    makeTab(3, 2, "https://www.google.com/search?q=a"),
  ]);
  assert.equal(result.creates.length, 2);
  const byTitle = new Map(result.creates.map((item) => [item.title, item]));
  assert.deepEqual(byTitle.get("bilibili.com").tabIds, [1, 2]);
  assert.deepEqual(byTitle.get("google.com").tabIds, [3]);
  assert.ok(byTitle.get("bilibili.com").color);
});

test("同一条规则下的多个域名合并到同一分组", () => {
  const result = plan(
    { rules: [{ title: "Google", color: "blue", domains: ["google.com", "google.co.jp"] }] },
    [
      makeTab(1, 0, "https://www.google.com/"),
      makeTab(2, 1, "https://www.google.co.jp/"),
      makeTab(3, 2, "https://mail.google.com/"),
    ],
  );
  assert.equal(result.creates.length, 1);
  assert.equal(result.creates[0].title, "Google");
  assert.equal(result.creates[0].color, "blue");
  assert.deepEqual(result.creates[0].tabIds, [1, 2, 3]);
});

test("固定标签页、已分组标签、被排除域名不参与分组", () => {
  const result = plan(
    { exclude: ["mail.google.com"], rules: [] },
    [
      makeTab(1, 0, "https://github.com/", { pinned: true }),
      makeTab(2, 1, "https://github.com/x", { groupId: 9 }),
      makeTab(3, 2, "https://mail.google.com/"),
      makeTab(4, 3, "https://github.com/y"),
    ],
  );
  assert.equal(result.assignments.size, 1);
  assert.ok(result.assignments.has(4));
});

test("respectManualGroups 关闭时会把已分组标签重新归置", () => {
  const result = plan(
    { options: { respectManualGroups: false } },
    [makeTab(1, 0, "https://github.com/", { groupId: 9 })],
  );
  assert.equal(result.assignments.size, 1);
});

test("显式整理时忽略手动分组保护，重新归置已分组标签", () => {
  const input = { options: { respectManualGroups: true } };
  const tabs = [makeTab(1, 0, "https://github.com/", { groupId: 9 })];
  const groups = [makeGroup(9, "手动分组")];

  const skipped = plan(input, tabs, groups);
  assert.equal(skipped.assignments.size, 0, "自动分组应跳过手动分组");

  const { config } = normalizeConfig(input);
  const forced = planForWindow({
    tabs,
    groups,
    config,
    rules: compileRules(config),
    windowId: WINDOW,
    ignoreManualGroups: true,
  });
  assert.equal(forced.assignments.size, 1);
  assert.equal(forced.assignments.get(1).title, "github.com");
  assert.equal(forced.creates.length, 1);
});

test("已存在的同名分组直接加入而不是新建", () => {
  const result = plan({}, [makeTab(1, 0, "https://github.com/")], [makeGroup(7, "github.com")]);
  assert.equal(result.creates.length, 0);
  assert.deepEqual(result.joins, [{ groupId: 7, title: "github.com", tabIds: [1] }]);
});

test("minTabs 控制最少标签数", () => {
  const config = { options: { minTabs: 2 } };
  const single = plan(config, [makeTab(1, 0, "https://github.com/")]);
  assert.equal(single.creates.length, 0);

  const pair = plan(config, [
    makeTab(1, 0, "https://github.com/"),
    makeTab(2, 1, "https://gist.github.com/"),
  ]);
  assert.equal(pair.creates.length, 1);
  assert.deepEqual(pair.creates[0].tabIds.sort(), [1, 2]);
});

test("新组颜色可被规则指定，否则稳定哈希", () => {
  const result = plan({ rules: [{ title: "GitHub", color: "pink", domains: ["github.com"] }] }, [
    makeTab(1, 0, "https://github.com/"),
  ]);
  assert.equal(result.creates[0].color, "pink");
  assert.equal(colorForTitle("github.com"), colorForTitle("github.com"));
});

test("导航中的标签优先使用 pendingUrl 参与分组", () => {
  const result = plan(
    { rules: [{ title: "AI", color: "blue", domains: ["chatgpt.com"] }] },
    [
      makeTab(1, 0, "", { pendingUrl: "https://chatgpt.com/", status: "loading" }),
      makeTab(2, 1, "", { pendingUrl: "chrome://newtab/", status: "loading" }),
      makeTab(3, 2, "", { status: "loading" }),
    ],
  );
  assert.equal(result.assignments.size, 1);
  assert.equal(result.creates[0].title, "AI");
  assert.deepEqual(result.pending, [2, 3]);
});

test("白名单模式只分组规则命中的网站", () => {
  const result = plan(
    {
      options: { rulesOnly: true },
      rules: [{ title: "AI", color: "blue", domains: ["chatgpt.com"] }],
    },
    [
      makeTab(1, 0, "https://chatgpt.com/"),
      makeTab(2, 1, "https://www.bilibili.com/"),
      makeTab(3, 2, "https://github.com/"),
    ],
  );
  assert.equal(result.assignments.size, 1, "只有规则命中的标签参与分组");
  assert.equal(result.creates.length, 1);
  assert.equal(result.creates[0].title, "AI");
  assert.deepEqual(result.creates[0].tabIds, [1]);
});

test("同一窗口内新组尽量避免重复颜色", () => {
  const result = plan({}, [
    makeTab(1, 0, "https://github.com/"),
    makeTab(2, 1, "https://www.bilibili.com/"),
  ]);
  const colors = result.creates.map((item) => item.color);
  assert.equal(colors.length, 2);
  assert.equal(new Set(colors).size, 2);
});

test("自动取色避开规则指定颜色", () => {
  const result = plan(
    {
      rules: [
        { title: "AI", color: "blue", domains: ["ai.example"] },
        { title: "GitHub", color: "grey", domains: ["github.com"] },
      ],
    },
    [makeTab(1, 0, "https://github.com/"), makeTab(2, 1, "https://www.bilibili.com/")],
  );
  const github = result.creates.find((item) => item.title === "GitHub");
  const bilibili = result.creates.find((item) => item.title === "bilibili.com");
  assert.equal(github.color, "grey");
  assert.notEqual(bilibili.color, "grey");
  assert.notEqual(bilibili.color, "blue");
});

test("一键整理会给重复颜色的域名组重新配色", () => {
  const groups = [makeGroup(1, "github.com", { color: "grey" }), makeGroup(2, "bilibili.com", { color: "grey" })];
  const tabs = [
    makeTab(1, 0, "https://github.com/", { groupId: 1 }),
    makeTab(2, 1, "https://www.bilibili.com/", { groupId: 2 }),
  ];
  const { config } = normalizeConfig({});
  const rules = compileRules(config);

  const automatic = planForWindow({ tabs, groups, config, rules, windowId: WINDOW });
  assert.equal(automatic.updates.length, 0, "自动分组不应改动颜色");

  const forced = planForWindow({
    tabs,
    groups,
    config,
    rules,
    windowId: WINDOW,
    ignoreManualGroups: true,
    distinctColors: true,
  });
  assert.equal(forced.updates.length, 1);
  assert.equal(forced.updates[0].groupId, 2);
  assert.notEqual(forced.updates[0].color, "grey");
});

test("域名组会让出规则组占用的颜色", () => {
  const groups = [makeGroup(1, "bilibili.com", { color: "grey" })];
  const tabs = [makeTab(1, 0, "https://www.bilibili.com/", { groupId: 1 })];
  const { config } = normalizeConfig({
    rules: [{ title: "GitHub", color: "grey", domains: ["github.com"] }],
  });
  const result = planForWindow({
    tabs,
    groups,
    config,
    rules: compileRules(config),
    windowId: WINDOW,
    ignoreManualGroups: true,
    distinctColors: true,
  });
  assert.equal(result.updates.length, 1);
  assert.notEqual(result.updates[0].color, "grey");
});

test("规则颜色与已有分组不一致时更新颜色", () => {
  const result = plan(
    { rules: [{ title: "GitHub", color: "blue", domains: ["github.com"] }] },
    [makeTab(1, 0, "https://github.com/")],
    [makeGroup(7, "GitHub", { color: "grey" })],
  );
  assert.deepEqual(result.updates, [{ groupId: 7, color: "blue", title: "GitHub" }]);
});

test("组内已存在的标签不会被重复加入", () => {
  const result = plan(
    { options: { respectManualGroups: false } },
    [makeTab(1, 0, "https://github.com/", { groupId: 7 })],
    [makeGroup(7, "github.com")],
  );
  assert.equal(result.joins.length, 0);
  assert.equal(result.creates.length, 0);
});

test("按规则顺序排序，其余分组按标题排序", () => {
  const rules = compileRules(
    normalizeConfig({
      rules: [
        { title: "GitHub", domains: ["github.com"] },
        { title: "AI", domains: ["chatgpt.com"] },
      ],
    }).config,
  );
  const groups = [makeGroup(1, "bilibili.com"), makeGroup(2, "AI"), makeGroup(3, "GitHub"), makeGroup(4, "google.com")];
  assert.deepEqual(rankGroupIds(groups, rules), [3, 2, 1, 4]);
});

test("非 http(s) 页面不参与分组", () => {
  const result = plan({}, [
    makeTab(1, 0, "chrome://newtab/"),
    makeTab(2, 1, "chrome-extension://abc/popup.html"),
    makeTab(3, 2, "file:///tmp/a.html"),
  ]);
  assert.equal(result.assignments.size, 0);
});
