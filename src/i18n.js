import english from "./locales/en.js";

// Add a catalog here and extend resolveLocale when another language is supported.
export const catalogs = { zh: {}, en: english };
export function resolveLocale(languages = [], language = "") {
  const preferred =
    languages.find((value) => typeof value === "string" && value.trim()) ||
    language;
  return /^zh(?:[-_]|$)/i.test((preferred || "").trim()) ? "zh" : "en";
}
export const locale =
  typeof window === "undefined"
    ? "zh"
    : resolveLocale(navigator.languages || [], navigator.language);
export const formatLocale = locale === "zh" ? "zh-CN" : "en-GB";
export function translate(message, params = {}, language = locale) {
  const template = catalogs[language]?.[message] ?? message;
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.hasOwn(params, key) ? String(params[key]) : match,
  );
}
export function t(message, params) {
  return translate(message, params);
}

const errorPatterns = Object.keys(english)
  .filter((key) => /\{p\d+\}/.test(key))
  .map((key) => ({
    key,
    pattern: new RegExp(
      "^" +
        key
          .split(/(\{p\d+\})/)
          .map((part) =>
            /^\{p\d+\}$/.test(part)
              ? "(.+?)"
              : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          )
          .join("") +
        "$",
    ),
  }));

// Translate server diagnostics only. Names, reasons, opinions and directory data
// are user content and must never pass through this function.
export function localizeError(message) {
  if (locale === "zh" || typeof message !== "string") return message;
  if (Object.hasOwn(english, message)) return t(message);
  for (const { key, pattern } of errorPatterns) {
    const match = message.match(pattern);
    if (match) {
      const params = {};
      [...key.matchAll(/\{(p\d+)\}/g)].forEach((field, index) => {
        params[field[1]] = match[index + 1];
      });
      return t(key, params);
    }
  }
  return /[\u3400-\u9fff]/.test(message)
    ? t("服务器返回错误，请稍后重试或联系管理员。")
    : message;
}
export function initLocale() {
  document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  document.title = t("请假申请 · 路上工作室");
}
