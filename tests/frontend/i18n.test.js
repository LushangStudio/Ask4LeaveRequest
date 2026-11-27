import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parse, compileScript, compileTemplate } from "@vue/compiler-sfc";
import { parse as parseScript } from "@babel/parser";
import { catalogs, resolveLocale, translate } from "../../src/i18n.js";

test("Chinese language variants use Chinese, other primary languages use English", () => {
  for (const tag of ["zh", "zh-CN", "zh-TW", "zh-HK", "zh-MO", "zh-SG", "zh-Hans-CN", "zh-Hant", "ZH_tw"]) {
    assert.equal(resolveLocale([tag, "en"]), "zh", tag);
  }
  for (const tag of ["en", "en-US", "ja", "fr", "de", "ko", "zhang"]) {
    assert.equal(resolveLocale([tag, "zh-CN"]), "en", tag);
  }
  assert.equal(resolveLocale([], "zh-Hant-HK"), "zh");
  assert.equal(resolveLocale(), "en");
});

test("translations interpolate user content literally and allow a future catalog", () => {
  const name = '<img src=x> $& {p1}';
  assert.equal(translate("审批人：{p0} · {p1}", { p0: name, p1: "today" }, "en"), "Reviewed by " + name + " · today");
  assert.equal(translate("搜索", {}, "zh"), "搜索");
  catalogs.future = { "搜索": "Find" };
  try {
    assert.equal(translate("搜索", {}, "future"), "Find");
    assert.equal(translate("搜索", {}, "unknown"), "搜索");
  } finally { delete catalogs.future; }
});

test("each locale has the same interpolation fields", () => {
  const fields = value => [...value.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
  for (const [key, value] of Object.entries(catalogs.en)) {
    assert.ok(value.trim(), key);
    assert.deepEqual(fields(value), fields(key), key);
  }
});

test("all Vue pages compile and every static translation has an English entry", () => {
  const paths = [
    ...readdirSync("src").filter(f => f.endsWith(".vue")).map(f => "src/" + f),
    ...readdirSync("src/components").filter(f => f.endsWith(".vue")).map(f => "src/components/" + f),
  ];
  const check = source => {
    const ast = parseScript(source, { sourceType: "module" });
    function walk(node) {
      if (!node || typeof node !== "object") return;
      if (node.type === "CallExpression" && (node.callee?.name === "t" || node.callee?.property?.name === "t") && node.arguments[0]?.type === "StringLiteral") {
        assert.ok(Object.hasOwn(catalogs.en, node.arguments[0].value), node.arguments[0].value);
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === "object") walk(value);
      }
    }
    walk(ast);
  };
  for (const filename of paths) {
    const { descriptor, errors } = parse(readFileSync(filename, "utf8"));
    assert.deepEqual(errors, [], filename);
    const script = compileScript(descriptor, { id: filename });
    check(script.content);
    const template = compileTemplate({ source: descriptor.template.content, filename, id: filename, compilerOptions: { bindingMetadata: script.bindings } });
    assert.deepEqual(template.errors, [], filename);
    check(template.code);
  }
});

test("an English browser gets English labels, errors and dates", () => {
  const script = `
    globalThis.window = {};
    Object.defineProperty(globalThis, 'navigator', { value: { languages: ['en-US', 'zh-CN'], language: 'en-US' } });
    const { locale, t, localizeError, initLocale } = await import('./src/i18n.js');
    const { itemDate, statuses } = await import('./src/request-display.js');
    globalThis.document = { documentElement: {} };
    initLocale();
    console.log(JSON.stringify({
      locale, lang: document.documentElement.lang, title: document.title,
      label: t('新建请假申请'), status: statuses.pending,
      date: itemDate('2026-11-26'),
      error: localizeError('请先登录'),
      datedError: localizeError('请假结束日期不得超过当前日期后三个月（最晚 2026-12-01）'),
    }));
  `;
  const result = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" }));
  assert.equal(result.locale, "en");
  assert.equal(result.lang, "en");
  assert.equal(result.title, "Leave requests · Lushang Studio");
  assert.equal(result.label, "New leave application");
  assert.equal(result.status, "Pending");
  assert.equal(result.date, "2026-11-26");
  assert.equal(result.error, "Please sign in first.");
  assert.match(result.datedError, /latest 2026-12-01/);
  assert.doesNotMatch(JSON.stringify(result), /[\u3400-\u9fff]/);
});
