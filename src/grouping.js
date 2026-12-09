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

/**
 * @param {object} input
 * @param {Array} input.tabs     chrome.tabs.query 的结果
 * @param {Array} input.groups   chrome.tabGroups.query 的结果
 * @param {object} input.config  规范化后的配置
 * @param {Array} input.rules    compileRules 的结果
 * @param {number} input.windowId
 */
export function planForWindow({ tabs, groups, config, rules, windowId }) {
  const options = config.options;
  const groupsByTitle = new Map();
  for (const group of groups) {
    if (!groupsByTitle.has(group.title)) groupsByTitle.set(group.title, group);
  }

  const assignments = new Map();
  const ordered = tabs.filter((tab) => tab.windowId === undefined || tab.windowId === windowId).sort((a, b) => a.index - b.index);

  for (const tab of ordered) {
    if (options.skipPinned && tab.pinned) continue;
    if (options.respectManualGroups && tab.groupId !== TAB_GROUP_ID_NONE) continue;

    const host = hostFromUrl(tab.url);
    if (!host) continue;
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

    const color =
      list[0].color ?? (options.colorMode === "order" ? COLORS[creates.length % COLORS.length] : colorForTitle(title));
    creates.push({
      key,
      title,
      color,
      collapse: Boolean(list[0].collapse),
      tabIds: list.map((item) => item.tab.id),
    });
  }

  return { creates, joins, updates, assignments, byKey };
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
