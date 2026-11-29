"use client";

import { CSSProperties, useEffect, useMemo, useState } from "react";
import Link from "@/components/SettingsReturnLink";
import BackToPrevious from "@/components/BackToPrevious";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type ProfileListRow = {
  id: string;
  username: string | null;
  full_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  location?: string | null;
  is_online?: boolean | null;
  last_seen_at?: string | null;
};

type FollowerRelationRow = {
  follower_id: string | null;
  following_id: string | null;
};

function getInitial(name?: string | null, username?: string | null) {
  const value = name || username || "P";
  return value.charAt(0).toUpperCase();
}

function getDisplayName(profile?: ProfileListRow | null) {
  return profile?.full_name || profile?.username || "Parapost member";
}

function getUsername(profile?: ProfileListRow | null) {
  return profile?.username ? `@${profile.username}` : "@parapost";
}

function ProfileAvatar({ profile }: { profile: ProfileListRow }) {
  return (
    <div style={avatarShellStyle} aria-label={getDisplayName(profile)}>
      <div style={avatarCropStyle}>
        {profile.avatar_url ? (
          <span
            aria-hidden="true"
            style={{ ...avatarPhotoStyle, backgroundImage: `url(${profile.avatar_url})`, backgroundPosition: "center center", backgroundSize: "cover", backgroundRepeat: "no-repeat" }}
          />
        ) : (
          <span style={avatarFallbackStyle}>{getInitial(profile.full_name, profile.username)}</span>
        )}
      </div>
    </div>
  );
}

export default function ProfileFollowersPage() {
  const params = useParams();
  const router = useRouter();

  const profileId = useMemo(() => {
    const raw = params?.id;
    return typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] || "" : "";
  }, [params]);

  const [viewerId, setViewerId] = useState("");
  const [profile, setProfile] = useState<ProfileListRow | null>(null);
  const [followers, setFollowers] = useState<ProfileListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const isOwnProfile = Boolean(viewerId && profileId && viewerId === profileId);

  useEffect(() => {
    let active = true;

    async function loadFollowers() {
      if (!profileId) return;

      setLoading(true);
      setErrorMessage("");

      const { data: userData } = await supabase.auth.getUser();
      const nextViewerId = userData.user?.id || "";

      const [profileResult, followersResult] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, username, full_name, bio, avatar_url, location, is_online, last_seen_at")
          .eq("id", profileId)
          .maybeSingle(),
        supabase
          .from("followers")
          .select("follower_id, following_id")
          .eq("following_id", profileId),
      ]);

      if (!active) return;

      if (profileResult.error) {
        setErrorMessage(profileResult.error.message);
        setLoading(false);
        return;
      }

      if (followersResult.error) {
        setErrorMessage(followersResult.error.message);
        setLoading(false);
        return;
      }

      const relationRows = ((followersResult.data as FollowerRelationRow[]) || []).filter(Boolean);
      const followerIds = Array.from(
        new Set(relationRows.map((row) => row.follower_id).filter(Boolean) as string[])
      );

      let followerProfiles: ProfileListRow[] = [];

      if (followerIds.length > 0) {
        const { data: profilesData, error: profilesError } = await supabase
          .from("profiles")
          .select("id, username, full_name, bio, avatar_url, location, is_online, last_seen_at")
          .in("id", followerIds);

        if (!active) return;

        if (profilesError) {
          setErrorMessage(profilesError.message);
          setLoading(false);
          return;
        }

        const profileMap = new Map(((profilesData as ProfileListRow[]) || []).map((row) => [row.id, row]));
        followerProfiles = followerIds.map((id) => profileMap.get(id)).filter(Boolean) as ProfileListRow[];
      }

      setViewerId(nextViewerId);
      setProfile((profileResult.data as ProfileListRow | null) || null);
      setFollowers(followerProfiles);
      setLoading(false);
    }

    void loadFollowers();

    return () => {
      active = false;
    };
  }, [profileId]);

  const removeFollower = async (targetUserId: string) => {
    if (!viewerId || !profileId || viewerId !== profileId || !targetUserId) return;

    setSavingUserId(targetUserId);

    const { error } = await supabase
      .from("followers")
      .delete()
      .eq("follower_id", targetUserId)
      .eq("following_id", profileId);

    if (error) {
      alert(`Could not remove follower: ${error.message}`);
      setSavingUserId("");
      return;
    }

    setFollowers((current) => current.filter((item) => item.id !== targetUserId));
    setSavingUserId("");
  };

  return (
    <main className="parapost-modern-social-page" style={pageStyle}>
      <section className="parapost-modern-social-shell" style={shellStyle}>
        <div className="parapost-social-back">
          <BackToPrevious
            label="Back"
            fallbackHref={`/profile/${profileId}`}
          />
        </div>

        <div className="parapost-modern-social-heading" style={headerCardStyle}>
          <p style={eyebrowStyle}>Parapost Network</p>
          <h1 data-parapost-social-title="true" style={titleStyle}>Followers</h1>
          <p style={subtitleStyle}>
            People following {profile ? getDisplayName(profile) : "this profile"}.
          </p>
          <div className="followers-meta-links" style={metaRowStyle}>
            <Link href={`/profile/${profileId}`} style={smallLinkStyle}>View profile</Link>
            <Link href={`/profile/${profileId}/following`} style={smallLinkStyle}>Following</Link>
          </div>
        </div>

        <div className="parapost-modern-social-list" style={listCardStyle}>
          <div className="parapost-modern-social-list-header" style={listHeaderStyle}>
            <span>{followers.length} follower{followers.length === 1 ? "" : "s"}</span>
            {isOwnProfile ? <small style={helperTextStyle}>You can remove followers from this list.</small> : null}
          </div>

          {loading ? (
            <div style={emptyStyle}>Loading followers...</div>
          ) : errorMessage ? (
            <div style={errorStyle}>{errorMessage}</div>
          ) : followers.length === 0 ? (
            <div style={emptyStyle}>No followers yet.</div>
          ) : (
            <div style={rowsStyle}>
              {followers.map((item) => (
                <div key={item.id} style={rowStyle}>
                  <Link href={`/profile/${item.id}`} style={profileLinkStyle}>
                    <ProfileAvatar profile={item} />
                    <span style={{ minWidth: 0, overflow: "hidden" }}>
                      <strong style={nameStyle}>{getDisplayName(item)}</strong>
                      <small style={usernameStyle}>{getUsername(item)}</small>
                      {item.bio ? <small style={bioStyle}>{item.bio}</small> : null}
                    </span>
                  </Link>

                  {isOwnProfile ? (
                    <button
                      type="button"
                      onClick={() => removeFollower(item.id)}
                      disabled={savingUserId === item.id}
                      style={removeButtonStyle}
                    >
                      {savingUserId === item.id ? "Removing..." : "Remove"}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <style jsx global>{`
        .followers-back-mobile {
          display: none !important;
        }

        @media (max-width: 1024px) {
          .followers-back-desktop,
          .followers-meta-links {
            display: none !important;
          }

          .followers-back-mobile {
            display: inline-flex !important;
            align-items: center;
            gap: 6px;
            line-height: 1;
            text-decoration: none;
          }

          .followers-back-mobile > span {
            display: inline-flex;
            align-items: center;
            line-height: 1;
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

const backButtonStyle: CSSProperties = {
  alignItems: "center",
  display: "inline-flex",
  minHeight: 44,
  border: "1px solid rgba(255,255,255,0.10)",
  background: "rgba(255,255,255,0.06)",
  color: "#e5e7eb",
  borderRadius: 999,
  padding: "10px 14px",
  fontWeight: 850,
  cursor: "pointer",
  marginBottom: 14,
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

const metaRowStyle: CSSProperties = {
  display: "flex",
  gap: 10,
  flexWrap: "wrap",
  marginTop: 16,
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

const avatarPhotoStyle: CSSProperties = {
  display: "block",
  width: "100%",
  height: "100%",
  minWidth: "100%",
  minHeight: "100%",
  borderRadius: 999,
  backgroundSize: "cover",
  backgroundPosition: "center center",
  backgroundRepeat: "no-repeat",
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

const errorStyle: CSSProperties = {
  color: "#fecaca",
  background: "rgba(127,29,29,0.24)",
  border: "1px solid rgba(248,113,113,0.22)",
  borderRadius: 18,
  padding: 14,
  fontWeight: 750,
};
