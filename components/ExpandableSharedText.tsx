"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
} from "react";

export default function ExpandableSharedText({
  text,
  style,
}: {
  text: string;
  style?: CSSProperties;
}) {
  const [expanded, setExpanded] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const paragraphRef = useRef<HTMLParagraphElement>(null);
  const descriptionId = useId();

  useEffect(() => {
    if (expanded) return;

    const paragraph = paragraphRef.current;
    if (!paragraph) return;

    let active = true;
    let frame = 0;

    function measure() {
      if (!active) return;

      cancelAnimationFrame(frame);

      frame = requestAnimationFrame(() => {
        if (!active || !paragraph) return;

        const overflow =
          paragraph.scrollHeight > paragraph.clientHeight + 1;

        setHasOverflow(overflow);
      });
    }

    measure();

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;

    observer?.observe(paragraph);

    window.addEventListener("resize", measure);

    void document.fonts?.ready.then(measure);

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [text, expanded]);

  return (
    <>
      <p
        id={descriptionId}
        ref={paragraphRef}
        style={{
          ...style,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          ...(expanded
            ? {}
            : {
                display: "-webkit-box",
                WebkitLineClamp: 3,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }),
        }}
      >
        {text}
      </p>

      {(hasOverflow || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={descriptionId}
          onClick={() => setExpanded(value => !value)}
          style={{
            border: 0,
            background: "transparent",
            color: "var(--parapost-accent-readable-text, #c4b5fd)",
            padding: "4px 0 8px",
            fontSize: 13,
            fontWeight: 900,
            cursor: "pointer",
          }}
        >
          {expanded ? "Show less" : "More"}
        </button>
      )}
    </>
  );
}
