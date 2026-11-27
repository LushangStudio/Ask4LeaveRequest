import { t, formatLocale, locale } from "./i18n.js";
export const statuses = {
  pending: t("待审批"),
  approved: t("已通过"),
  rejected: t("已驳回"),
  withdrawn: t("学生已撤回"),
  revoked: t("辅导员已撤回"),
};
export function firstTitle(row) {
  return row.items?.length
    ? row.items[0].title + (row.items.length > 1 ? t("等") : "")
    : t("起止日期请假（历史记录）");
}
export function itemDate(value) {
  const [year, month, day] = value.split("-");
  if (locale === "en") return `${year}-${month}-${day}`;
  return t("{p0}年{p1}月{p2}日", {
    p0: year,
    p1: Number(month),
    p2: Number(day),
  });
}
export function firstTime(row) {
  const item = row.items?.[0];
  return item
    ? `${itemDate(item.day)}${locale === "en" ? " · " : ""}${item.time}${row.items.length > 1 ? t("等") : ""}`
    : t("{p0} 至 {p1}", { p0: row.starts, p1: row.ends });
}
export function latestOpinion(row) {
  return row.withdrawal &&
    (!row.approval || !row.withdrawal.at || row.withdrawal.at > row.approval.at)
    ? row.withdrawal.reason || t("未填写撤回原因")
    : row.approval
      ? row.approval.opinion ||
        (row.approval.outcome === "approved" ? t("同意") : t("未填写"))
      : "—";
}
export function timestamp(value) {
  return value
    ? new Date(value).toLocaleString(formatLocale, {
        timeZone: "Asia/Shanghai",
        hour12: false,
      })
    : "—";
}

export function firstDate(row) {
  const item = row.items?.[0];
  return item
    ? `${itemDate(item.day)}${row.items.length > 1 ? t("等") : ""}`
    : itemDate(row.starts) + (row.starts !== row.ends ? t("等") : "");
}
