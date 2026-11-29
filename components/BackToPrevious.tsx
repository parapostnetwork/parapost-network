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
      className="parapost-centred-back inline-flex items-center gap-1.5 text-sm font-bold leading-none no-underline transition hover:text-white"
      style={{ color: "var(--parapost-accent-text)" }}
      aria-label={cleanLabel}
    >
      <svg aria-hidden="true" width="16" height="16"
        viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round"
        style={{ display: "block", flexShrink: 0 }}>
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>

      <span className="inline-flex items-center leading-none">
        {cleanLabel}
      </span>
    </button>
  );
}