export const ONLINE_TIMEOUT_MS = 180_000;

export type PresenceProfile = {
  is_online?: boolean | null;
  last_seen_at?: string | null;
};

export function isRecentPresenceTimestamp(value?: string | null) {
  if (!value) return false;

  const timestamp = new Date(value).getTime();

  return Number.isFinite(timestamp) &&
    Date.now() - timestamp <= ONLINE_TIMEOUT_MS;
}

export function isOnlineProfile(profile?: PresenceProfile | null) {
  return Boolean(
    profile?.is_online &&
    isRecentPresenceTimestamp(profile.last_seen_at)
  );
}
