"use client";

import { usePresenceProfiles } from "@/components/ParapostPresenceProvider";

import { CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/components/SettingsReturnLink";
import BackToPrevious from "@/components/BackToPrevious";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type ProfilePreview = {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  is_online?: boolean | null;
  last_seen_at?: string | null;
};

type FriendRequestRow = {
  id: string;
  sender_id: string;
  receiver_id: string;
  status: string;
  created_at: string;
};

type FriendCard = {
  requestId: string;
  friendId: string;
  createdAt: string;
  profile: ProfilePreview | null;
};

export default function FriendsListPage() {
  const router = useRouter();

  const [currentUserId, setCurrentUserId] = useState("");
  const [friends, setFriends] = useState<FriendCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [processingFriendId, setProcessingFriendId] = useState<string | null>(null);
  const [onlineNow, setOnlineNow] = useState(() => Date.now());
  const friendIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    router.prefetch("/dashboard");
    router.prefetch("/friends/requests");
    router.prefetch("/messages");
    router.prefetch("/settings");
  }, [router]);

  const showStatus = useCallback((message: string) => {
    setStatusMessage(message);
    window.setTimeout(() => {
      setStatusMessage("");
    }, 2500);
  }, []);

  const fetchFriends = useCallback(async (userId: string, options?: { silent?: boolean }) => {
    if (!options?.silent) setLoading(true);

    const { data, error } = await supabase
      .from("friend_requests")
      .select("id, sender_id, receiver_id, status, created_at")
      .eq("status", "accepted")
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching accepted friends:", error.message);
      setFriends([]);
      setLoading(false);
      return;
    }

    const rows = (data || []) as FriendRequestRow[];

    const friendIds = [
      ...new Set(
        rows
          .map((row) => (row.sender_id === userId ? row.receiver_id : row.sender_id))
          .filter(Boolean)
      ),
    ];

    friendIdsRef.current = new Set(friendIds);

    let profilesMap: Record<string, ProfilePreview> = {};

    if (friendIds.length > 0) {
      const { data: profileRows, error: profileError } = await supabase
        .from("profiles")
        .select("id, username, full_name, avatar_url, is_online, last_seen_at")
        .in("id", friendIds);

      if (profileError) {
        console.error("Error fetching friend profiles:", profileError.message);
      } else {
        profilesMap = Object.fromEntries(
          ((profileRows || []) as ProfilePreview[]).map((profile) => [profile.id, profile])
        );
      }
    }

    const mapped: FriendCard[] = rows.map((row) => {
      const friendId = row.sender_id === userId ? row.receiver_id : row.sender_id;

      return {
        requestId: row.id,
        friendId,
        createdAt: row.created_at,
        profile: profilesMap[friendId] || null,
      };
    });

    setFriends(mapped);
    setLoading(false);
  }, []);

  useEffect(() => {
    const initialize = async () => {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();

      if (error || !user) {
        setCurrentUserId("");
        setFriends([]);
        setLoading(false);
        return;
      }

      setCurrentUserId(user.id);
      await fetchFriends(user.id);
    };

    void initialize();
  }, [fetchFriends]);

  const realtimeFriendIdsKey = useMemo(
    () =>
      friends
        .map((friend) => friend.friendId)
        .filter(Boolean)
        .sort()
        .join(","),
    [friends]
  );

  useEffect(() => {
    if (!currentUserId) return;

    const refreshRelationships = async () => {
      await fetchFriends(currentUserId, { silent: true });
    };

    const handleFriendProfileChange = (payload: any) => {
      const row =
        payload?.eventType === "DELETE"
          ? payload?.old || {}
          : payload?.new || {};

      const profileId = String(row.id || "");
      if (!profileId || !friendIdsRef.current.has(profileId)) return;

      if (payload?.eventType === "DELETE") {
        setFriends((current) =>
          current.map((friend) =>
            friend.friendId === profileId
              ? { ...friend, profile: null }
              : friend
          )
        );
        return;
      }

      setFriends((current) =>
        current.map((friend) => {
          if (friend.friendId !== profileId) return friend;

          return {
            ...friend,
            profile: {
              ...(friend.profile || {
                id: profileId,
                username: null,
                full_name: null,
                avatar_url: null,
              }),
              ...row,
              id: profileId,
            } as ProfilePreview,
          };
        })
      );
    };

    const profileFriendIds = realtimeFriendIdsKey
      ? realtimeFriendIdsKey.split(",")
      : [];

    let channel = supabase
      .channel(`friends-list-${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friend_requests",
          filter: `sender_id=eq.${currentUserId}`,
        },
        refreshRelationships
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friend_requests",
          filter: `receiver_id=eq.${currentUserId}`,
        },
        refreshRelationships
      );

    for (let index = 0; index < profileFriendIds.length; index += 100) {
      const friendIdChunk = profileFriendIds.slice(index, index + 100);

      channel = channel.on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=in.(${friendIdChunk.join(",")})`,
        },
        handleFriendProfileChange
      );
    }

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId, fetchFriends, realtimeFriendIdsKey]);

  useEffect(() => {
    const onlineTimer = window.setInterval(() => {
      setOnlineNow(Date.now());
    }, 30000);

    return () => {
      window.clearInterval(onlineTimer);
    };
  }, []);

  const filteredFriends = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    if (!query) return friends;

    return friends.filter((friend) => {
      const name = friend.profile?.full_name?.toLowerCase() || "";
      const username = friend.profile?.username?.toLowerCase() || "";
      return name.includes(query) || username.includes(query);
    });
  }, [friends, searchTerm]);

  const isFriendOnline = usePresenceProfiles(
    friends.map(friend => friend.profile)
  );

  const onlineCount = useMemo(() => {
    return friends.filter((friend) => isFriendOnline(friend.profile)).length;
  }, [friends, isFriendOnline]);

  const handleRemoveFriend = async (friend: FriendCard) => {
    const confirmRemove = window.confirm("Remove this friend?");
    if (!confirmRemove) return;

    setProcessingFriendId(friend.friendId);

    const { error } = await supabase
      .from("friend_requests")
      .delete()
      .eq("id", friend.requestId);

    if (error) {
      alert(`Remove friend error: ${error.message}`);
      setProcessingFriendId(null);
      return;
    }

    setFriends((prev) => prev.filter((item) => item.requestId !== friend.requestId));
    setProcessingFriendId(null);
    showStatus("Friend removed.");
  };

  const getInitial = (name?: string | null, username?: string | null) => {
    const value = name || username || "U";
    return value.charAt(0).toUpperCase();
  };

  const formatRelativeTime = (value?: string | null) => {
    if (!value) return "Recently";

    const timestamp = new Date(value).getTime();
    if (Number.isNaN(timestamp)) return "Recently";

    const seconds = Math.max(1, Math.floor((onlineNow - timestamp) / 1000));
    if (seconds < 60) return `${seconds}s ago`;

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;

    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks}w ago`;

    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;

    const years = Math.floor(days / 365);
    return `${years}y ago`;
  };

  return (
    <main
      className="parapost-modern-social-page parapost-modern-friends-page"
      style={pageStyle}
    >
      <section
        className="parapost-modern-social-shell"
        style={shellStyle}
      >
        <div className="parapost-social-back">
          <BackToPrevious label="Back" fallbackHref="/dashboard" />
        </div>

        <div
          className="parapost-modern-social-heading"
          style={headerCardStyle}
        >
          <p style={eyebrowStyle}>Parapost Network</p>
          <h1 data-parapost-social-title="true" style={titleStyle}>
            Friends
          </h1>
          <p style={subtitleStyle}>
            Your accepted connections across Parapost.
          </p>

          <div style={{ marginTop: 16 }}>
            <Link href="/friends/requests" style={smallLinkStyle}>
              View Friend Requests
            </Link>
          </div>
        </div>

        <div
          className="parapost-modern-social-list"
          style={listCardStyle}
        >
          <div
            className="parapost-modern-social-list-header"
            style={listHeaderStyle}
          >
            <span>
              {friends.length} friend{friends.length === 1 ? "" : "s"}
            </span>
            <small style={helperTextStyle}>
              You can remove friends from this list.
            </small>
          </div>

          {statusMessage ? (
            <div role="status" style={statusStyle}>
              {statusMessage}
            </div>
          ) : null}

          <input
            type="text"
            aria-label="Search friends"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search friends by name or username..."
            style={searchStyle}
          />

          <div style={statsStyle}>
            <div style={statStyle}>
              <span style={statLabelStyle}>Accepted Friends</span>
              <strong style={statNumberStyle}>{friends.length}</strong>
            </div>
            <div style={statStyle}>
              <span style={statLabelStyle}>Online Now</span>
              <strong style={{ ...statNumberStyle, color: "#86efac" }}>
                {onlineCount}
              </strong>
            </div>
            <div style={statStyle}>
              <span style={statLabelStyle}>Search Results</span>
              <strong style={statNumberStyle}>{filteredFriends.length}</strong>
            </div>
          </div>

          {loading ? (
            <div style={emptyStyle}>Loading friends...</div>
          ) : filteredFriends.length === 0 ? (
            <div style={emptyStyle}>
              {friends.length === 0
                ? "No friends yet."
                : "No matching friends."}
            </div>
          ) : (
            <div style={rowsStyle}>
              {filteredFriends.map((friend) => {
                const profile = friend.profile;
                const label =
                  profile?.full_name ||
                  profile?.username ||
                  "Unnamed User";
                const username = profile?.username || "no-username";
                const isBusy = processingFriendId === friend.friendId;
                const isOnline = isFriendOnline(profile);

                return (
                  <div key={friend.requestId} style={rowStyle}>
                    <Link
                      href={`/profile/${friend.friendId}`}
                      aria-label={`View profile of ${label}${isOnline ? ", online" : ""}`}
                      style={profileLinkStyle}
                    >
                      <span style={{ ...avatarShellStyle, position: "relative" }}>
                        <span style={avatarCropStyle}>
                          {profile?.avatar_url ? (
                            <Image
                              src={profile.avatar_url}
                              alt={label}
                              width={40}
                              height={40}
                              sizes="40px"
                              unoptimized
                              style={avatarImageStyle}
                            />
                          ) : (
                            <span style={avatarFallbackStyle}>
                              {getInitial(profile?.full_name, profile?.username)}
                            </span>
                          )}
                        </span>
                        {isOnline ? <span style={onlineDotStyle} /> : null}
                      </span>

                      <span style={{ minWidth: 0, overflow: "hidden" }}>
                        <strong style={nameStyle}>{label}</strong>
                        <small style={usernameStyle}>@{username}</small>
                        <small style={bioStyle}>
                          Friends since {formatRelativeTime(friend.createdAt)}
                        </small>
                      </span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => handleRemoveFriend(friend)}
                      disabled={isBusy}
                      style={{
                        ...removeButtonStyle,
                        opacity: isBusy ? 0.65 : 1,
                        cursor: isBusy ? "not-allowed" : "pointer",
                      }}
                    >
                      {isBusy ? "Removing..." : "Remove"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <style jsx global>{`
        html:has(.parapost-modern-friends-page),
        body:has(.parapost-modern-friends-page) {
          height: auto !important;
          min-height: 100% !important;
          overflow-x: hidden !important;
          overflow-y: auto !important;
          scroll-behavior: auto !important;
        }

        .parapost-modern-friends-page {
          box-sizing: border-box;
          width: 100%;
          min-height: 100dvh;
          height: auto !important;
          overflow-y: visible !important;
          touch-action: pan-y pinch-zoom;
        }

        .parapost-modern-friends-page input::placeholder {
          color: #9ca3af;
        }

        .parapost-modern-friends-page input:focus-visible {
          outline: 2px solid var(--parapost-accent-2);
          outline-offset: 2px;
        }
      `}</style>
    </main>
  );
}

const pageStyle: CSSProperties = {
  overflowWrap: "anywhere",
  padding: "24px 14px calc(96px + env(safe-area-inset-bottom))",
  minHeight: "100dvh",
  background: "radial-gradient(circle at top left, var(--parapost-accent-strong-glow), transparent 34%), #07090d",
  color: "#fff",
};

const shellStyle: CSSProperties = {
  width: "100%",
  maxWidth: 920,
  margin: "0 auto",
};

const headerCardStyle: CSSProperties = {
  border: "1px solid rgba(255,255,255,0.10)",
  background: "linear-gradient(135deg, rgba(20,14,38,0.96), rgba(7,9,13,0.98))",
  borderRadius: 26,
  padding: "22px",
  boxShadow: "0 24px 70px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.08)",
};

const eyebrowStyle: CSSProperties = {
  margin: 0,
  color: "var(--parapost-accent-2)",
  textTransform: "uppercase",
  letterSpacing: "0.22em",
  fontSize: 12,
  fontWeight: 950,
};

const titleStyle: CSSProperties = {
  margin: "8px 0 0",
  fontSize: "clamp(22px, 2.5vw, 32px)",
  letterSpacing: "-0.06em",
  lineHeight: 1,
  fontWeight: 950,
};

const subtitleStyle: CSSProperties = {
  margin: "12px 0 0",
  color: "#cbd5e1",
  fontSize: 15,
  lineHeight: 1.6,
  fontWeight: 650,
};

const smallLinkStyle: CSSProperties = {
  alignItems: "center",
  display: "inline-flex",
  minHeight: 44,
  color: "#fff",
  textDecoration: "none",
  border: "1px solid rgba(255,255,255,0.12)",
  background: "rgba(255,255,255,0.06)",
  borderRadius: 999,
  padding: "9px 12px",
  fontSize: 13,
  fontWeight: 850,
};

const listCardStyle: CSSProperties = {
  marginTop: 16,
  border: "1px solid rgba(255,255,255,0.10)",
  background: "rgba(10,12,18,0.92)",
  borderRadius: 26,
  padding: 14,
};

const listHeaderStyle: CSSProperties = {
  flexWrap: "wrap",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  padding: "8px 8px 14px",
  color: "#f8fafc",
  fontWeight: 950,
};

const helperTextStyle: CSSProperties = {
  color: "#9ca3af",
  fontSize: 12,
  fontWeight: 700,
};

const rowsStyle: CSSProperties = {
  display: "grid",
  gap: 10,
};

const rowStyle: CSSProperties = {
  flexWrap: "wrap",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  minWidth: 0,
  minHeight: 66,
  overflow: "visible",
  border: "1px solid rgba(255,255,255,0.08)",
  background: "rgba(255,255,255,0.045)",
  borderRadius: 20,
  padding: "10px 12px",
};

const profileLinkStyle: CSSProperties = {
  flex: "1 1 160px",
  display: "flex",
  alignItems: "center",
  gap: 12,
  minWidth: 0,
  overflow: "hidden",
  color: "#fff",
  textDecoration: "none",
};

const avatarShellStyle: CSSProperties = {
  width: 46,
  height: 46,
  minWidth: 46,
  maxWidth: 46,
  flex: "0 0 46px",
  alignSelf: "center",
  borderRadius: 999,
  display: "grid",
  placeItems: "center",
  overflow: "visible",
  boxSizing: "border-box",
  background: "linear-gradient(135deg, var(--parapost-accent-1), var(--parapost-accent-2))",
  boxShadow: "0 0 12px var(--parapost-accent-glow)",
  lineHeight: 0,
};

const avatarCropStyle: CSSProperties = {
  width: 40,
  height: 40,
  minWidth: 40,
  maxWidth: 40,
  minHeight: 40,
  maxHeight: 40,
  borderRadius: 999,
  overflow: "hidden",
  display: "block",
  background: "#07090d",
  border: "2px solid #07090d",
  boxSizing: "border-box",
  flex: "0 0 40px",
  lineHeight: 0,
};

const avatarFallbackStyle: CSSProperties = {
  width: "100%",
  height: "100%",
  borderRadius: 999,
  display: "grid",
  placeItems: "center",
  background: "rgba(7,9,13,0.92)",
  color: "#fff",
  fontWeight: 950,
  fontSize: 14,
  lineHeight: 1,
};

const nameStyle: CSSProperties = {
  display: "block",
  color: "#fff",
  fontSize: 15,
  lineHeight: 1.2,
};

const usernameStyle: CSSProperties = {
  display: "block",
  color: "#9ca3af",
  marginTop: 3,
  fontSize: 12,
  fontWeight: 750,
};

const bioStyle: CSSProperties = {
  display: "block",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  color: "#cbd5e1",
  marginTop: 5,
  fontSize: 12,
  lineHeight: 1.35,
};

const removeButtonStyle: CSSProperties = {
  alignItems: "center",
  display: "inline-flex",
  minHeight: 44,
  flex: "0 0 auto",
  border: "1px solid rgba(248,113,113,0.30)",
  background: "rgba(127,29,29,0.28)",
  color: "#fecaca",
  borderRadius: 999,
  padding: "9px 12px",
  fontSize: 12,
  fontWeight: 900,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const emptyStyle: CSSProperties = {
  color: "#9ca3af",
  textAlign: "center",
  padding: "34px 14px",
  fontWeight: 750,
};

const avatarImageStyle: CSSProperties = {
  display: "block",
  flexShrink: 0,
  boxSizing: "border-box",
  width: "100%",
  height: "100%",
  minWidth: "100%",
  minHeight: "100%",
  objectFit: "cover",
  objectPosition: "center",
  borderRadius: "999px",
};

const onlineDotStyle: CSSProperties = {
  position: "absolute",
  bottom: "3px",
  right: "3px",
  width: "13px",
  height: "13px",
  borderRadius: "999px",
  background: "#22c55e",
  border: "2px solid #07090d",
  boxShadow: "0 0 10px rgba(34,197,94,0.75)",
  zIndex: 3,
};

const searchStyle: CSSProperties = {
  width: "100%",
  minWidth: 0,
  minHeight: 44,
  boxSizing: "border-box",
  borderRadius: 12,
  border: "1px solid rgba(255,255,255,0.12)",
  background: "rgba(255,255,255,0.045)",
  color: "#f9fafb",
  fontSize: 16,
  padding: "10px 12px",
  marginBottom: 12,
};

const statsStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 8,
  marginBottom: 14,
};

const statStyle: CSSProperties = {
  minWidth: 0,
  border: "1px solid rgba(255,255,255,0.10)",
  borderRadius: 12,
  background: "rgba(255,255,255,0.035)",
  padding: "10px",
};

const statLabelStyle: CSSProperties = {
  display: "block",
  fontSize: 11,
  color: "#9ca3af",
  fontWeight: 650,
  lineHeight: 1.4,
  marginBottom: 6,
  overflowWrap: "anywhere",
};

const statNumberStyle: CSSProperties = {
  display: "block",
  color: "#fff",
  fontSize: 22,
  fontWeight: 800,
  lineHeight: 1.2,
};

const statusStyle: CSSProperties = {
  marginBottom: 12,
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px solid rgba(34,197,94,0.24)",
  background: "rgba(34,197,94,0.08)",
  color: "#86efac",
  fontSize: 14,
};
