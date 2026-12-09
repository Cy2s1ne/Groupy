/**
 * 极简 chrome 模拟：只实现分组执行层用到的 API。
 * 标签页以 index 排序，分组以 windowId 归属。
 */
export function createMockChrome({ tabs = [], groups = [] } = {}) {
  let nextGroupId = 1000;
  const state = {
    tabs: tabs.map((tab) => ({ pinned: false, groupId: -1, ...tab })),
    groups: groups.map((group) => ({ title: "", color: "grey", collapsed: false, ...group })),
  };

  const findTab = (id) => state.tabs.find((tab) => tab.id === id);
  const findGroup = (id) => state.groups.find((group) => group.id === id);

  const windowTabs = (windowId) =>
    state.tabs.filter((tab) => tab.windowId === windowId).sort((a, b) => a.index - b.index);

  const dropEmptyGroups = () => {
    state.groups = state.groups.filter((group) => state.tabs.some((tab) => tab.groupId === group.id));
  };

  const api = {
    tabs: {
      async query(query = {}) {
        let result = state.tabs.filter((tab) => {
          if (query.windowId !== undefined && tab.windowId !== query.windowId) return false;
          if (query.groupId !== undefined && tab.groupId !== query.groupId) return false;
          return true;
        });
        return result
          .slice()
          .sort((a, b) => a.index - b.index)
          .map((tab) => ({ ...tab }));
      },

      async get(id) {
        const tab = findTab(id);
        if (!tab) throw new Error(`no tab ${id}`);
        return { ...tab };
      },

      async group({ tabIds, groupId, createProperties }) {
        const list = tabIds.map((id) => {
          const tab = findTab(id);
          if (!tab) throw new Error(`no tab ${id}`);
          return tab;
        });
        if (new Set(list.map((tab) => tab.windowId)).size > 1) {
          throw new Error("tabs from different windows");
        }
        let target = groupId;
        if (target === undefined) {
          target = nextGroupId++;
          state.groups.push({
            id: target,
            windowId: createProperties.windowId,
            title: "",
            color: "grey",
            collapsed: false,
          });
        } else if (!findGroup(target)) {
          throw new Error(`no group ${target}`);
        }
        for (const tab of list) tab.groupId = target;
        return target;
      },

      async ungroup(tabIds) {
        for (const id of tabIds) {
          const tab = findTab(id);
          if (!tab) throw new Error(`no tab ${id}`);
          tab.groupId = -1;
        }
        dropEmptyGroups();
      },

      async move(tabIds, { windowId, index }) {
        const moving = new Set(tabIds);
        const current = windowTabs(windowId);
        const block = current.filter((tab) => moving.has(tab.id)).sort((a, b) => a.index - b.index);
        if (block.length !== moving.size) throw new Error("tab not found");
        const rest = current.filter((tab) => !moving.has(tab.id));
        const at = Math.max(0, Math.min(index, rest.length));
        rest.splice(at, 0, ...block);
        rest.forEach((tab, position) => {
          tab.index = position;
        });
      },
    },

    tabGroups: {
      async query({ windowId } = {}) {
        return state.groups
          .filter((group) => windowId === undefined || group.windowId === windowId)
          .map((group) => ({ ...group }));
      },

      async get(id) {
        const group = findGroup(id);
        if (!group) throw new Error(`no group ${id}`);
        return { ...group };
      },

      async update(id, props) {
        const group = findGroup(id);
        if (!group) throw new Error(`no group ${id}`);
        Object.assign(group, props);
        return { ...group };
      },
    },
  };

  return { api, state };
}
