"use client";

import { useEffect, type ReactNode } from "react";
import ParapostPresenceProvider from "@/components/ParapostPresenceProvider";
import { supabase } from "@/lib/supabase";
import { useGroupSession } from "@/lib/groups/useGroupSession";

const HEARTBEAT_MS = 60_000;
const RETRY_LIMIT_MS = 15_000;

export default function ParapostPresenceManager({ children }: { children: ReactNode }) {
  const { ready, userId } = useGroupSession();

  useEffect(() => {
    if (!ready || !userId) return;

    let disposed = false;
    let inFlight = false;
    let lastAttempt = -Infinity;
    let lastSuccess = -Infinity;
    const controller = new AbortController();

    const heartbeat = async () => {
      if (
        disposed ||
        inFlight ||
        !navigator.onLine ||
        document.visibilityState !== "visible"
      ) return;

      const now = performance.now();

      if (
        now - lastSuccess < HEARTBEAT_MS ||
        now - lastAttempt < RETRY_LIMIT_MS
      ) return;

      lastAttempt = now;
      inFlight = true;

      try {
        const { data, error } = await supabase
          .from("profiles")
          .update({
            is_online: true,
            last_seen_at: new Date().toISOString(),
          })
          .eq("id", userId)
          .select("id, is_online, last_seen_at")
          .abortSignal(controller.signal)
          .maybeSingle();

        if (disposed) return;

        if (error || !data) {
          console.warn("Presence update unsuccessful; will retry.");
          return;
        }

        lastSuccess = lastAttempt;

        window.dispatchEvent(
          new CustomEvent("parapost-presence-updated", {
            detail: data,
          })
        );
      } catch {
        if (!disposed) {
          console.warn("Presence connection interrupted; will retry.");
        }
      } finally {
        inFlight = false;
      }
    };

    const resume = () => void heartbeat();

    resume();

    const timer = window.setInterval(resume, RETRY_LIMIT_MS);

    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);

    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(timer);

      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [ready, userId]);

  return (
    <ParapostPresenceProvider userId={ready ? userId : ""}>
      {children}
    </ParapostPresenceProvider>
  );
}
