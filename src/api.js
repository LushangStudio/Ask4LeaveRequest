import { t, locale, localizeError } from "./i18n.js";
import { readPdf } from "./pdf-transfer.js";
// Relative to the page so both / and the Home proxy's /leave/ work.
const apiBase = new URL(
  window.location.pathname.endsWith("/class-management/") ? "../api/" : "api/",
  window.location.href,
);

export function apiUrl(path) {
  return new URL(path, apiBase).href;
}

export async function pdfBlob(path, { signal, onProgress } = {}) {
  const response = await fetch(apiUrl(path), {
    signal,
    headers: { "Accept-Language": locale },
  });
  const blob = await readPdf(response, onProgress);
  return { blob, url: URL.createObjectURL(blob) };
}

export function documentUrl(id) {
  return new URL(`documents/${encodeURIComponent(id)}`, apiBase).href;
}

export async function api(
  path,
  body,
  method = body === undefined ? "GET" : "POST",
) {
  const response = await fetch(new URL(path, apiBase), {
    method,
    headers: {
      "Accept-Language": locale,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (
    response.ok &&
    /^(application\/zip|text\/csv)\b/.test(
      response.headers.get("content-type") || "",
    )
  )
    return response.blob();
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message =
      typeof detail === "string"
        ? localizeError(detail)
        : Array.isArray(detail)
          ? detail
              .map((item) =>
                localizeError(item.msg.replace(/^Value error,\s*/, "")),
              )
              .join("\n")
          : t("请求失败（{p0}），请稍后重试", { p0: response.status });
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}
