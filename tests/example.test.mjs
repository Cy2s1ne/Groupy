import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseJsonc, normalizeConfig } from "../src/config.js";

const examplePath = fileURLToPath(new URL("../examples/groupy.config.jsonc", import.meta.url));

test("示例配置文件可以直接解析并导入", () => {
  const text = readFileSync(examplePath, "utf8");
  const raw = parseJsonc(text);
  const { config, errors } = normalizeConfig(raw);
  assert.deepEqual(errors, []);
  assert.equal(config.rules[0].title, "GitHub");
  assert.equal(config.rules.length, 5);
});
