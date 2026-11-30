"use client";

import { PresenceWhen } from "@/components/ParapostPresenceProvider";


import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import Link from "@/components/SettingsReturnLink";
import BackToPrevious from "@/components/BackToPrevious";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import { acceptFriendRequest, declineFriendRequest } from "@/lib/friends";

type RequestProfile = {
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

type RequestCard = FriendRequestRow & {
  senderProfile: RequestProfile | null;
};

export default function FriendRequestsPage() {
  const [currentUserId, setCurrentUserId] = useState("");
  const [requests, setRequests] = useState<RequestCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [relativeTimeNow, setRelativeTimeNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRelativeTimeNow(Date.now());
    }, 60_000);

    return () => window.clearInterval(timer);
  }, []);

  const pendingCount = useMemo(
    () => requests.filter((request) => request.status === "pending").length,
    [requests]
  );

  const showStatus = useCallback((message: string) => {
    setStatusMessage(message);
    window.setTimeout(() => {
      setStatusMessage("");
    }, 2500);
  }, []);

  const fetchRequests = useCallback(async (userId: string) => {
    setLoading(true);

    const { data: requestRows, error: requestError } = await supabase
      .from("friend_requests")
      .select("id, sender_id, receiver_id, status, created_at")
      .eq("receiver_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (requestError) {
      console.error("Error fetching friend requests:", requestError.message);
      setRequests([]);
      setLoading(false);
      return;
    }

    const rows = (requestRows || []) as FriendRequestRow[];
    const senderIds = [...new Set(rows.map((row) => row.sender_id).filter(Boolean))];

    let profileMap: Record<string, RequestProfile> = {};

    if (senderIds.length > 0) {
      const { data: profileRows, error: profileError } = await supabase
        .from("profiles")
        .select("id, username, full_name, avatar_url, is_online, last_seen_at")
        .in("id", senderIds);

      if (profileError) {
        console.error("Error fetching sender profiles:", profileError.message);
      } else {
        profileMap = Object.fromEntries(
          ((profileRows || []) as RequestProfile[]).map((profile) => [profile.id, profile])
        );
      }
    }

    const mapped = rows.map((row) => ({
      ...row,
      senderProfile: profileMap[row.sender_id] || null,
    }));

    setRequests(mapped);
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
        setRequests([]);
        setLoading(false);
        return;
      }

      setCurrentUserId(user.id);
      await fetchRequests(user.id);
    };

    initialize();
  }, [fetchRequests]);

  useEffect(() => {
    if (!currentUserId) return;

    const channel = supabase
      .channel(`friend-requests-${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "friend_requests",
          filter: `receiver_id=eq.${currentUserId}`,
        },
        async () => {
          await fetchRequests(currentUserId);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId, fetchRequests]);

  const handleAccept = async (request: RequestCard) => {
    if (!currentUserId) return;
    setProcessingId(request.id);

    try {
      await acceptFriendRequest(supabase, currentUserId, request.sender_id);

      setRequests((prev) => prev.filter((item) => item.id !== request.id));
      showStatus("Friend request accepted.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to accept friend request.";
      alert(`Accept error: ${message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDecline = async (request: RequestCard) => {
    if (!currentUserId) return;
    setProcessingId(request.id);

    try {
      await declineFriendRequest(supabase, currentUserId, request.sender_id);

      setRequests((prev) => prev.filter((item) => item.id !== request.id));
      showStatus("Friend request declined.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to decline friend request.";
      alert(`Decline error: ${message}`);
    } finally {
      setProcessingId(null);
    }
  };

  const getInitial = (name?: string | null, username?: string | null) => {
    const value = name || username || "U";
    return value.charAt(0).toUpperCase();
  };

  const formatRelativeTime = (value?: string | null) => {
    if (!value) return "Just now";

    const timestamp = new Date(value).getTime();
    if (Number.isNaN(timestamp)) return "Just now";

    const seconds = Math.max(1, Math.floor((relativeTimeNow - timestamp) / 1000));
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
      className="parapost-modern-social-page parapost-modern-requests-page"
      style={pageStyle}
    >
      <section
        className="parapost-modern-social-shell"
        style={shellStyle}
      >
        <div className="parapost-social-back">
          <BackToPrevious label="Back" fallbackHref="/friends" />
        </div>

        <div
          className="parapost-modern-social-heading"
          style={headerCardStyle}
        >
          <p style={eyebrowStyle}>Parapost Network</p>
          <h1 data-parapost-social-title="true" style={titleStyle}>
            Friend Requests
          </h1>
          <p style={subtitleStyle}>
            Review incoming requests and grow your Parapost circle.
          </p>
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
              {pendingCount} pending request{pendingCount === 1 ? "" : "s"}
            </span>
            <small style={helperTextStyle}>
              Manage incoming friend requests.
            </small>
          </div>

          {statusMessage ? (
            <div role="status" style={statusStyle}>
              {statusMessage}
            </div>
          ) : null}

          {loading ? (
            <div style={emptyStyle}>Loading friend requests...</div>
          ) : requests.length === 0 ? (
            <div style={emptyStyle}>
              <strong style={{ display: "block", color: "#f9fafb", marginBottom: 8 }}>
                No pending requests
              </strong>
              <span style={{ color: "#9ca3af", lineHeight: 1.6 }}>
                When someone sends you a friend request, it will show up here.
              </span>
            </div>
          ) : (
            <div style={rowsStyle}>
              {requests.map((request) => {
                const sender = request.senderProfile;
                const label =
                  sender?.full_name ||
                  sender?.username ||
                  "Unnamed User";
                const username = sender?.username || "no-username";
                const isBusy = processingId === request.id;

                return (
                  <div key={request.id} style={rowStyle}>
                    <Link
                      href={`/profile/${request.sender_id}`}
                      style={profileLinkStyle}
                      aria-label={`View profile of ${label}`}
                    >
                      <span style={{ ...avatarShellStyle, position: "relative" }}>
                        <span style={avatarCropStyle}>
                          {sender?.avatar_url ? (
                            <Image
                              src={sender.avatar_url}
                              alt={label}
                              width={40}
                              height={40}
                              sizes="40px"
                              unoptimized
                              style={avatarImageStyle}
                            />
                          ) : (
                            <span style={avatarFallbackStyle}>
                              {getInitial(sender?.full_name, sender?.username)}
                            </span>
                          )}
                        </span>

                        <PresenceWhen profile={sender}>
                          <span style={onlineDotStyle} aria-label="Online" />
                        </PresenceWhen>
                      </span>

                      <span style={{ minWidth: 0, overflow: "hidden" }}>
                        <strong style={nameStyle}>{label}</strong>
                        <small style={usernameStyle}>@{username}</small>
                        <small style={bioStyle}>
                          Requested {formatRelativeTime(request.created_at)}
                        </small>
                      </span>
                    </Link>

                    <div className="modern-request-actions" style={actionsStyle}>
                      <button
                        type="button"
                        onClick={() => handleDecline(request)}
                        disabled={isBusy}
                        style={{
                          ...removeButtonStyle,
                          opacity: isBusy ? 0.65 : 1,
                        }}
                      >
                        {isBusy ? "Working..." : "Decline"}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAccept(request)}
                        disabled={isBusy}
                        style={{
                          ...acceptButtonStyle,
                          opacity: isBusy ? 0.65 : 1,
                        }}
                      >
                        {isBusy ? "Working..." : "Accept"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <style jsx global>{`
        html:has(.parapost-modern-requests-page),
        body:has(.parapost-modern-requests-page) {
          height: auto !important;
          min-height: 100% !important;
          overflow-x: hidden !important;
          overflow-y: auto !important;
        }

        .parapost-modern-requests-page {
          width: 100%;
          box-sizing: border-box;
          min-height: 100dvh;
          height: auto !important;
          overflow-y: visible !important;
          touch-action: pan-y pinch-zoom;
        }

        @media (max-width: 640px) {
          .parapost-modern-requests-page .modern-request-actions {
            width: 100%;
            display: grid !important;
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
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

const statusStyle: CSSProperties = {
  marginBottom: 12,
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px solid rgba(34,197,94,0.24)",
  background: "rgba(34,197,94,0.08)",
  color: "#86efac",
  fontSize: 14,
};

const actionsStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  flexWrap: "wrap",
};

const acceptButtonStyle: CSSProperties = {
  minHeight: 44,
  borderRadius: 999,
  padding: "10px 14px",
  border: "1px solid var(--parapost-accent-active-border)",
  background: "var(--parapost-accent-2)",
  color: "var(--parapost-accent-button-text, #ffffff)",
  fontWeight: 750,
  fontSize: 13,
  cursor: "pointer",
};
