/**
 * 执行分组计划：创建/加入分组、按规则顺序排列分组。
 * api 参数是 chrome（测试时注入 mock），便于在 Node 中验证真实行为。
 */

import { TAB_GROUP_ID_NONE } from "./grouping.js";

async function groupSafe(api, tabIds, { groupId, windowId }) {
  if (!tabIds.length) return null;
  const attempt = (ids) => {
    if (!ids.length) return Promise.resolve(null);
    if (groupId !== undefined && groupId !== null) {
      return api.tabs.group({ tabIds: ids, groupId });
    }
    return api.tabs.group({ tabIds: ids, createProperties: { windowId } });
  };

  try {
    return await attempt(tabIds);
  } catch (error) {
    console.warn("[Groupy] 分组调用失败，稍后重试", error?.message ?? error);
    // 给 Chrome 一点时间完成上一次 ungroup / 分组状态更新，再重试一次
    await new Promise((resolve) => setTimeout(resolve, 120));
    let alive;
    try {
      const tabs = await api.tabs.query({ windowId });
      alive = new Set(tabs.map((tab) => tab.id));
    } catch {
      return null;
    }
    const ids = tabIds.filter((id) => alive.has(id));
    try {
      return await attempt(ids);
    } catch (retryError) {
      console.warn("[Groupy] 分组重试仍然失败", retryError?.message ?? retryError);
      return null;
    }
  }
}

async function ungroupSafe(api, tabIds) {
  try {
    await api.tabs.ungroup(tabIds);
  } catch {
    for (const id of tabIds) {
      try {
        await api.tabs.ungroup([id]);
      } catch {
        /* 标签已关闭或本来就不在分组里 */
      }
    }
  }
}

/**
 * @returns {{affected:number, createdGroups:number[], undo:object|null}}
 */
export async function applyPlan(api, windowId, plan, originGroups) {
  const ids = new Set();
  for (const create of plan.creates ?? []) for (const id of create.tabIds) ids.add(id);
  for (const join of plan.joins ?? []) for (const id of join.tabIds) ids.add(id);

  for (const update of plan.updates ?? []) {
    try {
      await api.tabGroups.update(update.groupId, { color: update.color });
    } catch {
      /* 分组可能已被删除 */
    }
  }

  if (!ids.size) return { affected: 0, createdGroups: [], undo: null };

  const targetGroup = new Map();
  for (const join of plan.joins ?? []) {
    for (const id of join.tabIds) targetGroup.set(id, join.groupId);
  }

  const undo = { at: Date.now(), windowId, tabs: [], createdGroups: [] };
  const toUngroup = [];
  for (const id of ids) {
    const from = originGroups.get(id) ?? TAB_GROUP_ID_NONE;
    undo.tabs.push({ tabId: id, fromGroupId: from });
    const to = targetGroup.has(id) ? targetGroup.get(id) : null;
    if (from !== TAB_GROUP_ID_NONE && from !== to) toUngroup.push(id);
  }

  if (toUngroup.length) await ungroupSafe(api, toUngroup);

  for (const create of plan.creates ?? []) {
    const groupId = await groupSafe(api, create.tabIds, { windowId });
    if (groupId === null || groupId === undefined) continue;
    undo.createdGroups.push(groupId);
    try {
      await api.tabGroups.update(groupId, {
        title: create.title,
        color: create.color,
        collapsed: Boolean(create.collapse),
      });
    } catch {
      /* 分组创建后立刻被删除的情况 */
    }
  }

  for (const join of plan.joins ?? []) {
    await groupSafe(api, join.tabIds, { groupId: join.groupId });
  }

  return { affected: ids.size, createdGroups: undo.createdGroups, undo };
}

/**
 * 按给定顺序重排分组（Chrome 没有 group.move，只能移动标签页）。
 * 固定标签页始终在最前，分组排在固定标签之后。
 */
export async function reorderGroups(api, windowId, orderedGroupIds) {
  if (!orderedGroupIds || orderedGroupIds.length < 2) return 0;

  let tabs;
  try {
    tabs = await api.tabs.query({ windowId });
  } catch {
    return 0;
  }

  const pinnedCount = tabs.filter((tab) => tab.pinned).length;
  let order = tabs
    .filter((tab) => !tab.pinned)
    .sort((a, b) => a.index - b.index);

  let cursor = 0;
  let moved = 0;

  for (const groupId of orderedGroupIds) {
    const block = order.filter((tab) => tab.groupId === groupId);
    if (!block.length) continue;

    const currentPos = order.indexOf(block[0]);
    if (currentPos !== cursor) {
      try {
        await api.tabs.move(block.map((tab) => tab.id), {
          windowId,
          index: pinnedCount + cursor,
        });
        moved++;
      } catch {
        /* 标签被锁定/关闭时跳过 */
      }
      const rest = order.filter((tab) => tab.groupId !== groupId);
      rest.splice(cursor, 0, ...block);
      order = rest;
    }
    cursor += block.length;
  }

  return moved;
}
