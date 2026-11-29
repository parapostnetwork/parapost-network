"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import {
  isReturnPage,
  safeReturnHref,
} from "@/components/settingsReturnNavigation";

type Props = ComponentProps<typeof Link>;

export default function SettingsReturnLink(props: Props) {
  const router = useRouter();

  return (
    <Link
      {...props}
      onNavigate={(event) => {
        if (props.onNavigate) {
          props.onNavigate(event);
          return;
        }

        if (typeof props.href !== "string" || props.replace) return;

        const current = new URL(window.location.href);
        const target = new URL(props.href, current);

        if (
          target.origin !== current.origin ||
          target.pathname === current.pathname ||
          !isReturnPage(target.pathname)
        ) return;

        const origin = safeReturnHref(
          current.pathname + current.search
        );

        if (!origin) return;

        target.searchParams.set("returnTo", origin);

        if (target.search.length > 4000) return;

        event.preventDefault();

        router.push(
          target.pathname + target.search + target.hash,
          { scroll: props.scroll ?? true }
        );
      }}
    />
  );
}
