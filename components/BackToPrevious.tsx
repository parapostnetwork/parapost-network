"use client";

import { useRouter } from "next/navigation";
import { isReturnPage, safeReturnHref } from "@/components/settingsReturnNavigation";

export default function BackToPrevious({
  label = "Back",
  fallbackHref = "/settings",
  alwaysUseFallback = false,
}: {
  label?: string;
  fallbackHref?: string;
  alwaysUseFallback?: boolean;
}) {
  const router = useRouter();

  const cleanLabel = label.replace(/^[←‹<]\s*/, "").trim() || "Back";

  const handleBack = () => {
    if (isReturnPage(window.location.pathname)) {
      const parent = safeReturnHref(
        new URLSearchParams(window.location.search).get("returnTo")
      );

      if (
        parent &&
        new URL(parent, window.location.origin).pathname.replace(/\/$/, "") !==
          window.location.pathname.replace(/\/$/, "")
      ) {
        router.replace(parent);
        return;
      }
    }

    const returnMenu = new URLSearchParams(
      window.location.search
    ).get("returnMenu");

    const allowedMenus = new Set([
      "main",
      "settings",
      "settingsAccount",
      "settingsPrivacy",
      "settingsHelp",
      "ads",
    ]);

    if (returnMenu && allowedMenus.has(returnMenu)) {
      router.replace(
        `/dashboard?menu=${encodeURIComponent(returnMenu)}`
      );
      return;
    }

    if (alwaysUseFallback) {
      router.push(fallbackHref);
      return;
    }

    if (window.history.length > 1) {
      router.back();
      return;
    }

    router.push(fallbackHref);
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      className="inline-flex items-center gap-1.5 text-sm font-bold leading-none no-underline transition hover:text-white"
      style={{ color: "var(--parapost-accent-text)" }}
      aria-label={cleanLabel}
    >
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 items-center text-[1.15em] leading-none"
      >
        ←
      </span>

      <span className="inline-flex items-center leading-none">
        {cleanLabel}
      </span>
    </button>
  );
}