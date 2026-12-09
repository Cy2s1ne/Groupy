/**
 * 配置：默认值、JSONC 解析、校验与规范化、序列化、合并。
 * 这里不依赖 chrome API，方便直接用 Node 单测。
 */

export const COLORS = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];

export const COLOR_LABELS = {
  grey: "灰色",
  blue: "蓝色",
  red: "红色",
  yellow: "黄色",
  green: "绿色",
  pink: "粉色",
  purple: "紫色",
  cyan: "青色",
  orange: "橙色",
};

export const COLOR_HEX = {
  grey: "#9aa0a6",
  blue: "#1a73e8",
  red: "#d93025",
  yellow: "#f9ab00",
  green: "#1e8e3e",
  pink: "#d01884",
  purple: "#9334e6",
  cyan: "#007b83",
  orange: "#fa903e",
};

export const DEFAULT_CONFIG = {
  version: 1,
  options: {
    autoGroup: true,
    collapse: false,
    skipPinned: true,
    respectManualGroups: true,
    rulesOnly: false,
    minTabs: 1,
    groupOrder: "rule",
    colorMode: "hash",
    expandCollapseScope: "window",
  },
  exclude: ["localhost", "127.0.0.1", "::1"],
  extraSuffixes: [],
  rules: [],
};

export function cloneConfig(value) {
  return JSON.parse(JSON.stringify(value));
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * 解析 JSONC：支持 // 与 /* *\/ 注释、尾逗号、BOM。
 * 只在字符串外部处理注释，字符串里的 // 不会被误删。
 */
export function parseJsonc(text) {
  if (typeof text !== "string") throw new Error("配置内容为空");
  let source = text.replace(/^\uFEFF/, "");
  let stripped = "";
  let inString = false;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (inString) {
      stripped += char;
      if (char === "\\") {
        stripped += source[i + 1] ?? "";
        i++;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      stripped += char;
      continue;
    }
    if (char === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      stripped += "\n";
      continue;
    }
    if (char === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") stripped += "\n";
        i++;
      }
      i++;
      continue;
    }
    stripped += char;
  }

  let result = "";
  inString = false;
  for (let i = 0; i < stripped.length; i++) {
    const char = stripped[i];
    if (inString) {
      result += char;
      if (char === "\\") {
        result += stripped[i + 1] ?? "";
        i++;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === ",") {
      let j = i + 1;
      while (j < stripped.length && /\s/.test(stripped[j])) j++;
      if (stripped[j] === "}" || stripped[j] === "]") continue;
    }
    result += char;
  }

  try {
    return JSON.parse(result);
  } catch (error) {
    const match = /position (\d+)/i.exec(error.message);
    if (match) {
      const position = Number(match[1]);
      const before = result.slice(0, position);
      const line = before.split("\n").length;
      const column = position - before.lastIndexOf("\n");
      throw new Error(`配置文件第 ${line} 行第 ${column} 列附近有语法错误（检查引号、逗号和括号）`);
    }
    throw new Error(`配置文件语法错误：${error.message}`);
  }
}

function normalizeHost(value) {
  let host = String(value ?? "").trim().toLowerCase();
  if (!host) return "";
  if (host.includes("://")) {
    try {
      host = new URL(host).hostname;
    } catch {
      return "";
    }
  }
  host = host.split("/")[0].split("?")[0].split("#")[0];
  host = host.replace(/^\.+/, "").replace(/\.+$/, "");
  if (host.startsWith("*.")) host = host.slice(2);
  if (/[^\x00-\x7f]/.test(host)) {
    try {
      host = new URL(`http://${host}`).hostname;
    } catch {
      /* 保留原样，交给格式校验 */
    }
  }
  return host;
}

function isHostLike(host) {
  if (!host) return false;
  if (host.includes(":")) return /^[0-9a-f:.[\]]+$/i.test(host);
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(host);
}

function normalizeHostList(value, label, errors) {
  if (value === undefined || value === null) return [];
  let list = value;
  if (typeof list === "string") list = list.split(/[,，\s]+/);
  if (!Array.isArray(list)) {
    errors.push(`${label} 必须是字符串数组`);
    return [];
  }
  const out = [];
  for (const item of list) {
    const host = normalizeHost(item);
    if (!host) {
      if (String(item ?? "").trim()) errors.push(`${label} 中有无法识别的域名：「${item}」`);
      continue;
    }
    if (!isHostLike(host)) {
      errors.push(`${label} 中的域名格式不正确：「${item}」`);
      continue;
    }
    if (!out.includes(host)) out.push(host);
  }
  return out;
}

function normalizePatternList(value, label, errors) {
  if (value === undefined || value === null) return [];
  let list = value;
  if (typeof list === "string") list = list.split(/[,，\s]+/);
  if (!Array.isArray(list)) {
    errors.push(`${label} 必须是字符串数组`);
    return [];
  }
  const out = [];
  for (const item of list) {
    const raw = String(item ?? "").trim().toLowerCase();
    if (!raw) continue;
    if (!/^[a-z0-9.*?_\-[\]:]+$/.test(raw)) {
      errors.push(`${label} 中的通配符格式不正确：「${item}」`);
      continue;
    }
    if (!out.includes(raw)) out.push(raw);
  }
  return out;
}

function normalizeOptions(raw, errors) {
  const options = cloneConfig(DEFAULT_CONFIG.options);
  if (raw === undefined) return options;
  if (!isObject(raw)) {
    errors.push("options 必须是一个对象");
    return options;
  }

  for (const key of ["autoGroup", "collapse", "skipPinned", "respectManualGroups", "rulesOnly"]) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] === "boolean") options[key] = raw[key];
    else errors.push(`options.${key} 必须是 true 或 false`);
  }

  if (raw.minTabs !== undefined) {
    if (Number.isInteger(raw.minTabs) && raw.minTabs >= 1 && raw.minTabs <= 10) options.minTabs = raw.minTabs;
    else errors.push("options.minTabs 必须是 1–10 之间的整数");
  }

  if (raw.groupOrder !== undefined) {
    if (raw.groupOrder === "rule" || raw.groupOrder === "keep") options.groupOrder = raw.groupOrder;
    else errors.push('options.groupOrder 只能是 "rule" 或 "keep"');
  }

  if (raw.colorMode !== undefined) {
    if (raw.colorMode === "hash" || raw.colorMode === "order") options.colorMode = raw.colorMode;
    else errors.push('options.colorMode 只能是 "hash" 或 "order"');
  }

  if (raw.expandCollapseScope !== undefined) {
    if (raw.expandCollapseScope === "window" || raw.expandCollapseScope === "all") {
      options.expandCollapseScope = raw.expandCollapseScope;
    } else {
      errors.push('options.expandCollapseScope 只能是 "window" 或 "all"');
    }
  }

  return options;
}

function normalizeRules(raw, errors) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    errors.push("rules 必须是数组");
    return [];
  }
  if (raw.length > 500) errors.push("规则最多 500 条，超出的部分已忽略");

  const rules = [];
  const titles = new Set();

  raw.slice(0, 500).forEach((item, index) => {
    const where = `rules[${index}]`;
    if (!isObject(item)) {
      errors.push(`${where} 必须是对象`);
      return;
    }

    const domains = normalizeHostList(item.domains, `${where}.domains`, errors);
    const exact = normalizeHostList(item.exact, `${where}.exact`, errors);
    const patterns = normalizePatternList(item.patterns, `${where}.patterns`, errors);

    let regex;
    if (item.regex !== undefined && item.regex !== null && String(item.regex).trim() !== "") {
      regex = String(item.regex).trim();
      try {
        new RegExp(regex, "i");
      } catch {
        errors.push(`${where}.regex 不是合法的正则表达式`);
        regex = undefined;
      }
    }

    if (!domains.length && !exact.length && !patterns.length && !regex) {
      errors.push(`${where} 至少要有一个匹配条件（domains / exact / patterns / regex）`);
      return;
    }

    let title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) title = domains[0] ?? exact[0] ?? (patterns[0] ? patterns[0].replace(/^\*\./, "") : "");
    if (!title) title = `规则 ${index + 1}`;
    title = title.slice(0, 40);
    if (titles.has(title)) {
      errors.push(`${where} 的标题「${title}」与前面的规则重复`);
      return;
    }
    titles.add(title);

    let color;
    if (item.color !== undefined && item.color !== null && item.color !== "") {
      const candidate = String(item.color).toLowerCase();
      if (COLORS.includes(candidate)) color = candidate;
      else errors.push(`${where}.color 必须是 ${COLORS.join(" / ")} 之一`);
    }

    let collapse;
    if (item.collapse !== undefined) {
      if (typeof item.collapse === "boolean") collapse = item.collapse;
      else errors.push(`${where}.collapse 必须是 true 或 false`);
    }

    rules.push({ title, color, collapse, domains, exact, patterns, regex });
  });

  return rules;
}

/**
 * 把任意输入规范化为完整、可用的配置对象；同时收集所有问题。
 * 返回的 errors 非空时，调用方（导入流程）应拒绝写入。
 */
export function normalizeConfig(raw) {
  const errors = [];
  if (!isObject(raw)) {
    return { config: cloneConfig(DEFAULT_CONFIG), errors: ["配置必须是一个 JSON 对象"] };
  }

  if (raw.version !== undefined && raw.version !== 1) {
    errors.push(`不支持的配置版本：${raw.version}（当前只支持 version: 1）`);
  }

  const options = normalizeOptions(raw.options, errors);

  let exclude = normalizeHostList(raw.exclude, "exclude", errors);
  exclude = [...new Set(exclude)];

  let extraSuffixes = [];
  if (raw.extraSuffixes !== undefined && raw.extraSuffixes !== null) {
    if (!Array.isArray(raw.extraSuffixes)) {
      errors.push("extraSuffixes 必须是字符串数组");
    } else {
      for (const item of raw.extraSuffixes) {
        const suffix = String(item ?? "").toLowerCase().replace(/^\.+|\.+$/g, "");
        if (!suffix) continue;
        if (!/^[a-z0-9.-]+$/.test(suffix)) {
          errors.push(`extraSuffixes 中的后缀格式不正确：「${item}」`);
          continue;
        }
        if (!extraSuffixes.includes(suffix)) extraSuffixes.push(suffix);
      }
    }
  }

  const rules = normalizeRules(raw.rules, errors);

  const config = { version: 1, options, exclude, extraSuffixes, rules };
  return { config, errors };
}

/** 按固定字段顺序导出，便于阅读和版本管理。 */
export function serializeConfig(config) {
  const source = normalizeConfig(config).config;
  const out = {
    version: 1,
    options: { ...source.options },
    exclude: source.exclude,
    extraSuffixes: source.extraSuffixes,
    rules: source.rules.map((rule) => {
      const entry = { title: rule.title };
      if (rule.color) entry.color = rule.color;
      if (rule.collapse !== undefined) entry.collapse = rule.collapse;
      if (rule.domains.length) entry.domains = rule.domains;
      if (rule.exact.length) entry.exact = rule.exact;
      if (rule.patterns.length) entry.patterns = rule.patterns;
      if (rule.regex) entry.regex = rule.regex;
      return entry;
    }),
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** 合并：规则按标题去重后追加，排除列表与后缀取并集，options 保持现状。 */
export function mergeConfigs(current, incoming) {
  const titles = new Set(current.rules.map((rule) => rule.title));
  const merged = {
    ...cloneConfig(current),
    exclude: [...new Set([...current.exclude, ...incoming.exclude])],
    extraSuffixes: [...new Set([...current.extraSuffixes, ...incoming.extraSuffixes])],
    rules: [...current.rules, ...incoming.rules.filter((rule) => !titles.has(rule.title))],
  };
  return normalizeConfig(merged).config;
}
