/**
 * 规则编译与匹配。
 * 规则顺序即优先级：第一条命中的规则生效。
 */

function globToRegExp(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

/** 预编译规则，避免每次事件都重建正则。 */
export function compileRules(config) {
  return (config.rules ?? []).map((rule, index) => {
    const tests = [];
    for (const domain of rule.domains ?? []) {
      tests.push((host) => host === domain || host.endsWith(`.${domain}`));
    }
    for (const host of rule.exact ?? []) {
      tests.push((candidate) => candidate === host);
    }
    for (const pattern of rule.patterns ?? []) {
      let regex;
      try {
        regex = globToRegExp(pattern);
      } catch {
        continue;
      }
      tests.push((host) => regex.test(host));
    }
    if (rule.regex) {
      let regex;
      try {
        regex = new RegExp(rule.regex, "i");
      } catch {
        regex = null;
      }
      if (regex) tests.push((host) => regex.test(host));
    }
    return {
      index,
      title: rule.title,
      color: rule.color ?? null,
      collapse: rule.collapse,
      tests,
    };
  });
}

export function matchRule(compiledRules, host) {
  for (const rule of compiledRules) {
    for (const test of rule.tests) {
      if (test(host)) return rule;
    }
  }
  return null;
}

export function isExcluded(config, host) {
  for (const entry of config.exclude ?? []) {
    if (host === entry || host.endsWith(`.${entry}`)) return true;
  }
  return false;
}
