/**
 * 分组规划：纯函数，输入标签页/分组/配置，输出需要执行的动作。
 * 不依赖 chrome API，方便单测与预览。
 */

import { hostFromUrl, registrableDomain } from "./domain.js";
import { matchRule, isExcluded } from "./rules.js";
import { COLORS } from "./config.js";

export const TAB_GROUP_ID_NONE = -1;

const fnv = (text) => {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

/** 未指定颜色时，用标题哈希取色，保证同一域名颜色长期稳定。 */
export function colorForTitle(title) {
  return COLORS[fnv(title) % COLORS.length];
}

function nextFreeColor(preferred, used) {
  const start = Math.max(0, COLORS.indexOf(preferred));
  for (let i = 0; i < COLORS.length; i++) {
    const color = COLORS[(start + i) % COLORS.length];
    if (!used.has(color)) return color;
  }
  return COLORS[start];
}

function firstFreeColor(used) {
  for (const color of COLORS) {
    if (!used.has(color)) return color;
  }
  return COLORS[0];
}

/**
 * @param {object} input
 * @param {Array} input.tabs     chrome.tabs.query 的结果
 * @param {Array} input.groups   chrome.tabGroups.query 的结果
 * @param {object} input.config  规范化后的配置
 * @param {Array} input.rules    compileRules 的结果
 * @param {number} input.windowId
 * @param {boolean} [input.ignoreManualGroups] 显式整理时为 true：连已分组的标签也重新归置
 * @param {boolean} [input.distinctColors] 显式整理时为 true：为颜色重复的域名组重新配色
 */
export function planForWindow({
  tabs,
  groups,
  config,
  rules,
  windowId,
  ignoreManualGroups = false,
  distinctColors = false,
}) {
  const options = config.options;
  const groupsByTitle = new Map();
  for (const group of groups) {
    if (!groupsByTitle.has(group.title)) groupsByTitle.set(group.title, group);
  }

  const assignments = new Map();
  const pending = [];
  const ordered = tabs.filter((tab) => tab.windowId === undefined || tab.windowId === windowId).sort((a, b) => a.index - b.index);

  for (const tab of ordered) {
    if (options.skipPinned && tab.pinned) continue;
    if (options.respectManualGroups && !ignoreManualGroups && tab.groupId !== TAB_GROUP_ID_NONE) continue;

    // 标签可能还停在导航中：优先用 pendingUrl，否则等它加载完再补一次
    const host = hostFromUrl(tab.pendingUrl || tab.url);
    if (!host) {
      if (tab.pendingUrl || tab.status === "loading") pending.push(tab.id);
      continue;
    }
    if (isExcluded(config, host)) continue;

    const rule = matchRule(rules, host);
    let key;
    let title;
    let color = null;
    let collapse = options.collapse;
    let ruleIndex = null;

    if (rule) {
      key = `rule:${rule.index}`;
      title = rule.title;
      color = rule.color;
      ruleIndex = rule.index;
      if (typeof rule.collapse === "boolean") collapse = rule.collapse;
    } else {
      // 白名单模式：没有命中任何规则的网站保持原样，不再按二级域名兜底
      if (options.rulesOnly) continue;
      const domain = registrableDomain(host, config.extraSuffixes);
      key = `domain:${domain}`;
      title = domain;
    }

    assignments.set(tab.id, { tab, key, title, color, collapse, ruleIndex, host });
  }

  const byKey = new Map();
  for (const assignment of assignments.values()) {
    if (!byKey.has(assignment.key)) byKey.set(assignment.key, []);
    byKey.get(assignment.key).push(assignment);
  }

  const creates = [];
  const joins = [];
  const updates = [];

  const ruleTitles = new Set(rules.map((rule) => rule.title));
  const ruleByTitle = new Map(rules.map((rule) => [rule.title, rule]));

  // 规则显式指定的颜色先占位，自动取色不会撞上 AI / GitHub 这类固定颜色的组
  const usedColors = new Set();
  for (const rule of rules) {
    if (rule.color) usedColors.add(rule.color);
  }

  const tabsByGroup = new Map();
  for (const tab of ordered) {
    if (tab.groupId === TAB_GROUP_ID_NONE) continue;
    if (!tabsByGroup.has(tab.groupId)) tabsByGroup.set(tab.groupId, []);
    tabsByGroup.get(tab.groupId).push(tab);
  }

  const groupInfos = groups.map((group) => {
    const groupTabs = tabsByGroup.get(group.id) ?? [];
    const isRule = ruleTitles.has(group.title);
    let isDomain = false;
    if (!isRule) {
      isDomain = groupTabs.some((tab) => {
        const host = hostFromUrl(tab.url);
        return Boolean(host) && registrableDomain(host, config.extraSuffixes) === group.title;
      });
    }
    const firstIndex = groupTabs.reduce((min, tab) => Math.min(min, tab.index), Number.POSITIVE_INFINITY);
    return { group, isRule, isDomain, firstIndex };
  });

  // 规则组、手动自定义组的颜色视为已占用；域名组随后按顺序复用或让位
  for (const info of groupInfos) {
    if (info.isRule) {
      usedColors.add(ruleByTitle.get(info.group.title)?.color ?? info.group.color);
    } else if (!info.isDomain) {
      usedColors.add(info.group.color);
    }
  }

  if (distinctColors) {
    const domainGroups = groupInfos
      .filter((info) => info.isDomain)
      .sort((a, b) => a.firstIndex - b.firstIndex);
    for (const info of domainGroups) {
      const current = info.group.color;
      const color = usedColors.has(current) ? nextFreeColor(colorForTitle(info.group.title), usedColors) : current;
      usedColors.add(color);
      if (color !== current) {
        updates.push({ groupId: info.group.id, color, title: info.group.title });
      }
    }
  } else {
    for (const info of groupInfos) {
      if (info.isDomain) usedColors.add(info.group.color);
    }
  }

  for (const [key, list] of byKey) {
    const title = list[0].title;
    const group = groupsByTitle.get(title);
    if (group) {
      const tabIds = list.filter((item) => item.tab.groupId !== group.id).map((item) => item.tab.id);
      if (tabIds.length) joins.push({ groupId: group.id, title, tabIds });
      if (list[0].color && list[0].color !== group.color) {
        updates.push({ groupId: group.id, color: list[0].color, title });
      }
      continue;
    }
    if (list.length < options.minTabs) continue;

    const color = list[0].color
      ? list[0].color
      : options.colorMode === "order"
        ? firstFreeColor(usedColors)
        : nextFreeColor(colorForTitle(title), usedColors);
    usedColors.add(color);
    creates.push({
      key,
      title,
      color,
      collapse: Boolean(list[0].collapse),
      tabIds: list.map((item) => item.tab.id),
    });
  }

  return { creates, joins, updates, assignments, byKey, pending };
}

/** 计算标签页组的排列顺序：规则顺序优先，其余按标题排序。 */
export function rankGroupIds(groups, rules) {
  const remaining = new Map(groups.map((group) => [group.id, group]));
  const ranked = [];
  for (const rule of rules) {
    const match = groups.find((group) => group.title === rule.title);
    if (match) {
      ranked.push(match.id);
      remaining.delete(match.id);
    }
  }
  const collator = new Intl.Collator(["zh-Hans", "en"], { numeric: true, sensitivity: "base" });
  const rest = [...remaining.values()].sort((a, b) => collator.compare(a.title, b.title));
  for (const group of rest) ranked.push(group.id);
  return ranked;
}
