"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { supabase } from "@/lib/supabase";
import {
  isOnlineProfile,
  type PresenceProfile,
} from "@/lib/presence";

type Profile = PresenceProfile & {
  id?: string | null;
};

type Snapshot = {
  owner: string;
  rows: Map<string, PresenceProfile | null>;
  now: number;
};

type PresenceContextValue = {
  register: (ids: string[]) => () => void;
  snapshot: Snapshot;
  userId: string;
};

const PresenceContext =
  createContext<PresenceContextValue | null>(null);

const REFRESH_MS = 60_000;
const CHECK_MS = 15_000;
const BATCH_SIZE = 100;

export default function ParapostPresenceProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const registered = useRef(new Map<string, number>());
  const wakeRef = useRef<(() => void) | null>(null);

  const [snapshot, setSnapshot] = useState<Snapshot>({
    owner: "",
    rows: new Map(),
    now: 0,
  });

  const register = useCallback((ids: string[]) => {
    for (const id of ids) {
      registered.current.set(
        id,
        (registered.current.get(id) || 0) + 1
      );
    }

    wakeRef.current?.();

    return () => {
      for (const id of ids) {
        const count = registered.current.get(id) || 0;

        if (count <= 1) registered.current.delete(id);
        else registered.current.set(id, count - 1);
      }
    };
  }, []);

  useEffect(() => {
    const rows = new Map<string, PresenceProfile | null>();
    const lastRead = new Map<string, number>();

    let disposed = false;
    let inFlight = false;
    let scheduled: number | undefined;

    const controller = new AbortController();

    const publish = () => {
      if (disposed) return;

      setSnapshot({
        owner: userId,
        rows: new Map(rows),
        now: Date.now(),
      });
    };

    publish();

    if (!userId) return;

    const refresh = async () => {
      if (
        disposed ||
        document.visibilityState !== "visible"
      ) return;

      for (const id of rows.keys()) {
        if (!registered.current.has(id)) rows.delete(id);
      }

      for (const id of lastRead.keys()) {
        if (!registered.current.has(id)) lastRead.delete(id);
      }

      if (registered.current.size === 0) return;

      publish();

      if (inFlight || !navigator.onLine) return;

      const now = performance.now();

      const ids = [...registered.current.keys()].filter(
        id => now - (lastRead.get(id) ?? -Infinity) >= REFRESH_MS
      );

      if (!ids.length) return;

      inFlight = true;

      try {
        for (let i = 0; i < ids.length; i += BATCH_SIZE) {
          if (disposed || document.hidden) break;

          const batch = ids.slice(i, i + BATCH_SIZE);

          for (const id of batch) {
            lastRead.set(id, performance.now());
          }

          const { data, error } = await supabase
            .from("profiles")
            .select("id, is_online, last_seen_at")
            .in("id", batch)
            .abortSignal(controller.signal);

          if (disposed) return;

          if (error) continue;

          const returned = new Map(
            (data || []).map(row => [row.id, row])
          );

          for (const id of batch) {
            if (!registered.current.has(id)) continue;

            rows.set(id, returned.get(id) || null);
          }
        }
      } catch {
        // Existing timestamps expire naturally if refresh fails.
      } finally {
        inFlight = false;
        publish();
      }
    };

    const wake = () => {
      if (disposed || scheduled !== undefined) return;

      scheduled = window.setTimeout(() => {
        scheduled = undefined;
        void refresh();
      }, 150);
    };

    const onHeartbeat = (event: Event) => {
      const row = (event as CustomEvent).detail;

      if (
        disposed ||
        row?.id !== userId ||
        !registered.current.has(userId)
      ) return;

      rows.set(userId, row);
      lastRead.set(userId, performance.now());
      publish();
    };

    wakeRef.current = wake;

    const timer = window.setInterval(wake, CHECK_MS);

    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    window.addEventListener(
      "parapost-presence-updated",
      onHeartbeat
    );

    document.addEventListener("visibilitychange", wake);

    wake();

    return () => {
      disposed = true;
      controller.abort();
      wakeRef.current = null;

      window.clearInterval(timer);
      if (scheduled !== undefined) window.clearTimeout(scheduled);

      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
      window.removeEventListener(
        "parapost-presence-updated",
        onHeartbeat
      );

      document.removeEventListener("visibilitychange", wake);
    };
  }, [userId]);

  const value = useMemo(
    () => ({ register, snapshot, userId }),
    [register, snapshot, userId]
  );

  return (
    <PresenceContext.Provider value={value}>
      {children}
    </PresenceContext.Provider>
  );
}

export function usePresenceProfiles(
  profiles: readonly (Profile | null | undefined)[]
) {
  const context = useContext(PresenceContext);

  const key = [...new Set(
    profiles.map(profile => profile?.id).filter(Boolean)
  )].sort().join(",");

  const register = context?.register;

  useEffect(() => {
    if (!register || !key) return;

    return register(key.split(","));
  }, [register, key]);

  return useCallback((profile?: Profile | null) => {
    if (!context?.userId || !profile) return false;

    const { snapshot, userId } = context;

    if (
      snapshot.owner === userId &&
      profile.id &&
      snapshot.rows.has(profile.id)
    ) {
      return isOnlineProfile(snapshot.rows.get(profile.id));
    }

    return isOnlineProfile(profile);
  }, [context]);
}

export function usePresenceStatus(profile?: Profile | null) {
  return usePresenceProfiles([profile])(profile);
}

export function PresenceWhen({
  profile,
  children,
  fallback = null,
}: {
  profile?: Profile | null;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const online = usePresenceStatus(profile);
  return <>{online ? children : fallback}</>;
}
