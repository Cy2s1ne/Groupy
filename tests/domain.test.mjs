import test from "node:test";
import assert from "node:assert/strict";
import { hostFromUrl, registrableDomain, isIpAddress } from "../src/domain.js";

test("hostFromUrl 只接受 http(s)", () => {
  assert.equal(hostFromUrl("https://www.bilibili.com/video/BV1"), "www.bilibili.com");
  assert.equal(hostFromUrl("http://Example.COM:8080/x"), "example.com");
  assert.equal(hostFromUrl("chrome://newtab"), null);
  assert.equal(hostFromUrl("file:///Users/leo/a.html"), null);
  assert.equal(hostFromUrl("mailto:a@b.com"), null);
  assert.equal(hostFromUrl("not a url"), null);
  assert.equal(hostFromUrl(""), null);
  assert.equal(hostFromUrl("https://例子.中国/"), "xn--fsqu00a.xn--fiqs8s");
});

test("registrableDomain 处理二级域名", () => {
  assert.equal(registrableDomain("www.google.com"), "google.com");
  assert.equal(registrableDomain("a.b.bilibili.com"), "bilibili.com");
  assert.equal(registrableDomain("live.bilibili.com"), "bilibili.com");
  assert.equal(registrableDomain("WWW.Google.COM."), "google.com");
});

test("registrableDomain 处理多段公共后缀", () => {
  assert.equal(registrableDomain("foo.com.cn"), "foo.com.cn");
  assert.equal(registrableDomain("a.b.com.cn"), "b.com.cn");
  assert.equal(registrableDomain("x.co.uk"), "x.co.uk");
  assert.equal(registrableDomain("a.x.co.uk"), "x.co.uk");
  assert.equal(registrableDomain("docs.y.co.jp"), "y.co.jp");
  assert.equal(registrableDomain("foo.github.io"), "foo.github.io");
  assert.equal(registrableDomain("a.foo.github.io"), "foo.github.io");
});

test("registrableDomain 处理 IP、单标签与自定义后缀", () => {
  assert.equal(registrableDomain("127.0.0.1"), "127.0.0.1");
  assert.equal(registrableDomain("[::1]"), "[::1]");
  assert.equal(registrableDomain("intranet"), "intranet");
  assert.equal(registrableDomain("a.b.internal.corp", ["internal.corp"]), "b.internal.corp");
  assert.equal(isIpAddress("127.0.0.1"), true);
  assert.equal(isIpAddress("example.com"), false);
});

test("未知后缀回退最后两段", () => {
  assert.equal(registrableDomain("a.b.unknown-tld-xyz"), "b.unknown-tld-xyz");
});
