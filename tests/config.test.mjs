import test from "node:test";
import assert from "node:assert/strict";
import {
  parseJsonc,
  normalizeConfig,
  serializeConfig,
  mergeConfigs,
  DEFAULT_CONFIG,
  COLORS,
} from "../src/config.js";

test("JSONC 支持注释与尾逗号", () => {
  const text = `{
    // 行注释
    "a": 1, /* 块注释 */
    "b": [1, 2, 3,],
  }`;
  assert.deepEqual(parseJsonc(text), { a: 1, b: [1, 2, 3] });
});

test("字符串中的 // 与 /* 不会被误删", () => {
  const text = '{ "url": "https://a.com//b", "note": "/* not comment */" }';
  assert.deepEqual(parseJsonc(text), { url: "https://a.com//b", note: "/* not comment */" });
});

test("JSONC 语法错误带行号", () => {
  assert.throws(
    () => parseJsonc('{\n  "a": 1\n  "b": 2\n}'),
    (error) => /第 3 行/.test(error.message),
  );
});

test("空配置补齐默认值", () => {
  const { config, errors } = normalizeConfig({});
  assert.deepEqual(errors, []);
  assert.equal(config.options.autoGroup, true);
  assert.equal(config.options.groupOrder, "rule");
  assert.equal(config.options.minTabs, 1);
  assert.deepEqual(config.rules, []);
});

test("规则缺省标题时取域名", () => {
  const { config, errors } = normalizeConfig({ rules: [{ domains: ["github.com"] }] });
  assert.deepEqual(errors, []);
  assert.equal(config.rules[0].title, "github.com");
  assert.equal(config.rules[0].color, undefined);
});

test("域名写法容错：协议、路径、通配前缀、大小写", () => {
  const { config } = normalizeConfig({ rules: [{ title: "X", domains: ["https://WWW.Example.com/path", "*.foo.io"] }] });
  assert.deepEqual(config.rules[0].domains, ["www.example.com", "foo.io"]);
});

test("非法颜色与重复标题会报错", () => {
  const { config, errors } = normalizeConfig({
    rules: [
      { title: "A", domains: ["a.com"], color: "chartreuse" },
      { title: "A", domains: ["b.com"] },
    ],
  });
  assert.equal(errors.length, 2);
  assert.match(errors[0], /color/);
  assert.match(errors[1], /重复/);
  assert.equal(config.rules.length, 1);
});

test("没有匹配条件的规则被拒绝", () => {
  const { config, errors } = normalizeConfig({ rules: [{ title: "空", domains: [] }] });
  assert.equal(config.rules.length, 0);
  assert.match(errors[0], /匹配条件/);
});

test("白名单选项 rulesOnly 校验与默认值", () => {
  const enabled = normalizeConfig({ options: { rulesOnly: true } });
  assert.deepEqual(enabled.errors, []);
  assert.equal(enabled.config.options.rulesOnly, true);

  const fallback = normalizeConfig({});
  assert.equal(fallback.config.options.rulesOnly, false);

  const invalid = normalizeConfig({ options: { rulesOnly: "yes" } });
  assert.ok(invalid.errors.some((item) => item.includes("rulesOnly")));
  assert.equal(invalid.config.options.rulesOnly, false);
});

test("非法正则与非法选项会报错", () => {
  const { errors } = normalizeConfig({
    options: { autoGroup: "yes", minTabs: 0, groupOrder: "random" },
    rules: [{ title: "R", regex: "(" }],
  });
  assert.ok(errors.some((item) => item.includes("autoGroup")));
  assert.ok(errors.some((item) => item.includes("minTabs")));
  assert.ok(errors.some((item) => item.includes("groupOrder")));
  assert.ok(errors.some((item) => item.includes("regex")));
});

test("不支持的版本号会报错", () => {
  const { errors } = normalizeConfig({ version: 2 });
  assert.match(errors[0], /版本/);
});

test("序列化后再解析保持一致", () => {
  const { config } = normalizeConfig({
    options: { autoGroup: false },
    exclude: ["example.com"],
    rules: [
      { title: "GitHub", color: "grey", domains: ["github.com"] },
      { title: "AI", color: "purple", domains: ["chatgpt.com"], collapse: true },
    ],
  });
  const text = serializeConfig(config);
  const roundTrip = normalizeConfig(parseJsonc(text)).config;
  assert.deepEqual(roundTrip, config);
  assert.equal(config.options.autoGroup, false);
  assert.ok(COLORS.includes(config.rules[1].color));
});

test("合并配置按标题去重、选项保持不变", () => {
  const current = normalizeConfig({
    options: { autoGroup: false },
    exclude: ["a.com"],
    rules: [{ title: "GitHub", domains: ["github.com"] }],
  }).config;
  const incoming = normalizeConfig({
    options: { autoGroup: true },
    exclude: ["b.com"],
    rules: [
      { title: "GitHub", domains: ["github.com"] },
      { title: "AI", domains: ["claude.ai"] },
    ],
  }).config;

  const merged = mergeConfigs(current, incoming);
  assert.equal(merged.options.autoGroup, false);
  assert.deepEqual(merged.exclude.sort(), ["a.com", "b.com"]);
  assert.deepEqual(merged.rules.map((rule) => rule.title), ["GitHub", "AI"]);
});

test("默认配置自身是合法的", () => {
  const { config, errors } = normalizeConfig(DEFAULT_CONFIG);
  assert.deepEqual(errors, []);
  assert.deepEqual(config, DEFAULT_CONFIG);
});
