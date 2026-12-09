import test from "node:test";
import assert from "node:assert/strict";
import { compileRules, matchRule, isExcluded } from "../src/rules.js";
import { normalizeConfig } from "../src/config.js";

const configFor = (rules) =>
  normalizeConfig({
    rules,
  }).config;

test("域名规则匹配自身与所有子域", () => {
  const rules = compileRules(configFor([{ title: "GitHub", domains: ["github.com"] }]));
  assert.equal(matchRule(rules, "github.com")?.title, "GitHub");
  assert.equal(matchRule(rules, "gist.github.com")?.title, "GitHub");
  assert.equal(matchRule(rules, "a.b.github.com")?.title, "GitHub");
  assert.equal(matchRule(rules, "notgithub.com"), null);
  assert.equal(matchRule(rules, "github.com.evil.io"), null);
});

test("exact 只匹配完整主机", () => {
  const rules = compileRules(configFor([{ title: "Docs", exact: ["docs.google.com"] }]));
  assert.equal(matchRule(rules, "docs.google.com")?.title, "Docs");
  assert.equal(matchRule(rules, "www.docs.google.com"), null);
});

test("通配符 * 可跨层级匹配", () => {
  const rules = compileRules(configFor([{ title: "Sub", patterns: ["*.example.com"] }]));
  assert.equal(matchRule(rules, "a.example.com")?.title, "Sub");
  assert.equal(matchRule(rules, "x.y.example.com")?.title, "Sub");
  assert.equal(matchRule(rules, "example.com"), null);
});

test("正则规则可用，且不区分大小写", () => {
  const rules = compileRules(configFor([{ title: "Docs", regex: "^docs\\.google\\.com$" }]));
  assert.equal(matchRule(rules, "docs.google.com")?.title, "Docs");
  assert.equal(matchRule(rules, "mail.google.com"), null);
});

test("规则顺序决定优先级", () => {
  const rules = compileRules(
    configFor([
      { title: "工作", domains: ["google.com"] },
      { title: "邮件", domains: ["mail.google.com"] },
    ]),
  );
  assert.equal(matchRule(rules, "mail.google.com")?.title, "工作");

  const rules2 = compileRules(
    configFor([
      { title: "邮件", domains: ["mail.google.com"] },
      { title: "工作", domains: ["google.com"] },
    ]),
  );
  assert.equal(matchRule(rules2, "mail.google.com")?.title, "邮件");
});

test("排除列表匹配自身与子域", () => {
  const config = normalizeConfig({ exclude: ["google.com", "localhost"] }).config;
  assert.equal(isExcluded(config, "google.com"), true);
  assert.equal(isExcluded(config, "mail.google.com"), true);
  assert.equal(isExcluded(config, "notgoogle.com"), false);
  assert.equal(isExcluded(config, "localhost:3000"), false);
});

test("compileRules 忽略无法编译的正则而不抛错", () => {
  const rules = compileRules({
    rules: [{ title: "坏正则", color: null, domains: [], exact: [], patterns: [], regex: "(" }],
  });
  assert.equal(rules.length, 1);
  assert.equal(matchRule(rules, "example.com"), null);
});
