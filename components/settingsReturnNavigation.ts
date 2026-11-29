export const allowedReturnMenus = new Set([
  "main",
  "settings",
  "settingsAccount",
  "settingsPrivacy",
  "settingsHelp",
  "ads",
]);

export function isReturnPage(path: string): boolean {
  return (
    /^\/settings(?:\/[a-z0-9-]+){0,2}\/?$/.test(path) ||
    /^\/friends(?:\/requests)?\/?$/.test(path) ||
    /^\/profile\/[a-zA-Z0-9_-]+(?:\/(?:friends|followers|following))?\/?$/.test(path)
  );
}

export function safeReturnHref(
  value: string | null,
  depth = 0
): string | null {
  if (
    !value ||
    value.length > 4000 ||
    depth > 6 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) return null;

  try {
    const url = new URL(value, "https://parapost.invalid");

    if (
      url.origin !== "https://parapost.invalid" ||
      !isReturnPage(url.pathname)
    ) return null;

    const params = new URLSearchParams();

    if (url.pathname === "/settings/help-support") {
      const topic = url.searchParams.get("topic");

      if (
        topic &&
        ["account", "privacy_safety", "report_problem",
         "data_delete_account", "payments", "bug_report",
         "legal_policy", "other"].includes(topic)
      ) {
        params.set("topic", topic);
      }
    }

    const menu = url.searchParams.get("returnMenu");

    if (menu && allowedReturnMenus.has(menu)) {
      params.set("returnMenu", menu);
    }

    const parent = safeReturnHref(
      url.searchParams.get("returnTo"),
      depth + 1
    );

    if (parent) params.set("returnTo", parent);

    const query = params.toString();
    return url.pathname + (query ? `?${query}` : "");
  } catch {
    return null;
  }
}
