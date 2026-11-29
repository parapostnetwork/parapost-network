"use client";

import { createPortal } from "react-dom";

import {
  getGroupChatPendingMembers,
  cancelGroupChatInvitation,
  type GroupChatPendingMember,
} from "@/lib/parachat/group-client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import ParachatMessageControls from "@/components/ParachatMessageControls";

import {
  editGroupChatMessage,
  deleteGroupChatMessage,
  getGroupShareRecipients,
  shareGroupTextToDirect,
  shareGroupPhotoToDirect,
  type GroupShareRecipient,
} from "@/lib/parachat/group-client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import MentionTextarea from "@/components/MentionTextarea";
import ParachatGroupCreate from "@/components/ParachatGroupCreate";
import ParachatGroupAvatar from "@/components/ParachatGroupAvatar";
import {
  GROUP_PHOTO_ACCEPT,
  uploadGroupChatPhoto,
} from "@/lib/parachat/group-photo-client";
import {
  GROUP_MEDIA_ACCEPT,
  uploadGroupChatMedia,
  getGroupChatAttachment,
} from "@/lib/parachat/group-media-client";

import {
  groupChatEnabled,
  getGroupChatDetails,
  setGroupChatInvitationMode,
  type GroupChatDetails,
  getGroupChatMembers,
  getGroupChatMessages,
  sendGroupChatMessage,
  sendGroupChatReply,
  setGroupChatReaction,
  reportGroupChatMessage,

  markGroupChatRead,
  getGroupChatReadReceipts,
  manageGroupChat,
  type GroupChatMessage,
  type GroupChatMember,
} from "@/lib/parachat/group-client";

type GroupComposerControls = (
  onAttach: () => void,
  attachDisabled: boolean,
  isGroup?: boolean
) => React.ReactNode;

export default function GroupConversation({
  userId,
  conversationId,
  renderControls,
}: {
  userId: string;
  conversationId: string;
  renderControls: GroupComposerControls;
}) {
  const [name, setName] = useState("Group Chat");
  const [details, setDetails] = useState<GroupChatDetails | null>(null);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyCursors, setHistoryCursors] =
    useState<(number | null)[]>([null]);
  const [hasOlder, setHasOlder] = useState(false);

  const historyCursor =
    historyCursors[historyCursors.length - 1];

  const browsingHistory = historyCursor !== null;

  function changeHistory(cursors: (number | null)[]) {
    setAvailable(false);
    setLoading(true);
    setMessages([]);
    setSettingsOpen(false);
    setHistoryCursors(cursors);
  }
  const [members, setMembers] =
    useState<GroupChatMember[]>([]);

  const [messages, setMessages] =
    useState<GroupChatMessage[]>([]);

  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");

  const bottom = useRef<HTMLDivElement>(null);
  const refreshRef = useRef<() => void>(() => {});
  const lastRead = useRef(0);
  const sendingRef = useRef(false);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const replyTarget = messages.find(
    (message) => message.id === replyToId
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadStatus, setUploadStatus] = useState("");

  async function upload(file: File) {
    if (replyToId) {
      setSendError("Cancel the reply before uploading an attachment.");
      return;
    }

    if (!available || sendingRef.current) return;

    sendingRef.current = true;
    setSending(true);
    setSendError("");

    try {
      await uploadGroupChatMedia(
        conversationId,
        file,
        (status) => setUploadStatus(
          status === "reserving" ? "Preparing..." :
          status === "uploading" ? "Uploading..." :
          "Verifying..."
        )
      );

      refreshRef.current();
    } catch (error) {
      setSendError(
        error instanceof Error
          ? error.message
          : "Attachment could not be sent."
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
      setUploadStatus("");
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  useEffect(() => {
    let disposed = false;
    let running = false;
    let again = false;

    const refresh = async () => {
      if (disposed || document.hidden) return;

      if (running) {
        again = true;
        return;
      }

      running = true;

      try {
        const [rows, people, group] = await Promise.all([
          getGroupChatMessages(conversationId, historyCursor),
          getGroupChatMembers(conversationId),
          getGroupChatDetails(conversationId),
        ]);

        if (disposed) return;

        if (!people.some((person) => person.user_id === userId)) {
          throw new Error("Group membership required.");
        }

        setHasOlder(rows.length === 50);



        setName(group?.name || "Group Chat");
        setDetails(group);
        setPhotoPath(group?.photo_path || null);
        setMembers(people);
        const ownMessageIds = rows
          .filter((message) =>
            message.sender_id === userId &&
            message.message_type !== "system"
          )
          .map((message) => message.id);

        const receipts = await getGroupChatReadReceipts(
          conversationId,
          ownMessageIds
        ).catch(() => []);

        if (disposed) return;

        const receiptsById = new Map(
          receipts.map((receipt) => [
            receipt.message_id,
            receipt,
          ])
        );

        setMessages(
          [...rows].reverse().map((message) => ({
            ...message,
            read_receipt: receiptsById.get(message.id),
          }))
        );
        setAvailable(true);
        setError("");

        const latest = rows[0]?.sequence_number || 0;

        if (
          !browsingHistory &&
          !document.hidden &&
          latest > lastRead.current
        ) {
          try {
            await markGroupChatRead(conversationId, latest);
            lastRead.current = latest;
          } catch {
            // Retry during the next refresh.
          }
        }
      } catch {
        if (!disposed) {
          setAvailable(false);
          setMessages([]);
          setMembers([]);
          setError("Group conversation unavailable.");
        }
      } finally {
        running = false;

        if (!disposed) {
          setLoading(false);

          if (again) {
            again = false;
            void refresh();
          }
        }
      }
    };

    refreshRef.current = () => void refresh();

    void refresh();

    const timer = setInterval(refresh, 15000);

    document.addEventListener(
      "visibilitychange", refresh
    );

    return () => {
      disposed = true;
      clearInterval(timer);
      refreshRef.current = () => {};
      document.removeEventListener(
        "visibilitychange", refresh
      );
    };
  }, [conversationId, userId, historyCursor, browsingHistory]);

  const latestMessageId =
    messages[messages.length - 1]?.id;

  useEffect(() => {
    if (browsingHistory) return;

    bottom.current?.scrollIntoView({
      block: "nearest",
    });
  }, [latestMessageId, browsingHistory]);

  async function send() {
    if (!available || sendingRef.current || !body.trim()) return;

    sendingRef.current = true;
    setSending(true);
    setSendError("");

    try {
      if (replyToId) {
        await sendGroupChatReply(conversationId, replyToId, body);
      } else {
        await sendGroupChatMessage(conversationId, body);
      }

      setReplyToId(null);

      setBody("");
      refreshRef.current();
    } catch {
      setSendError("Message could not be sent.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <div style={{
      gridRow: "1 / -1",
      display: "flex",
      flexDirection: "column",
      width: "100%",
      height: "100%",
      minHeight: 0,
      minWidth: 0,
      overflow: "hidden",
      boxSizing: "border-box",
      color: "#f9fafb",
    }}>
      <header className="parachat-group-header" style={{
        ...chatHeaderStyle,
        flexShrink: 0,
        minHeight: 86,
        boxSizing: "border-box",
      }}>
        <div className="parachat-group-header-left" style={headerLeftStyle}>
        <Link
          href="/messages"
          className="parachat-mobile-back"
          aria-label="Back to Parachat"
          style={mobileBackButtonStyle}
        >
          ←
        </Link>

        {available ? (
          <ParachatGroupAvatar
            key={photoPath || "default"}
            conversationId={conversationId}
            name={name}
            photoPath={photoPath}
            size={54}
          />
        ) : null}

        <div style={{ minWidth: 0 }}>
          <h2 className="parachat-group-name" style={headerTitleStyle}>{name}</h2>

          <div className="parachat-group-subtitle" style={headerSubtitleStyle}>
            {members.length} {members.length === 1 ? "member" : "members"}
          </div>
        </div>
        </div>

        <div className="parachat-group-header-actions" style={headerActionsStyle}>
        {available ? (
          <button
            type="button"
            className="parachat-group-settings-button" aria-label="Group settings"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(!settingsOpen)}
            style={closeChatButtonStyle}
          >
            ⋯
          </button>
        ) : null}

        <Link
          href="/messages"
          className="parachat-group-close" aria-label="Close group conversation"
          style={{
            ...closeChatButtonStyle,
            textDecoration: "none",
          }}
        >
          ×
        </Link>
        </div>
      </header>

      {available && settingsOpen ? (
        <GroupSettings details={details}
          photoPath={photoPath}
          conversationId={conversationId}
          userId={userId}
          name={name}
          members={members}
          onRefresh={() => refreshRef.current()}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      {available && (hasOlder || browsingHistory) ? (
        <div style={{
          display: "flex",
          justifyContent: "center",
          gap: 16,
          padding: "5px 0",
        }}>
          {hasOlder && messages.length > 0 ? (
            <button
              type="button"
              disabled={sending}
              onClick={() => changeHistory([
                ...historyCursors,
                messages[0].sequence_number,
              ])}
              style={{
                background: "transparent",
                border: 0,
                color: "#bc92ef",
                fontSize: 12,
                cursor: "pointer",
                padding: 6,
              }}
            >
              Older messages
            </button>
          ) : null}

          {browsingHistory ? (
            <button
              type="button"
              onClick={() => changeHistory(
                historyCursors.slice(0, -1)
              )}
              style={{
                background: "transparent",
                border: 0,
                color: "#bc92ef",
                fontSize: 12,
                cursor: "pointer",
                padding: 6,
              }}
            >
              Newer messages
            </button>
          ) : null}

          {browsingHistory && historyCursors.length > 2 ? (
            <button
              type="button"
              onClick={() => changeHistory([null])}
              style={{
                background: "transparent",
                border: 0,
                color: "#bc92ef",
                fontSize: 12,
                cursor: "pointer",
                padding: 6,
              }}
            >
              Latest
            </button>
          ) : null}
        </div>
      ) : null}

      <section
        aria-label="Group messages"
        className="parachat-messages"
        style={{
          ...messagesAreaStyle,
          flex: "1 1 0",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {loading ? <p>Loading messages...</p> : null}
        {error ? <p role="alert">{error}</p> : null}

        {!loading && available && !messages.length
          ? <p>Start the conversation.</p>
          : null}

        {available && messages.map((message, index) => {
          const own = message.sender_id === userId;

          const sender = members.find(
            (member) => member.user_id === message.sender_id
          );

          const senderName =
            sender?.full_name || sender?.username || "Member";

          const date = new Date(message.created_at);
          const previous = index > 0
            ? new Date(messages[index - 1].created_at)
            : null;

          const today = new Date();
          const yesterday = new Date();
          yesterday.setDate(yesterday.getDate() - 1);

          const day = date.toDateString();

          const previousMessage = messages[index - 1];
          const nextMessage = messages[index + 1];

          const sameMessageGroup = (other?: GroupChatMessage) =>
            Boolean(
              other &&
              other.message_type !== "system" &&
              other.sender_id === message.sender_id &&
              new Date(other.created_at).toDateString() === day &&
              Math.abs(
                new Date(other.created_at).getTime() -
                date.getTime()
              ) < 5 * 60 * 1000
            );

          const continuesPrevious = sameMessageGroup(previousMessage);
          const continuesNext = sameMessageGroup(nextMessage);

          const receipt = message.read_receipt;

          const timeLabel = (value: string) =>
            new Date(value).toLocaleTimeString([], {
              hour12: true,
              hour: "numeric",
              minute: "2-digit",
            });

          const statusLabel = !own
            ? timeLabel(message.created_at)
            : receipt && receipt.read_count > 0
              ? `Read by ${receipt.read_count}${
                  receipt.latest_read_at
                    ? ` · ${timeLabel(receipt.latest_read_at)}`
                    : ""
                }`
              : receipt && !receipt.has_unrecorded_reads
                ? `Sent · ${timeLabel(message.created_at)}`
                : timeLabel(message.created_at);

          const receiptKey = (item?: GroupChatMessage) =>
            JSON.stringify([
              item?.read_receipt?.read_count,
              item?.read_receipt?.latest_read_at,
              item?.read_receipt?.has_unrecorded_reads,
            ]);

          const readStatusChanged =
            own && continuesNext &&
            receiptKey(message) !== receiptKey(nextMessage);

          const dateLabel =
            day === today.toDateString() ? "Today" :
            day === yesterday.toDateString() ? "Yesterday" :
            date.toLocaleDateString([], {
              month: "long",
              day: "numeric",
              year: "numeric",
            });

          if (message.message_type === "system") {
            return (
              <div key={message.id} style={{
                width: "100%",
                minWidth: 0,
                flexShrink: 0,
              }}>
                {!previous || previous.toDateString() !== day ? (
                  <div style={dateDividerStyle}>
                    <span>{dateLabel}</span>
                  </div>
                ) : null}

                <div style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 7,
                  padding: "12px 16px",
                  color: "#bc92ef",
                  fontSize: 12,
                  fontWeight: 600,
                  lineHeight: 1.5,
                  textAlign: "center",
                  overflowWrap: "anywhere",
                }}>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  >
                    {message.system_event === "member_joined" ? (
                      <>
                        <circle cx="9" cy="7" r="4" />
                        <path d="M2 21v-2a7 7 0 0 1 14 0v2" />
                        <path d="M19 8v6M16 11h6" />
                      </>
                    ) : (
                      <>
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 11v5M12 7h.01" />
                      </>
                    )}
                  </svg>

                  <span>{message.body}</span>
                </div>
              </div>
            );
          }

          return (
            <div key={message.id} style={{
              width: "100%",
              minWidth: 0,
              flexShrink: 0,
            }}>
              {!previous || previous.toDateString() !== day ? (
                <div style={dateDividerStyle}>
                  <span>{dateLabel}</span>
                </div>
              ) : null}

              <div className="parachat-group-message-row" style={{
                ...messageRowStyle,
                alignItems: "flex-start",
                marginTop: continuesPrevious ? 0 : 5,
                justifyContent: own ? "flex-end" : "flex-start",
              }}>
                {!own ? (
                  continuesPrevious ? (
                    <div aria-hidden="true" style={{
                      width: 30,
                      flexShrink: 0,
                    }} />
                  ) : (
                    <details style={{
                      position: "relative",
                      flexShrink: 0,
                    }}>
                      <summary
                        title={senderName}
                        aria-label={`Identify sender: ${senderName}`}
                        style={{
                          ...smallAvatarStyle,
                          background: sender?.avatar_url
                            ? "#ffffff"
                            : "rgba(255,255,255,0.07)",
                          cursor: "pointer",
                          listStyle: "none",
                        }}
                      >
                        {sender?.avatar_url ? (
                          <img
                            src={sender.avatar_url}
                            alt={senderName}
                            style={smallAvatarImageStyle}
                          />
                        ) : (
                          <span>{senderName.charAt(0).toUpperCase()}</span>
                        )}
                      </summary>
                      <div style={{
                        position: "absolute",
                        top: 34,
                        left: 0,
                        zIndex: 20,
                        background: "#292b33",
                        color: "#ffffff",
                        borderRadius: 8,
                        padding: "6px 10px",
                        fontSize: 12,
                        whiteSpace: "nowrap",
                      }}>
                        {senderName}
                      </div>
                    </details>
                  )
                ) : null}

                <div className="parachat-group-bubble-wrap" style={{
                  ...bubbleWrapStyle,
                  minWidth: 0,
                  alignItems: own ? "flex-end" : "flex-start",
                }}>


                  <GroupMessageActions
                    conversationId={conversationId}
                    message={message}
                    own={own}
                    canReply={!browsingHistory && available && !sending}
                    onReply={() => setReplyToId(message.id)}
                    onRefresh={() => refreshRef.current()}>
                  <div style={{
                    ...(own ? myBubbleStyle : theirBubbleStyle),
                    ...((message.message_type === "photo" || message.message_type === "video") ? {
                      background: "#292b33",
                      boxShadow: "none",
                    } : {}),
                    maxWidth: "100%",
                    boxSizing: "border-box",
                    overflowWrap: "anywhere",
                  }}>
                    {message.reply_preview?.is_reply ? (
                      <div style={{
                        borderLeft: "3px solid #bc92ef",
                        background: "rgba(0,0,0,.15)",
                        padding: "6px 9px",
                        marginBottom: 7,
                        borderRadius: 4,
                        fontSize: 12,
                      }}>
                        <strong>Replying to</strong>
                        <div>
                          {message.reply_preview.original_message?.body
                            || "Original message unavailable"}
                        </div>
                      </div>
                    ) : null}

                    {message.message_type === "text"
                      ? message.body
                      : <GroupAttachment
                          conversationId={conversationId}
                          message={message}
                        />}
                  </div>
                  </GroupMessageActions>

                  {!continuesNext || readStatusChanged || message.edited_at ? (
                    <div style={messageMetaRowStyle}>
                      <span style={messageTimeStyle}>
                        {statusLabel}
                        {message.edited_at ? " · Edited" : ""}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}

        <div ref={bottom} />
      </section>

      {available && !browsingHistory ? (
        <div className="parachat-composer" style={{
          flexShrink: 0,
          padding: 12,
          background: "rgba(3,7,18,0.99)",
          borderTop: "1px solid rgba(255,255,255,.10)",
        }}>
          {replyToId ? (
            <div style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "8px 12px",
              background: "#251f30",
              borderLeft: "3px solid #a779e5",
              borderRadius: 6,
              marginBottom: 6,
              fontSize: 12,
            }}>
              <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <strong>Replying to message</strong>
                <div>
                  {replyTarget?.body.slice(0, 160)
                    || "Original message unavailable"}
                </div>
              </div>
              <button
                type="button"
                disabled={sending}
                aria-label="Cancel reply"
                onClick={() => setReplyToId(null)}
                style={{
                  background: "transparent",
                  color: "#fff",
                  border: 0,
                  cursor: "pointer",
                  fontSize: 20,
                }}
              >
                ×
              </button>
            </div>
          ) : null}
        <form
          className="parachat-composer-row"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          style={composerRowStyle}
        >
          <input
            ref={fileInput}
            type="file"
            accept={GROUP_MEDIA_ACCEPT}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />

          {renderControls(
            () => fileInput.current?.click(),
            sending,
            true
          )}

          <MentionTextarea
            mentionContext={{
              surface: "parachat_group",
              containerId: conversationId,
            }}
            rows={1}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            aria-label="Message"
            placeholder="Message..."
            value={body}
            maxLength={4000}
            disabled={sending}
            onChange={(event) => setBody(event.target.value)}
            style={composerInputStyle}
          />

          <button
            type="submit"
            disabled={sending || !body.trim()}
            style={{
              ...sendButtonStyle,
              opacity: sending || !body.trim() ? 0.5 : 1,
              cursor: sending || !body.trim() ? "default" : "pointer",
            }}
          >
            {sending ? "..." : "Send"}
          </button>
        </form>
        </div>
      ) : null}

      {uploadStatus ? (
        <p role="status" style={{ fontSize: 12, color: "#bc92ef" }}>
          {uploadStatus}
        </p>
      ) : null}

      {sendError ? <p role="alert">{sendError}</p> : null}
    </div>
  );
}


function GroupAttachment({
  conversationId,
  message,
}: {
  conversationId: string;
  message: GroupChatMessage;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  const photo = message.attachment_mime_type
    ? message.attachment_mime_type.startsWith("image/")
    : message.message_type === "photo";

  useEffect(() => {
    let active = true;
    let started = false;
    let visible = false;
    let observer: IntersectionObserver | undefined;

    setUrl("");
    setError("");
    setLoading(false);

    async function load() {
      if (!active || started || !visible || document.hidden) return;

      started = true;
      observer?.disconnect();
      setLoading(true);

      try {
        const attachment = await getGroupChatAttachment(
          conversationId,
          message.id
        );

        if (active) {
          setUrl(attachment.signed_url);
        }
      } catch {
        if (active) {
          setError("Attachment unavailable.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    if (element.current && "IntersectionObserver" in window) {
      observer = new IntersectionObserver((entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible) void load();
      });

      observer.observe(element.current);
    } else {
      visible = true;
      void load();
    }

    const onVisibility = () => {
      if (!document.hidden) void load();
    };

    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [conversationId, message.id, retry]);

  function failed() {
    setUrl("");
    setError("Attachment unavailable or expired.");
  }

  return (
    <div ref={element} style={{
      maxWidth: 260,
      minWidth: 0,
      minHeight: 32,
    }}>
      {url ? (
        photo ? (
          <img
            src={url}
            alt="Group chat photo"
            onError={failed}
            referrerPolicy="no-referrer"
            style={{
              display: "block",
              maxWidth: "100%",
              maxHeight: 280,
              objectFit: "contain",
              borderRadius: 12,
              background: "#ffffff",
              opacity: 1,
              filter: "none",
              mixBlendMode: "normal",
            }}
          />
        ) : (
          <video
            src={`${url}#t=0.001`}
            controls
            playsInline
            preload="metadata"
            onError={failed}
            style={{
              display: "block",
              width: 260,
              maxWidth: "100%",
              maxHeight: 280,
              borderRadius: 12,
              background: "#101010",
              objectFit: "contain",
              opacity: 1,
              filter: "none",
              mixBlendMode: "normal",
            }}
          />
        )
      ) : error ? (
        <div>
          <div role="alert" style={{ fontSize: 12 }}>
            {error}
          </div>
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            style={{
              background: "transparent",
              border: 0,
              color: "#fff",
              cursor: "pointer",
              padding: "6px 0",
            }}
          >
            Retry {photo ? "photo" : "video"}
          </button>
        </div>
      ) : (
        <div style={{
          padding: "8px 4px",
          fontSize: 12,
          color: "#d1d5db",
        }}>
          {loading
            ? (photo ? "Loading photo..." : "Loading video...")
            : (photo ? "Photo" : "Video")}
        </div>
      )}
    </div>
  );
}


function GroupSettings({
  details,
  photoPath,
  conversationId,
  userId,
  name,
  members,
  onRefresh,
  onClose,
}: {
  details: GroupChatDetails | null;
  photoPath: string | null;
  conversationId: string;
  userId: string;
  name: string;
  members: GroupChatMember[];
  onRefresh: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [newName, setNewName] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [editingName, setEditingName] = useState(false);
  const [expandedSetting, setExpandedSetting] =
    useState<"notifications" | "permissions" | null>(null);
  const [memberMenu, setMemberMenu] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();

    const resetScroll = () => {
      dialog.querySelector<HTMLElement>(".pgs-body")
        ?.scrollTo({ top: 0 });
      dialog.querySelector<HTMLElement>(".pgs-header button")
        ?.focus({ preventScroll: true });
    };

    resetScroll();
    const frame = requestAnimationFrame(resetScroll);

    return () => {
      cancelAnimationFrame(frame);
      if (dialog.open) dialog.close();
    };
  }, []);

  async function saveInvitationMode(adminOnly: boolean) {
    if (busyRef.current || details?.role !== "admin") return;

    busyRef.current = true;
    setBusy(true);
    setError("");

    try {
      await setGroupChatInvitationMode(conversationId, adminOnly);
      setStatus("Invitation permissions updated.");
      onRefresh();
    } catch {
      setError("Unable to update invitation permissions.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const photoInput = useRef<HTMLInputElement>(null);

  async function changePhoto(file: File) {
    if (busyRef.current) return;

    busyRef.current = true;
    setBusy(true);
    setError("");
    setStatus("");

    try {
      await uploadGroupChatPhoto(conversationId, file);
      setStatus("Group photo updated.");
      onRefresh();
    } catch (error) {
      setError(error instanceof Error
        ? error.message
        : "Unable to update group photo.");
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (photoInput.current) photoInput.current.value = "";
    }
  }

  const admin = members.some(
    (member) =>
      member.user_id === userId &&
      member.role === "admin"
  );

  const [pendingMembers, setPendingMembers] =
    useState<GroupChatPendingMember[]>([]);

  const [pendingLoading, setPendingLoading] = useState(true);
  const [pendingError, setPendingError] = useState("");
  const [pendingRefresh, setPendingRefresh] = useState(0);

  useEffect(() => {
    if (!admin) {
      setPendingMembers([]);
      setPendingLoading(false);
      return;
    }

    let active = true;
    let inFlight = false;

    async function loadPending() {
      if (!active || inFlight) return;

      inFlight = true;

      try {
        const rows =
          await getGroupChatPendingMembers(conversationId);

        if (active) {
          setPendingMembers(rows);
          setPendingError("");
        }
      } catch {
        if (active) {
          setPendingMembers([]);
          setPendingError("Unable to load pending invitations.");
        }
      } finally {
        inFlight = false;
        if (active) setPendingLoading(false);
      }
    }

    void loadPending();

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadPending();
      }
    }, 15000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [admin, conversationId, userId, pendingRefresh]);

  async function cancelPending(invitationId: string) {
    if (!admin || busyRef.current) return;

    busyRef.current = true;
    setBusy(true);
    setError("");
    setStatus("");

    try {
      await cancelGroupChatInvitation(
        conversationId,
        invitationId
      );

      setPendingMembers((previous) =>
        previous.filter(
          (item) => item.invitation_id !== invitationId
        )
      );

      setStatus("Invitation cancelled.");
      onRefresh();

    } catch {
      setError("Unable to cancel this invitation.");
    } finally {
      setPendingRefresh((previous) => previous + 1);
      busyRef.current = false;
      setBusy(false);
    }
  }

  const [confirmDelete, setConfirmDelete] = useState(false);

  async function run(
    action: Parameters<typeof manageGroupChat>[1]
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setStatus("");

    try {
      await manageGroupChat(conversationId, action);

      if (
        action.action === "leave" ||
        action.action === "delete"
      ) {
        setConfirmDelete(false);
        router.replace("/messages");
        return;
      }

      setStatus("Group settings updated.");
      setMemberMenu(null);
      if (action.action === "rename") setEditingName(false);
      onRefresh();
    } catch {
      setError("Unable to complete this group action.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }


  function settingIcon(kind: string) {
    return (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        style={{ flexShrink: 0 }}
      >
        {kind === "edit" ? (
          <>
            <path d="m16 3 5 5-12 12-6 1 1-6Z" />
            <path d="m13 6 5 5" />
          </>
        ) : kind === "bell" ? (
          <>
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
            <path d="M10 21h4" />
          </>
        ) : kind === "shield" ? (
          <>
            <path d="m12 2 9 4v6c0 5-5 9-9 10-4-1-9-5-9-10V6Z" />
            <path d="m8 12 3 3 5-6" />
          </>
        ) : kind === "leave" ? (
          <>
            <path d="M10 3H4v18h6" />
            <path d="M9 12h12m-5-5 5 5-5 5" />
          </>
        ) : (
          <path d="m9 6 6 6-6 6" />
        )}
      </svg>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="parachat-group-settings-dialog"
      aria-labelledby="parachat-group-settings-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busyRef.current) onClose();
      }}
    >
      <style>{`
        .parachat-group-settings-dialog {
          width: min(460px, calc(100% - 24px));
          width: min(460px, calc(100% - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)));
          max-height: calc(100vh - 32px);
          max-height: calc(100dvh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
          box-sizing: border-box;
          margin: auto;
          padding: 0;
          border: 1px solid rgba(168,85,247,.32);
          border-radius: 24px;
          background: linear-gradient(180deg, #171426, #10111b);
          color: #f9fafb;
          color-scheme: dark;
          box-shadow: 0 24px 90px rgba(0,0,0,.6);
          overflow: hidden;
          font-size: 14px;
        }

        .parachat-group-settings-dialog[open] {
          display: flex;
          flex-direction: column;
        }

        .parachat-group-settings-dialog::backdrop {
          background: rgba(3,7,18,.78);
          backdrop-filter: blur(7px);
          -webkit-backdrop-filter: blur(7px);
        }

        .pgs-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px 18px;
          border-bottom: 1px solid rgba(255,255,255,.09);
          flex-shrink: 0;
        }

        .pgs-body {
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          padding: 14px 18px 18px;
        }

        .pgs-identity {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
          padding: 4px 0 16px;
          text-align: center;
          overflow-wrap: anywhere;
        }

        .pgs-muted {
          color: #a3a3b5;
          font-size: 12px;
        }

        .pgs-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-height: 52px;
          padding: 9px 0;
          border-bottom: 1px solid rgba(255,255,255,.08);
          box-sizing: border-box;
        }

        .pgs-button {
          min-height: 44px;
          padding: 8px 10px;
          border: 0;
          background: transparent;
          color: #c4a0f3;
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
          border-radius: 10px;
        }

        .pgs-button:disabled {
          opacity: .45;
          cursor: default;
        }

        .pgs-round {
          display: grid;
          place-items: center;
          width: 44px;
          min-width: 44px;
          height: 44px;
          padding: 0;
          border: 1px solid rgba(255,255,255,.12);
          border-radius: 50%;
          background: rgba(255,255,255,.055);
          color: #fff;
          cursor: pointer;
          font-size: 22px;
        }

        .pgs-field {
          width: 100%;
          min-width: 0;
          min-height: 44px;
          box-sizing: border-box;
          padding: 10px 12px;
          border: 1px solid #45375c;
          border-radius: 12px;
          color: #f9fafb;
          background: #15121e;
          font-size: 16px;
        }

        .pgs-member {
          display: flex;
          align-items: center;
          gap: 10px;
          min-height: 58px;
        }

        .pgs-member-avatar {
          position: relative;
          width: 42px;
          height: 42px;
          border-radius: 50%;
          background: #493168;
          border: 1px solid #8055ad;
          display: grid;
          place-items: center;
          flex-shrink: 0;
          overflow: hidden;
          font-weight: 750;
        }

        .pgs-member-avatar img {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .pgs-danger {
          color: #f87171;
        }

        .parachat-group-settings-dialog {
          position: fixed;
          inset: 0;
          max-width: 460px;
        }

        .pgs-body {
          flex: 1 1 auto;
          min-height: 0;
          padding: 12px 18px 16px;
        }

        .pgs-identity {
          gap: 4px;
          padding: 8px 0 12px;
          border-bottom: 1px solid rgba(255,255,255,.10);
        }

        .pgs-identity .pgs-button {
          min-height: 36px;
          padding: 6px 10px;
        }

        .pgs-setting-trigger {
          display: flex;
          align-items: center;
          gap: 12px;
          width: 100%;
          min-height: 48px;
          padding: 8px 2px;
          border: 0;
          background: transparent;
          color: #f9fafb;
          text-align: left;
          cursor: pointer;
          font-size: 14px;
        }

        .pgs-setting-trigger > svg:first-child {
          color: #bc92ef;
        }

        .pgs-setting-trigger > svg:last-child {
          color: #9291a1;
          width: 16px;
        }

        .pgs-setting-label {
          flex: 1;
          min-width: 0;
          overflow-wrap: anywhere;
        }

        .pgs-row {
          display: block;
          min-height: 0;
          padding: 0;
        }

        .pgs-setting-content {
          padding: 0 0 10px 32px;
        }

        .pgs-members-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 6px;
          min-height: 44px;
        }

        .pgs-add-picker {
          flex: 0 1 auto;
          min-width: 0;
          max-width: 100%;
        }

        .pgs-add-picker:has(input) {
          flex-basis: 100%;
        }

        .pgs-member {
          min-height: 56px;
        }

        .pgs-member-avatar {
          width: 38px;
          height: 38px;
        }

        .pgs-delete-overlay {
          position: absolute;
          inset: 0;
          z-index: 100;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(3,5,10,.86);
          padding: 18px;
        }

        .pgs-delete-card {
          width: 100%;
          max-width: 360px;
          box-sizing: border-box;
          max-height: 100%;
          overflow-y: auto;
          padding: 24px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 15px;
          text-align: center;
          border-radius: 22px;
          border: 1px solid #493845;
          background: #14121d;
          color: #fff;
        }

        .pgs-delete-icon {
          display: grid;
          place-items: center;
          width: 60px;
          height: 60px;
          border-radius: 50%;
          background: #40202c;
          color: #f87171;
        }

        .pgs-delete-card h2 {
          margin: 0;
          font-size: 21px;
        }

        .pgs-delete-card p {
          margin: 0;
          font-size: 14px;
          line-height: 1.6;
          color: #c4bece;
        }

        .pgs-delete-card strong {
          font-size: 13px;
          color: #fca5a5;
        }

        .pgs-delete-confirm,
        .pgs-delete-cancel {
          width: 100%;
          min-height: 46px;
          border: 0;
          border-radius: 12px;
          cursor: pointer;
          font-weight: 700;
          font-size: 15px;
        }

        .pgs-delete-confirm {
          background: #b91c1c;
          color: #fff;
        }

        .pgs-delete-cancel {
          background: #282332;
          color: #fff;
        }

        .pgs-delete-confirm:disabled,
        .pgs-delete-cancel:disabled {
          opacity: .55;
          cursor: not-allowed;
        }

        .pgs-leave {
          display: flex;
          align-items: center;
          gap: 12px;
          width: 100%;
          margin-top: 10px;
          padding: 10px 2px;
          background: transparent;
          border: 0;
          color: #f87171;
          text-align: left;
          min-height: 44px;
          cursor: pointer;
          font-size: 14px;
        }

        @media (max-width: 480px) {
          .parachat-group-settings-dialog {
            border-radius: 20px;
          }

          .pgs-header {
            padding: 10px 14px;
          }

          .pgs-body {
            padding: 12px 14px 16px;
          }
        }
      `}</style>

      <header className="pgs-header" inert={confirmDelete && admin}>
        <h2
          id="parachat-group-settings-title"
          style={{ margin: 0, fontSize: 18, fontWeight: 800 }}
        >
          Group settings
        </h2>

        <button
          type="button"
          className="pgs-round"
          aria-label="Close group settings"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <div className="pgs-body" inert={confirmDelete && admin}>
        <div className="pgs-identity">
          <ParachatGroupAvatar
            key={photoPath || "default"}
            conversationId={conversationId}
            name={name}
            photoPath={photoPath}
            size={64}
          />

          <strong style={{ fontSize: 20 }}>{name}</strong>

          <span className="pgs-muted">
            {members.length} {members.length === 1 ? "member" : "members"}
          </span>

          {admin ? (
            <>
              <input
                ref={photoInput}
                type="file"
                accept={GROUP_PHOTO_ACCEPT}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void changePhoto(file);
                }}
              />

              <button
                type="button"
                className="pgs-button"
                disabled={busy}
                onClick={() => photoInput.current?.click()}
              >
                Change group photo
              </button>
            </>
          ) : null}
        </div>


        {admin ? (
          <div className="pgs-row">
            <button
              type="button"
              className="pgs-setting-trigger"
              disabled={busy}
              aria-expanded={editingName}
              onClick={() => {
                setNewName(name);
                setEditingName(!editingName);
                setExpandedSetting(null);
              }}
            >
              {settingIcon("edit")}
              <span className="pgs-setting-label">
                Edit group name
              </span>
              {settingIcon("chevron")}
            </button>

            {editingName ? (
              <div className="pgs-setting-content">
                <input
                  className="pgs-field"
                  aria-label="Group name"
                  value={newName}
                  maxLength={100}
                  disabled={busy}
                  onChange={(event) =>
                    setNewName(event.target.value)
                  }
                />

                <button
                  type="button"
                  className="pgs-button"
                  disabled={
                    busy ||
                    !newName.trim() ||
                    newName.trim() === name
                  }
                  onClick={() => void run({
                    action: "rename",
                    name: newName,
                  })}
                >
                  Save
                </button>

                <button
                  type="button"
                  className="pgs-button"
                  disabled={busy}
                  onClick={() => setEditingName(false)}
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="pgs-row">
          <button
            type="button"
            className="pgs-setting-trigger"
            disabled={busy}
            aria-expanded={expandedSetting === "notifications"}
            onClick={() => {
              setEditingName(false);
              setExpandedSetting(
                expandedSetting === "notifications"
                  ? null : "notifications"
              );
            }}
          >
            {settingIcon("bell")}
            <span className="pgs-setting-label">
              Mute notifications
            </span>
            {settingIcon("chevron")}
          </button>

          {expandedSetting === "notifications" ? (
            <div className="pgs-setting-content">
              <button
                type="button"
                className="pgs-button"
                disabled={busy}
                onClick={() => void run({
                  action: "mute",
                  mutedUntil: new Date(
                    Date.now() + 8 * 60 * 60 * 1000
                  ).toISOString(),
                })}
              >
                Mute for 8 hours
              </button>

              <button
                type="button"
                className="pgs-button"
                disabled={busy}
                onClick={() => void run({
                  action: "unmute",
                })}
              >
                Unmute
              </button>
            </div>
          ) : null}
        </div>

        {details?.role === "admin" ? (
          <div className="pgs-row">
            <button
              type="button"
              className="pgs-setting-trigger"
              disabled={busy}
              aria-expanded={expandedSetting === "permissions"}
              onClick={() => {
                setEditingName(false);
                setExpandedSetting(
                  expandedSetting === "permissions"
                    ? null : "permissions"
                );
              }}
            >
              {settingIcon("shield")}

              <span className="pgs-setting-label">
                Who can invite members?
                <span
                  className="pgs-muted"
                  style={{ display: "block", marginTop: 3 }}
                >
                  {details.admin_only
                    ? "Administrators only"
                    : "All members"}
                </span>
              </span>

              {settingIcon("chevron")}
            </button>

            {expandedSetting === "permissions" ? (
              <div className="pgs-setting-content">
                <button
                  type="button"
                  className="pgs-button"
                  disabled={busy}
                  aria-pressed={!details.admin_only}
                  onClick={() => void saveInvitationMode(false)}
                >
                  {!details.admin_only ? "✓ " : ""}
                  All members
                </button>

                <button
                  type="button"
                  className="pgs-button"
                  disabled={busy}
                  aria-pressed={details.admin_only}
                  onClick={() => void saveInvitationMode(true)}
                >
                  {details.admin_only ? "✓ " : ""}
                  Administrators only
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div style={{ paddingTop: 8 }}>
          <div className="pgs-members-heading">
            <strong style={{ fontSize: 14 }}>
              Members ({members.length})
            </strong>

            {details?.can_add_members &&
              details.member_count < 50 ? (
              <div className="pgs-add-picker">
                <ParachatGroupCreate
                  conversationId={conversationId}
                  existingMemberIds={[
                    ...members.map((member) => member.user_id),
                    ...pendingMembers.map(
                      (item) => item.invited_user_id
                    ),
                  ]}
                  onAdded={() => {
                    setPendingRefresh((previous) => previous + 1);
                    onRefresh();
                  }}
                  disabled={busy}
                />
              </div>
            ) : null}
          </div>

          {details?.member_count === 50 ? (
            <p className="pgs-muted">50-member limit reached.</p>
          ) : !details?.can_add_members && details?.admin_only ? (
            <p className="pgs-muted">
              Only administrators can invite members.
            </p>
          ) : null}

          {members.map((member) => {
            const displayName =
              member.full_name || member.username || "Member";

            const canManage =
              admin &&
              member.role === "member" &&
              member.user_id !== userId;

            const menuOpen = memberMenu === member.user_id;

            return (
              <div
                key={member.user_id}
                style={{
                  borderBottom: "1px solid rgba(255,255,255,.08)",
                }}
              >
                <div className="pgs-member">
                  <span className="pgs-member-avatar">
                    {displayName.charAt(0).toUpperCase()}

                    {member.avatar_url ? (
                      <img
                        src={member.avatar_url}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                      />
                    ) : null}
                  </span>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontWeight: 650,
                      overflowWrap: "anywhere",
                    }}>
                      {displayName}
                      {member.user_id === userId ? " (You)" : ""}
                    </div>

                    <div className="pgs-muted">
                      {member.role === "admin" ? "Admin" : "Member"}
                    </div>
                  </div>

                  {canManage ? (
                    <button
                      type="button"
                      className="pgs-round"
                      aria-label={"Manage " + displayName}
                      aria-expanded={menuOpen}
                      disabled={busy}
                      onClick={() => setMemberMenu(
                        menuOpen ? null : member.user_id
                      )}
                    >
                      ⋯
                    </button>
                  ) : null}
                </div>

                {canManage && menuOpen ? (
                  <div style={{
                    display: "grid",
                    background: "#211a30",
                    borderRadius: 12,
                    marginBottom: 8,
                    padding: 4,
                  }}>
                    <button
                      type="button"
                      className="pgs-button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm("Make this member an admin?")) {
                          void run({
                            action: "promote",
                            targetUserId: member.user_id,
                          });
                        }
                      }}
                    >
                      Make admin
                    </button>

                    <button
                      type="button"
                      className="pgs-button pgs-danger"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm("Remove this member?")) {
                          void run({
                            action: "remove",
                            targetUserId: member.user_id,
                          });
                        }
                      }}
                    >
                      Remove member
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {admin ? (
          <div style={{ paddingTop: 12, paddingBottom: 12 }}>
            <div className="pgs-members-heading">
              <strong style={{ fontSize: 14 }}>
                Pending Invitations ({pendingMembers.length})
              </strong>
            </div>

            {pendingLoading ? (
              <p className="pgs-muted">
                Loading invitations...
              </p>
            ) : pendingError ? (
              <div role="alert" style={{ color: "#fca5a5" }}>
                {pendingError}
                <button
                  type="button"
                  className="pgs-button"
                  onClick={() => {
                    setPendingLoading(true);
                    setPendingRefresh((previous) => previous + 1);
                  }}
                >
                  Retry
                </button>
              </div>
            ) : pendingMembers.length === 0 ? (
              <p className="pgs-muted">
                No pending invitations.
              </p>
            ) : (
              pendingMembers.map((item) => (
                <div
                  key={item.invitation_id}
                  className="pgs-member"
                  style={{
                    borderBottom: "1px solid rgba(255,255,255,.08)",
                  }}
                >
                  <span className="pgs-member-avatar">
                    {item.invited_user_name.charAt(0).toUpperCase()}
                  </span>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontWeight: 650,
                      overflowWrap: "anywhere",
                    }}>
                      {item.invited_user_name}
                    </div>

                    <div style={{
                      color: "#bc92ef",
                      fontSize: 12,
                    }}>
                      {item.available
                        ? "Invitation pending"
                        : "Invitation unavailable"}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="pgs-button pgs-danger"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm("Cancel this invitation?")) {
                        void cancelPending(item.invitation_id);
                      }
                    }}
                  >
                    Cancel
                  </button>
                </div>
              ))
            )}
          </div>
        ) : null}

        <button
          type="button"
          className="pgs-leave"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Leave this group chat?")) {
              void run({ action: "leave" });
            }
          }}
        >
          {settingIcon("leave")}
          Leave group
        </button>

        {admin ? (
          <button
            type="button"
            className="pgs-leave"
            disabled={busy}
            onClick={() => {
              setError("");
              setConfirmDelete(true);
            }}
          >
            <svg width="20" height="20"
              viewBox="0 0 24 24"
              fill="none" stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true">
              <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>
            </svg>
            Delete Group
          </button>
        ) : null}

        {busy ? <p role="status">Updating...</p> : null}
        {status ? (
          <p role="status" style={{ color: "#c4b5fd" }}>
            {status}
          </p>
        ) : null}
        {error ? (
          <p role="alert" style={{ color: "#fca5a5" }}>
            {error}
          </p>
        ) : null}
      </div>

      {confirmDelete && admin ? (
        <div
          className="pgs-delete-overlay"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="pgs-delete-title"
          aria-describedby="pgs-delete-description"
          onKeyDown={event => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              if (!busyRef.current) setConfirmDelete(false);
            }
          }}
        >
          <div className="pgs-delete-card">
            <div className="pgs-delete-icon">
              <svg width="28" height="28"
                viewBox="0 0 24 24"
                fill="none" stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true">
                <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>
              </svg>
            </div>

            <h2 id="pgs-delete-title">Delete Group?</h2>

            <p id="pgs-delete-description">
              This will close the group chat for everyone,
              remove all members and cancel outstanding
              invitations. Members will no longer be able
              to access the conversation.
            </p>

            <strong>This action cannot be undone.</strong>

            {error ? (
              <p role="alert" style={{color: "#fca5a5"}}>
                {error}
              </p>
            ) : null}

            <button
              type="button"
              className="pgs-delete-confirm"
              disabled={busy}
              onClick={() => {
                if (admin) void run({ action: "delete" });
              }}
            >
              {busy ? "Deleting..." : "Delete Group"}
            </button>

            <button
              type="button"
              className="pgs-delete-cancel"
              autoFocus
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

    </dialog>
  );
}

function GroupMessageActions({
  children,
  conversationId,
  message,
  own,
  canReply,
  onReply,
  onRefresh,
}: {
  children: ReactNode;
  conversationId: string;
  message: GroupChatMessage;
  own: boolean;
  canReply: boolean;
  onReply: () => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [operation, setOperation] =
    useState<"edit" | "delete" | "share" | null>(null);
  const [editBody, setEditBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const canModify =
    own &&
    Boolean(message.sender_id) &&
    message.message_type !== "system" &&
    !message.system_event;

  const canEdit =
    canModify && message.message_type === "text";

  const [shareRecipients, setShareRecipients] =
    useState<GroupShareRecipient[]>([]);
  const [shareSearch, setShareSearch] = useState("");
  const [shareStatus, setShareStatus] = useState("");

  const canShare =
    (
      message.message_type === "text" ||
      message.message_type === "photo"
    ) &&
    Boolean(message.sender_id) &&
    !message.system_event;

  async function openShare() {
    if (!canShare || busy) return;

    setOperation("share");
    setShareRecipients([]);
    setShareSearch("");
    setShareStatus("");
    setActionError("");
    setBusy(true);

    try {
      const recipients = await getGroupShareRecipients(
        conversationId,
        message.id
      );
      setShareRecipients(recipients);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to load recipients."
      );
    } finally {
      setBusy(false);
    }
  }

  async function shareToRecipient(
    recipient: GroupShareRecipient
  ) {
    if (!canShare || busy) return;

    setBusy(true);
    setActionError("");

    try {
      if (message.message_type === "photo") {
        await shareGroupPhotoToDirect(
          conversationId,
          message.id,
          recipient.destination_id
        );
      } else {
        await shareGroupTextToDirect(
          conversationId,
          message.id,
          recipient.destination_id
        );
      }

      setShareStatus(
        (message.message_type === "photo"
          ? "Photograph shared with "
          : "Message shared with ") +
        recipient.full_name
      );
      setOperation(null);
      setOpen(false);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to share this message."
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!canEdit || busy || !editBody.trim()) return;

    setBusy(true);
    setActionError("");

    try {
      await editGroupChatMessage(
        conversationId,
        message.id,
        editBody
      );
      setOperation(null);
      setOpen(false);
      onRefresh();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to edit message."
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!canModify || busy) return;

    setBusy(true);
    setActionError("");

    try {
      await deleteGroupChatMessage(
        conversationId,
        message.id
      );
      setOperation(null);
      setOpen(false);
      onRefresh();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to delete message."
      );
    } finally {
      setBusy(false);
    }
  }

  const [mobile, setMobile] = useState(false);
  const [anchor, setAnchor] = useState({
    top: 80,
    left: 16,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const actionStyle: React.CSSProperties = mobile
    ? messageOptionButtonStyle
    : {
        ...messageDesktopOptionButtonStyle,
        minHeight: 34,
        padding: "8px 10px",
        border: 0,
        borderRadius: 6,
        background: "transparent",
        textAlign: "left",
        fontSize: 13,
      };

  function showMenu() {
    if (busy || message.message_type === "system" ||
        message.system_event) return;

    setOperation(null);
    setActionError("");
    const rect =
      triggerRef.current?.getBoundingClientRect();

    if (!rect) return;

    setMobile(window.innerWidth <= 980);

    setAnchor({
      top: rect.bottom + 8,
      left: Math.max(
        12,
        Math.min(
          rect.right - 224,
          window.innerWidth - 236
        )
      ),
    });

    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;

    function close(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    function resize() {
      setOpen(false);
    }

    document.addEventListener("keydown", close);
    window.addEventListener("resize", resize);

    return () => {
      document.removeEventListener("keydown", close);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  useEffect(() => {
    if (!open || mobile || !menuRef.current) return;

    const menu = menuRef.current;

    const observer = new ResizeObserver(() => {
      const rect =
        triggerRef.current?.getBoundingClientRect();

      if (!rect) return;

      const height = menu.offsetHeight;
      const below = rect.bottom + 8;

      setAnchor({
        top: below + height <= window.innerHeight - 12
          ? below
          : Math.max(12, rect.top - height - 8),
        left: Math.max(
          12,
          Math.min(
            rect.right - menu.offsetWidth,
            window.innerWidth - menu.offsetWidth - 12
          )
        ),
      });
    });

    observer.observe(menu);

    return () => observer.disconnect();
  }, [open, mobile]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: own ? "flex-end" : "flex-start",
        maxWidth: "100%",
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <ParachatMessageControls
        own={own}
        counts={message.reactions?.counts}
        mine={message.reactions?.mine}
        menuOpen={open}
        moreButtonRef={triggerRef}
        onMore={() =>
          open ? setOpen(false) : showMenu()
        }
        onReply={canReply ? () => {
          setOpen(false);
          onReply();
        } : undefined}
        onReact={async (reaction) => {
          await setGroupChatReaction(
            conversationId,
            message.id,
            reaction
          );
          onRefresh();
        }}
      >
        {children}
      </ParachatMessageControls>



      {shareStatus ? (
        <span role="status" style={{
          color: "#bc92ef",
          fontSize: 12,
          padding: "4px 0",
        }}>
          {shareStatus}
        </span>
      ) : null}

      {open ? createPortal(
        <>
          <button
            type="button"
            aria-label="Close message options"
            onClick={() => setOpen(false)}
            style={mobile
              ? messageOptionsOverlayBackdropStyle
              : messageOptionsDesktopBackdropStyle}
          />

          <div
            ref={menuRef}
            role={mobile || operation ? "dialog" : "menu"}
            aria-modal={mobile ? true : undefined}
            aria-label="Message options"
            style={mobile
              ? messageOptionsActionSheetStyle
              : {
                  ...messageOptionsDesktopPopoverStyle,
                  ...(operation ? {} : {
                    width: 190,
                    padding: 5,
                    gap: 2,
                  }),
                  top: anchor.top,
                  left: anchor.left,
                }}
          >
            {mobile ? (
              <div style={mobileMessageOptionsHeaderStyle}>
                <span style={mobileMessageOptionsHandleStyle} />
                <span style={mobileMessageOptionsTitleStyle}>
                  Message options
                </span>
              </div>
            ) : null}
          {operation === "share" ? (
            <div style={{
              display: "grid",
              gap: 10,
              padding: 10,
            }}>
              <strong>Share to Parachat</strong>

              <span style={{
                fontSize: 13,
                color: "#cbd5e1",
              }}>
                Choose an authorized friend to forward
                this {message.message_type === "photo"
                  ? "photograph"
                  : "message"}.
              </span>

              <input
                aria-label="Search recipients"
                placeholder="Search friends..."
                value={shareSearch}
                disabled={busy}
                onChange={(event) =>
                  setShareSearch(event.target.value)
                }
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid rgba(255,255,255,.15)",
                  background: "#111827",
                  color: "#fff",
                }}
              />

              <div style={{
                display: "grid",
                gap: 6,
                maxHeight: 260,
                overflowY: "auto",
              }}>
                {busy ? (
                  <span role="status">Please wait...</span>
                ) : shareRecipients.length === 0 ? (
                  <span style={{
                    fontSize: 13,
                    color: "#9ca3af",
                  }}>
                    No eligible Parachat recipients.
                  </span>
                ) : shareRecipients.filter((recipient) =>
                  (
                    recipient.full_name + " " +
                    (recipient.username || "")
                  ).toLowerCase().includes(
                    shareSearch.trim().toLowerCase()
                  )
                ).map((recipient) => (
                  <button
                    key={recipient.user_id}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void shareToRecipient(recipient)
                    }
                    style={{
                      ...actionStyle,
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      textAlign: "left",
                    }}
                  >
                    {recipient.avatar_url ? (
                      <img
                        src={recipient.avatar_url}
                        alt=""
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: "50%",
                          objectFit: "cover",
                        }}
                      />
                    ) : (
                      <span style={{
                        width: 34,
                        height: 34,
                        borderRadius: "50%",
                        background: "#7c3aed",
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                      }}>
                        {recipient.full_name
                          .charAt(0).toUpperCase()}
                      </span>
                    )}

                    <span>{recipient.full_name}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : operation === "edit" ? (
            <div style={{
              display: "grid",
              gap: 10,
              padding: 10,
            }}>
              <strong>Edit Message</strong>

              <textarea
                aria-label="Edit message"
                value={editBody}
                maxLength={4000}
                rows={4}
                disabled={busy}
                onChange={(event) =>
                  setEditBody(event.target.value)
                }
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: 12,
                  borderRadius: 12,
                  border: "1px solid rgba(255,255,255,.15)",
                  background: "#111827",
                  color: "#ffffff",
                  fontSize: 14,
                  resize: "vertical",
                }}
              />

              <button
                type="button"
                style={actionStyle}
                disabled={busy || !editBody.trim()}
                onClick={() => void saveEdit()}
              >
                {busy ? "Saving..." : "Save Changes"}
              </button>
            </div>
          ) : operation === "delete" ? (
            <div style={{
              display: "grid",
              gap: 10,
              padding: 10,
            }}>
              <strong>Delete Message?</strong>

              <span style={{
                fontSize: 13,
                color: "#cbd5e1",
              }}>
                This message will be removed from the
                group conversation. This cannot be undone.
              </span>

              <button
                type="button"
                disabled={busy}
                style={{
                  ...actionStyle,
                  color: "#fca5a5",
                }}
                onClick={() => void confirmDelete()}
              >
                {busy ? "Deleting..." : "Delete Message"}
              </button>
            </div>
          ) : (
            <>


          {canShare ? (
            <button
              type="button"
              style={actionStyle}
              onClick={() => void openShare()}
            >
              Share to Parachat
            </button>
          ) : null}

          {canEdit ? (
            <button
              type="button"
              style={actionStyle}
              onClick={() => {
                setEditBody(message.body);
                setActionError("");
                setOperation("edit");
              }}
            >
              Edit Message
            </button>
          ) : null}

          {canModify ? (
            <button
              type="button"
              style={{
                ...actionStyle,
                color: "#fca5a5",
              }}
              onClick={() => {
                setActionError("");
                setOperation("delete");
              }}
            >
              Delete Message
            </button>
          ) : null}

          {!own && message.sender_id ? (
            <GroupMessageReport
              conversationId={conversationId}
              messageId={message.id}
            />
          ) : null}
            </>
          )}

          {actionError ? (
            <div role="alert" style={{
              padding: 10,
              fontSize: 12,
              color: "#fca5a5",
            }}>
              {actionError}
            </div>
          ) : null}

            {mobile || operation ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOperation(null);
                setActionError("");
                setOpen(false);
              }}
              style={mobile
                ? messageCancelOptionButtonStyle
                : messageDesktopCancelOptionButtonStyle}
            >
              Cancel
            </button>
            ) : null}
          </div>
        </>,
        document.body
      ) : null}
    </div>
  );
}


function GroupMessageReport({
  conversationId,
  messageId,
}: {
  conversationId: string;
  messageId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);

  async function submitReport() {
    if (busyRef.current || reported) return;

    const reason = window.prompt(
      "Report this message to Parapost moderation. " +
      "The reported message and your reason will be " +
      "shared with authorized moderation staff.",
      ""
    );

    if (!reason?.trim()) return;

    if (Array.from(reason.trim()).length > 160) {
      setError("Please use 160 characters or fewer.");
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setError("");

    try {
      await reportGroupChatMessage(
        conversationId,
        messageId,
        reason
      );

      setReported(true);
    } catch {
      setError("Unable to submit report.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 2 }}>
      <button
        type="button"
        disabled={busy || reported}
        onClick={() => void submitReport()}
        style={{
          background: "transparent",
          border: 0,
          color: reported ? "#b5dfbc" : "#d0c2df",
          fontSize: 11,
          padding: "3px 5px",
          cursor: reported ? "default" : "pointer",
        }}
      >
        {reported
          ? "Reported"
          : busy
            ? "Reporting..."
            : "Report"}
      </button>

      {error ? (
        <small style={{ color: "#ffaaaa" }}>
          {error}
        </small>
      ) : null}
    </div>
  );
}


const chatHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "14px",
  padding: "14px 18px",
  borderBottom: "1px solid rgba(255,255,255,0.10)",
  background:
    "linear-gradient(135deg, rgba(17,24,39,0.96), rgba(88,28,135,0.34), rgba(8,12,18,0.96))",
};

const messagesAreaStyle: React.CSSProperties = {
  minHeight: 0,
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehavior: "contain",
  padding: "18px",
};


export function AuthenticatedGroupConversation({
  conversationId,
  renderControls,
}: {
  conversationId: string;
  renderControls: GroupComposerControls;
}) {

  const [userId, setUserId] =
    useState<string | null>(null);

  useEffect(() => {
    if (!groupChatEnabled()) return;

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((_event, session) => {
        setUserId(
          session?.user && !session.user.is_anonymous
            ? session.user.id
            : null
        );
      });

    return () => subscription.unsubscribe();
  }, []);

  if (!groupChatEnabled() || !userId) {
    return (
      <div style={{ padding: 16 }}>
        <Link href="/messages">Back to Parachat</Link>
        <p>Group conversation unavailable.</p>
      </div>
    );
  }

  return (
    <GroupConversation
      key={`${userId}:${conversationId}`}
      userId={userId}
      conversationId={conversationId}
      renderControls={renderControls}
    />
  );
}


const dateDividerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "center",
  margin: "6px 0",
  color: "#9ca3af",
  fontSize: "12px",
  fontWeight: 800,
};

const messageRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-end",
  gap: "8px",
};

const smallAvatarStyle: React.CSSProperties = {
  width: "30px",
  height: "30px",
  borderRadius: "50%",
  background: "rgba(255,255,255,0.07)",
  display: "grid",
  placeItems: "center",
  color: "#f9fafb",
  fontSize: "12px",
  fontWeight: 900,
  flexShrink: 0,
  overflow: "hidden",
};

const smallAvatarImageStyle: React.CSSProperties = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  display: "block",
  opacity: 1,
  filter: "none",
  mixBlendMode: "normal",
};

const bubbleWrapStyle: React.CSSProperties = {
  maxWidth: "min(700px, 78%)",
  display: "flex",
  flexDirection: "column",
  gap: "2px",
};

const myBubbleStyle: React.CSSProperties = {
  color: "#ffffff",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  background: "#8640df",
  borderRadius: "20px",
  padding: "8px 13px",
  lineHeight: 1.45,
  boxShadow: "none",
};

const theirBubbleStyle: React.CSSProperties = {
  color: "#f9fafb",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  background: "#292b33",
  border: "none",
  borderRadius: "20px",
  padding: "8px 13px",
  lineHeight: 1.45,
};

const messageTimeStyle: React.CSSProperties = {
  padding: "0 4px",
  color: "#9ca3af",
  fontSize: "11px",
  fontWeight: 500,
};

const messageMetaRowStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: "4px",
  padding: "0 2px",
  minHeight: "14px",
};

const messageOptionsButtonStyle: React.CSSProperties = {
  width: "22px",
  height: "20px",
  border: "1px solid transparent",
  borderRadius: "999px",
  background: "transparent",
  color: "#9ca3af",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontWeight: 950,
  cursor: "pointer",
  lineHeight: 1,
  padding: 0,
};

const messageOptionsMenuStyle: React.CSSProperties = {
  position: "absolute",
  right: 0,
  bottom: "24px",
  zIndex: 55,
  minWidth: "168px",
  borderRadius: "13px",
  border: "1px solid rgba(255,255,255,0.12)",
  background: "rgba(7,10,16,0.98)",
  boxShadow: "0 14px 34px rgba(0,0,0,0.44)",
  padding: "6px",
  backdropFilter: "blur(16px)",
};

const composerRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  width: "100%",
  minWidth: 0,
};

const composerInputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  boxSizing: "border-box",
  minHeight: "44px",
  maxHeight: "130px",
  resize: "none",
  overflowY: "hidden",
  borderRadius: "18px",
  border: "1px solid rgba(255,255,255,0.12)",
  background: "rgba(255,255,255,0.065)",
  color: "#ffffff",
  outline: "none",
  padding: "12px 14px",
  lineHeight: 1.45,
  fontSize: "14px",
};

const sendButtonStyle: React.CSSProperties = {
  flexShrink: 0,
  minHeight: "44px",
  borderRadius: "999px",
  border: "1px solid rgba(168,85,247,0.55)",
  background: "linear-gradient(135deg, #a855f7, #7c3aed)",
  color: "#ffffff",
  padding: "0 18px",
  fontWeight: 950,
};


const messageOptionsOverlayBackdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 2147483000,
  border: "none",
  background: "rgba(0,0,0,0.32)",
  padding: 0,
  cursor: "pointer",
};


const messageOptionsDesktopBackdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 2147483000,
  border: "none",
  background: "transparent",
  padding: 0,
  cursor: "default",
};


const messageOptionsActionSheetStyle: React.CSSProperties = {
  position: "fixed",
  left: "max(12px, env(safe-area-inset-left))",
  right: "max(12px, env(safe-area-inset-right))",
  bottom: "calc(12px + env(safe-area-inset-bottom))",
  zIndex: 2147483001,
  borderRadius: "24px",
  border: "1px solid rgba(255,255,255,0.14)",
  background: "linear-gradient(180deg, rgba(15,23,42,0.98), rgba(7,10,16,0.99))",
  boxShadow: "0 -18px 44px rgba(0,0,0,0.52)",
  padding: "8px",
  backdropFilter: "blur(18px)",
  WebkitBackdropFilter: "blur(18px)",
};


const messageOptionsDesktopPopoverStyle: React.CSSProperties = {
  position: "fixed",
  zIndex: 2147483001,
  width: "210px",
  borderRadius: "16px",
  border: "1px solid rgba(255,255,255,0.14)",
  background: "linear-gradient(180deg, rgba(15,23,42,0.98), rgba(7,10,16,0.99))",
  boxShadow: "0 18px 44px rgba(0,0,0,0.50), 0 0 24px rgba(168,85,247,0.12)",
  padding: "7px",
  backdropFilter: "blur(18px)",
  WebkitBackdropFilter: "blur(18px)",
};


const mobileMessageOptionsHeaderStyle: React.CSSProperties = {
  display: "grid",
  placeItems: "center",
  gap: "8px",
  padding: "8px 10px 10px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  marginBottom: "8px",
};


const mobileMessageOptionsHandleStyle: React.CSSProperties = {
  width: "42px",
  height: "4px",
  borderRadius: "999px",
  background: "rgba(255,255,255,0.25)",
};


const mobileMessageOptionsTitleStyle: React.CSSProperties = {
  color: "#f9fafb",
  fontSize: "13px",
  fontWeight: 950,
  letterSpacing: "-0.01em",
};


const messageOptionButtonStyle: React.CSSProperties = {
  width: "100%",
  border: "1px solid rgba(255,255,255,0.10)",
  background: "rgba(255,255,255,0.055)",
  color: "#f3e8ff",
  borderRadius: "10px",
  padding: "7px 9px",
  textAlign: "left",
  fontWeight: 900,
  fontSize: "11px",
  cursor: "pointer",
  marginBottom: "5px",
};


const messageDesktopOptionButtonStyle: React.CSSProperties = {
  ...messageOptionButtonStyle,
  borderRadius: "11px",
  padding: "10px 11px",
  fontSize: "12px",
  marginBottom: "6px",
  background: "rgba(255,255,255,0.045)",
};


const messageCancelOptionButtonStyle: React.CSSProperties = {
  width: "100%",
  border: "1px solid rgba(255,255,255,0.10)",
  background: "rgba(255,255,255,0.035)",
  color: "#e5e7eb",
  borderRadius: "10px",
  padding: "8px 9px",
  textAlign: "center",
  fontWeight: 950,
  fontSize: "11px",
  cursor: "pointer",
};


const messageDesktopCancelOptionButtonStyle: React.CSSProperties = {
  ...messageDesktopOptionButtonStyle,
  marginBottom: 0,
  textAlign: "center",
  color: "#d1d5db",
};


const headerTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: "19px",
  fontWeight: 950,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};


const headerSubtitleStyle: React.CSSProperties = {
  color: "#9ca3af",
  fontSize: "13px",
  marginTop: "3px",
};


const headerLeftStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  minWidth: 0,
};


const headerActionsStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: "8px",
  flexShrink: 0,
  flexWrap: "wrap",
};


const mobileBackButtonStyle: React.CSSProperties = {
  display: "none",
  width: "44px",
  height: "44px",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "999px",
  border: "1px solid rgba(255,255,255,0.12)",
  background: "rgba(255,255,255,0.06)",
  color: "#ffffff",
  fontSize: "18px",
  cursor: "pointer",
  flexShrink: 0,
};


const closeChatButtonStyle: React.CSSProperties = {
  width: "44px",
  height: "44px",
  borderRadius: "999px",
  border: "1px solid rgba(255,255,255,0.14)",
  background: "rgba(255,255,255,0.075)",
  color: "#ffffff",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "22px",
  lineHeight: 1,
  fontWeight: 950,
  cursor: "pointer",
  flexShrink: 0,
};
