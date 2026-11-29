"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

import {
  createGroupChat,
  addGroupChatMembers,
  getGroupEligibleFriends,
} from "@/lib/parachat/group-client";

import {
  GROUP_PHOTO_ACCEPT,
  uploadGroupChatPhoto,
} from "@/lib/parachat/group-photo-client";

type Friend = {
  id: string;
  name: string;
  avatar_url?: string | null;
};

function FriendAvatar({
  friend,
  selected = false,
}: {
  friend: Friend;
  selected?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <span className={
      selected ? "pgc-avatar pgc-avatar-selected" : "pgc-avatar"
    }>
      {friend.avatar_url && !failed ? (
        <img
          src={friend.avatar_url}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : selected ? (
        friend.name.trim().charAt(0).toUpperCase()
      ) : (
        <svg width="22" height="22" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
        </svg>
      )}
    </span>
  );
}

export default function ParachatGroupCreate({
  conversationId,
  existingMemberIds = [],
  onAdded,
  disabled = false,
}: {
  conversationId?: string;
  existingMemberIds?: string[];
  onAdded?: () => void;
  disabled?: boolean;
}) {
  const router = useRouter();
  const adding = Boolean(conversationId);
  const minimum = adding ? 1 : 2;

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [createdId, setCreatedId] = useState("");

  useEffect(() => {
    if (!photo) {
      setPreview("");
      return;
    }

    const url = URL.createObjectURL(photo);
    setPreview(url);

    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    if (!open) return;

    let active = true;
    let generation = 0;
    let currentUser = "";
    let timer: ReturnType<typeof setTimeout>;

    setLoading(true);

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((_event, session) => {
        const nextUser = session?.user?.id || "";

        if (nextUser === currentUser && generation > 0) return;

        currentUser = nextUser;
        const request = ++generation;

        setFriends([]);
        setSelected([]);
        setError("");
        setLoading(Boolean(nextUser));
        clearTimeout(timer);

        if (!nextUser) return;

        timer = setTimeout(async () => {
          try {
            const rows = await getGroupEligibleFriends();

            if (active && request === generation) {
              setFriends(rows);
            }

            if (!adding) {
              const avatars = new Map<string, string | null>();

              for (let i = 0; i < rows.length; i += 100) {
                if (!active || request !== generation) return;

                const { data: profiles } = await supabase
                  .from("profiles")
                  .select("id,avatar_url")
                  .in("id", rows.slice(i, i + 100).map(f => f.id));

                for (const profile of profiles || []) {
                  avatars.set(profile.id, profile.avatar_url);
                }
              }

              if (active && request === generation) {
                setFriends(rows.map(friend => ({
                  ...friend,
                  avatar_url: avatars.get(friend.id) || null,
                })));
              }
            }
          } catch {
            if (active && request === generation) {
              setError("Unable to load friends.");
            }
          } finally {
            if (active && request === generation) {
              setLoading(false);
            }
          }
        }, 0);
      });

    return () => {
      active = false;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [open, adding]);

  const available = friends.filter(
    (friend) => !existingMemberIds.includes(friend.id)
  );

  const valid = selected.filter(
    (id) => available.some((friend) => friend.id === id)
  );

  async function submit() {
    if (
      disabled || loading || busyRef.current ||
      valid.length < minimum ||
      (!adding && !name.trim())
    ) return;

    busyRef.current = true;
    setBusy(true);
    setError("");

    try {
      if (conversationId) {
        await addGroupChatMembers(conversationId, valid);
        setSelected([]);
        setOpen(false);
        onAdded?.();
      } else {
        const { data: initial } = await supabase.auth.getSession();

        if (!initial.session || initial.session.user.is_anonymous) {
          throw new Error("Sign in to continue.");
        }

        const id = await createGroupChat(name, valid);

        const { data: current } = await supabase.auth.getSession();

        if (current.session?.user.id !== initial.session.user.id) {
          setOpen(false);
          return;
        }

        setCreatedId(id);

        if (photo) {
          try {
            await uploadGroupChatPhoto(id, photo);
          } catch {
            setError(
              "Your group was created and invitations were sent. " +
              "You can add your photo later in Group Settings."
            );
            return;
          }
        }

        setOpen(false);
        setCreatedId("");
        setPhoto(null);
        router.push(`/messages?group=${id}`, { scroll: false });
      }
    } catch {
      setError("Unable to complete this request. Check your friend selection.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const buttonStyle = {
    background: "transparent",
    border: 0,
    color: "#bc92ef",
    fontWeight: 700,
    fontSize: 13,
    padding: "8px 4px",
    cursor: "pointer",
  } as const;

  const inputStyle = {
    width: "100%",
    boxSizing: "border-box",
    background: "#15121c",
    border: "1px solid #41364f",
    borderRadius: 6,
    color: "#fff",
    padding: 8,
    fontSize: 16,
  } as const;

  function toggleFriend(id: string) {
    if (busy || disabled || createdId) return;

    setSelected(previous =>
      previous.includes(id)
        ? previous.filter(value => value !== id)
        : previous.length < 49
          ? [...previous, id]
          : previous
    );
  }

  function closeCreator() {
    if (busyRef.current) return;

    const groupId = createdId;

    setOpen(false);
    setName("");
    setSearch("");
    setSelected([]);
    setPhoto(null);
    setCreatedId("");
    setError("");

    if (groupId) {
      router.push(`/messages?group=${groupId}`, { scroll: false });
    }
  }

  if (!adding && open) {
    return (
      <section
        className="parachat-new-group-creator"
        aria-label="Create Group Chat"
        onKeyDown={event => {
          if (event.key === "Escape") closeCreator();
        }}
      >
        <style>{`
          .parachat-inbox:has(> .parachat-new-group-creator) {
            display: flex !important;
            flex-direction: column !important;
            overflow: hidden !important;
            min-width: 0 !important;
            padding: 0 !important;
          }

          .parachat-inbox:has(> .parachat-new-group-creator)
          > :not(.parachat-new-group-creator) {
            display: none !important;
          }

          .parachat-new-group-creator {
            display: flex;
            flex-direction: column;
            flex: 1;
            min-height: 0;
            min-width: 0;
            width: 100%;
            height: 100%;
            padding: 18px 16px 14px;
            box-sizing: border-box;
            background: #0b0f19;
            color: #fff;
            gap: 14px;
            overflow: hidden;
          }

          .parachat-new-group-creator * {
            box-sizing: border-box;
          }

          .pgc-header {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-shrink: 0;
            border-bottom: 1px solid #332d40;
            padding-bottom: 14px;
          }

          .pgc-header h2 {
            flex: 1;
            margin: 0;
            font-size: 20px;
            font-weight: 700;
            line-height: 1.2;
          }

          .pgc-icon-button {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: transparent;
            color: #bc92ef;
            border: 0;
            border-radius: 50%;
            width: 36px;
            height: 40px;
            flex-shrink: 0;
            font-size: 23px;
            cursor: pointer;
          }

          .pgc-fields {
            display: flex;
            flex-direction: column;
            gap: 12px;
            flex-shrink: 0;
          }

          .pgc-photo-area {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 7px;
            padding: 4px 0;
            color: #b5afc3;
            font-size: 12px;
          }

          .pgc-photo {
            display: grid;
            place-items: center;
            width: 76px;
            height: 76px;
            border-radius: 50%;
            border: 1px solid #9451df;
            background: #261c38;
            color: #bc92ef;
            overflow: hidden;
            cursor: pointer;
            padding: 0;
          }

          .pgc-photo img,
          .pgc-avatar img {
            width: 100%;
            height: 100%;
            display: block;
            object-fit: cover;
          }

          .pgc-input,
          .pgc-search {
            width: 100%;
            min-width: 0;
            min-height: 46px;
            background: #191923;
            border: 1px solid #453651;
            border-radius: 13px;
            color: #fff;
            padding: 11px 13px;
            font-size: 16px;
            outline: none;
          }

          .pgc-input:focus,
          .pgc-search:focus-within {
            border-color: #bc92ef;
          }

          .pgc-input::placeholder,
          .pgc-search input::placeholder {
            color: #9892a4;
          }

          .pgc-selected-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 14px;
            gap: 8px;
          }

          .pgc-selected-count {
            color: #bc92ef;
            font-size: 12px;
            white-space: nowrap;
          }

          .pgc-selected-list {
            display: flex;
            align-items: flex-start;
            gap: 12px;
            overflow-x: auto;
            min-width: 0;
            padding: 2px 0 5px;
            scrollbar-width: thin;
          }

          .pgc-selected-person {
            display: flex;
            flex-direction: column;
            align-items: center;
            flex: 0 0 58px;
            gap: 4px;
            width: 58px;
            background: transparent;
            border: 0;
            padding: 0;
            color: #fff;
            cursor: pointer;
            font-size: 12px;
          }

          .pgc-selected-person-name {
            width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          .pgc-remove {
            color: #bc92ef;
            font-size: 19px;
            line-height: 24px;
          }

          .pgc-avatar {
            width: 42px;
            height: 42px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            border-radius: 50%;
            background: #292332;
            color: #c3abd9;
            overflow: hidden;
          }

          .pgc-avatar-selected {
            width: 48px;
            height: 48px;
            background: #44246b;
            color: #fff;
            font-weight: 700;
            font-size: 17px;
          }

          .pgc-search {
            display: flex;
            align-items: center;
            gap: 9px;
            border-color: transparent;
          }

          .pgc-search input {
            width: 100%;
            min-width: 0;
            padding: 0;
            background: transparent;
            border: 0;
            outline: none;
            color: #fff;
            font-size: 16px;
          }

          .pgc-friends {
            flex: 1 1 0;
            min-height: 0;
            overflow-y: auto;
            overscroll-behavior: contain;
            scrollbar-width: thin;
            scrollbar-color: #63448a transparent;
          }

          .pgc-friend-row {
            display: flex;
            align-items: center;
            width: 100%;
            min-height: 58px;
            padding: 7px 2px;
            gap: 12px;
            color: #fff;
            background: transparent;
            border: 0;
            border-radius: 9px;
            text-align: left;
            cursor: pointer;
          }

          .pgc-friend-row:hover {
            background: #1c1929;
          }

          .pgc-friend-name {
            flex: 1;
            min-width: 0;
            font-size: 14px;
            overflow-wrap: anywhere;
          }

          .pgc-check {
            width: 23px;
            height: 23px;
            border: 1.5px solid #71647e;
            border-radius: 50%;
            display: grid;
            place-items: center;
            flex-shrink: 0;
            color: white;
            font-size: 16px;
          }

          .pgc-check-active {
            background: #8640df;
            border-color: #8640df;
          }

          .pgc-footer {
            flex-shrink: 0;
            display: grid;
            gap: 11px;
            padding-top: 12px;
            border-top: 1px solid #332d40;
            text-align: center;
          }

          .pgc-helper {
            color: #b5afc3;
            font-size: 12px;
            line-height: 1.4;
            margin: 0;
          }

          .pgc-create {
            width: 100%;
            min-height: 50px;
            background: #8640df;
            color: white;
            border: 0;
            border-radius: 15px;
            font-size: 16px;
            font-weight: 700;
            cursor: pointer;
          }

          .pgc-create:disabled {
            background: #30263e;
            color: #a9a0b7;
            cursor: not-allowed;
          }

          .parachat-new-group-creator button:focus-visible {
            outline: 2px solid #bc92ef;
            outline-offset: -2px;
          }

          @media (max-width: 980px),
            (max-width: 1180px) and (orientation: portrait) {

            body:has(.parachat-new-group-creator) {
              overflow: hidden !important;
            }

            .parachat-inbox:has(> .parachat-new-group-creator) {
              position: fixed !important;
              inset: 0 !important;
              width: 100% !important;
              height: 100dvh !important;
              min-height: 0 !important;
              max-height: none !important;
              z-index: 10000 !important;
              border-radius: 0 !important;
              border: 0 !important;
              background: #0b0f19 !important;
              backdrop-filter: none !important;
              -webkit-backdrop-filter: none !important;
            }

            .parachat-new-group-creator {
              padding: calc(16px + env(safe-area-inset-top, 0px))
                18px calc(14px + env(safe-area-inset-bottom, 0px));
            }

            .pgc-header h2 {
              font-size: 22px;
            }

            .pgc-friend-name {
              font-size: 16px;
            }

            .pgc-friend-row {
              min-height: 60px;
            }

            .pgc-photo {
              width: 78px;
              height: 78px;
            }
          }

          @media (max-height: 620px) {
            .parachat-new-group-creator {
              gap: 8px;
            }

            .pgc-fields {
              flex-shrink: 1;
              min-height: 0;
              overflow-y: auto;
              gap: 8px;
            }

            .pgc-friends {
              min-height: 56px;
            }

            .pgc-photo {
              width: 48px;
              height: 48px;
            }
          }
        `}</style>

        <header className="pgc-header">
          <button
            type="button"
            className="pgc-icon-button"
            aria-label="Go back"
            disabled={busy}
            onClick={closeCreator}
          >←</button>

          <h2>Create Group Chat</h2>

          <button
            type="button"
            className="pgc-icon-button"
            aria-label="Cancel group creation"
            disabled={busy}
            onClick={closeCreator}
          >×</button>
        </header>

        <div className="pgc-fields">
          <div className="pgc-photo-area">
            <input
              ref={photoInput}
              type="file"
              accept={GROUP_PHOTO_ACCEPT}
              hidden
              disabled={busy || Boolean(createdId)}
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) setPhoto(file);
                event.target.value = "";
              }}
            />

            <button
              type="button"
              className="pgc-photo"
              aria-label="Choose group photo"
              disabled={busy || Boolean(createdId)}
              onClick={() => photoInput.current?.click()}
            >
              {preview ? (
                <img
                  src={preview}
                  alt="Selected group photo"
                  onError={event => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                <svg width="31" height="31" viewBox="0 0 24 24"
                  fill="none" stroke="currentColor"
                  strokeWidth="1.8" strokeLinejoin="round"
                  aria-hidden="true">
                  <path d="M3 6h4l2-3h6l2 3h4v15H3z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              )}
            </button>

            {photo ? "Group photo selected" : "Add group photo (optional)"}

            {photo && !createdId ? (
              <button
                type="button"
                style={buttonStyle}
                disabled={busy}
                onClick={() => setPhoto(null)}
              >Remove photo</button>
            ) : null}
          </div>

          <input
            className="pgc-input"
            aria-label="Group name"
            placeholder="Group name"
            maxLength={100}
            value={name}
            disabled={busy || Boolean(createdId)}
            onChange={event => setName(event.target.value)}
          />

          <div className="pgc-selected-header">
            <span>Selected members</span>
            <span className="pgc-selected-count">
              {valid.length} selected
            </span>
          </div>

          {valid.length > 0 ? (
            <div className="pgc-selected-list">
              {valid.map(id => {
                const friend = available.find(f => f.id === id);
                if (!friend) return null;

                return (
                  <button
                    key={id}
                    type="button"
                    className="pgc-selected-person"
                    aria-label={"Remove " + friend.name}
                    title={"Remove " + friend.name}
                    disabled={busy || Boolean(createdId)}
                    onClick={() => toggleFriend(id)}
                  >
                    <FriendAvatar friend={friend} selected />
                    <span className="pgc-selected-person-name">
                      {friend.name.split(" ")[0]}
                    </span>
                    <span className="pgc-remove">⊗</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="pgc-helper">
              Select at least two friends.
            </p>
          )}

          <div className="pgc-search">
            <svg width="20" height="20" viewBox="0 0 24 24"
              fill="none" stroke="#9892a4" strokeWidth="1.8"
              strokeLinecap="round" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>

            <input
              aria-label="Search friends"
              placeholder="Search friends..."
              value={search}
              disabled={busy || Boolean(createdId)}
              onChange={event => setSearch(event.target.value)}
            />
          </div>
        </div>

        <div className="pgc-friends" aria-label="Eligible friends">
          {loading ? (
            <p className="pgc-helper">Loading friends...</p>
          ) : null}

          {available.filter(friend =>
            friend.name.toLowerCase().includes(search.toLowerCase())
          ).map(friend => {
            const checked = valid.includes(friend.id);

            return (
              <button
                key={friend.id}
                type="button"
                className="pgc-friend-row"
                role="checkbox"
                aria-checked={checked}
                disabled={busy || disabled || Boolean(createdId)}
                onClick={() => toggleFriend(friend.id)}
              >
                <FriendAvatar friend={friend} />

                <span className="pgc-friend-name">
                  {friend.name}
                </span>

                <span className={
                  checked ? "pgc-check pgc-check-active" : "pgc-check"
                }>{checked ? "✓" : ""}</span>
              </button>
            );
          })}

          {!loading && !error &&
            !available.some(friend =>
              friend.name.toLowerCase().includes(search.toLowerCase())
            ) ? (
              <p className="pgc-helper">No matching friends found.</p>
          ) : null}
        </div>

        <footer className="pgc-footer">
          {error ? (
            <small role="alert" style={{ color: "#fca5a5" }}>
              {error}
            </small>
          ) : null}

          <p className="pgc-helper">
            Selected friends will receive an invitation to join.
          </p>

          <button
            type="button"
            className="pgc-create"
            disabled={
              busy || disabled ||
              (!createdId && (
                loading || valid.length < minimum || !name.trim()
              ))
            }
            onClick={() => {
              if (createdId) closeCreator();
              else void submit();
            }}
          >
            {busy ? "Creating Group..." :
              createdId ? "Open Group" : "Create Group"}
          </button>
        </footer>
      </section>
    );
  }

  return (
    <div style={{ padding: "4px 0" }}>
      <button
        type="button"
        disabled={busy || disabled}
        aria-expanded={open}
        style={buttonStyle}
        onClick={() => {
          setSelected([]);
          setFriends([]);
          setSearch("");
          setError("");
          setOpen(!open);
        }}
      >
        {open ? "Cancel" :
          adding ? "+ Invite Members" : "+ Create Group Chat"}
      </button>

      {open ? (
        <div style={{ display: "grid", gap: 8, padding: 6 }}>
          {!adding ? (
            <input
              style={inputStyle}
              aria-label="Group name"
              placeholder="Group name"
              maxLength={100}
              disabled={busy}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          ) : null}

          <input
            style={inputStyle}
            aria-label="Search friends"
            placeholder="Search friends"
            value={search}
            disabled={busy}
            onChange={(e) => setSearch(e.target.value)}
          />

          <small>{valid.length} selected</small>

          <small style={{ color: "#b5afc3", lineHeight: 1.5 }}>
            {adding
              ? "Selected friends must accept their invitations before joining."
              : "Select at least two friends to invite to your new group."}
          </small>

          {loading ? <small>Loading friends...</small> : null}

          <div style={{ maxHeight: 200, overflowY: "auto" }}>
            {available
              .filter((friend) =>
                friend.name.toLowerCase().includes(
                  search.toLowerCase()
                )
              )
              .map((friend) => (
                <label key={friend.id} style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 0",
                  fontSize: 13,
                }}>
                  <input
                    type="checkbox"
                    checked={selected.includes(friend.id)}
                    disabled={busy || disabled}
                    onChange={() => setSelected((previous) =>
                      previous.includes(friend.id)
                        ? previous.filter((id) => id !== friend.id)
                        : previous.length < 49
                          ? [...previous, friend.id]
                          : previous
                    )}
                  />
                  {friend.name}
                </label>
              ))}
          </div>

          {!loading && !error && !available.length
            ? <small>No eligible friends found.</small>
            : null}

          {error ? <small role="alert">{error}</small> : null}

          <button
            type="button"
            style={buttonStyle}
            disabled={
              busy || disabled || loading ||
              valid.length < minimum ||
              (!adding && !name.trim())
            }
            onClick={() => void submit()}
          >
            {busy ? "Updating..." :
              adding ? "Send Invitations" : "Create Group"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
