import { DEFAULT_CONFIG, normalizeConfig, cloneConfig } from "./config.js";

const CONFIG_KEY = "config";
const BACKUP_KEY = "backup";
const SESSION_KEY = "lastAction";

export async function loadConfig() {
  try {
    const stored = await chrome.storage.local.get(CONFIG_KEY);
    const raw = stored?.[CONFIG_KEY];
    if (!raw) return cloneConfig(DEFAULT_CONFIG);
    return normalizeConfig(raw).config;
  } catch {
    return cloneConfig(DEFAULT_CONFIG);
  }
}

export async function saveConfig(config) {
  const normalized = normalizeConfig(config).config;
  await chrome.storage.local.set({ [CONFIG_KEY]: normalized, updatedAt: Date.now() });
  return normalized;
}

export async function ensureConfig() {
  try {
    const stored = await chrome.storage.local.get(CONFIG_KEY);
    if (!stored?.[CONFIG_KEY]) await saveConfig(DEFAULT_CONFIG);
  } catch {
    /* 存储不可用时静默降级 */
  }
}

export async function saveBackup(config) {
  try {
    await chrome.storage.local.set({
      [BACKUP_KEY]: { at: Date.now(), config: normalizeConfig(config).config },
    });
  } catch {
    /* 备份失败不影响导入 */
  }
}

export async function loadBackup() {
  try {
    const stored = await chrome.storage.local.get(BACKUP_KEY);
    return stored?.[BACKUP_KEY] ?? null;
  } catch {
    return null;
  }
}

export async function saveUndo(undo) {
  try {
    await chrome.storage.session.set({ [SESSION_KEY]: undo });
  } catch {
    /* session 存储不可用时放弃撤销数据 */
  }
}

export async function loadUndo() {
  try {
    const stored = await chrome.storage.session.get(SESSION_KEY);
    return stored?.[SESSION_KEY] ?? null;
  } catch {
    return null;
  }
}

export async function clearUndo() {
  try {
    await chrome.storage.session.remove(SESSION_KEY);
  } catch {
    /* ignore */
  }
}
