"use client";

import React from "react";

/**
 * Renders line-masked text spans matching Marksverse's SplitText line reveals
 * without requiring Club GSAP SplitText licensing.
 */
export function MaskedLines({
  lines,
  className = "",
  lineClassName = "",
}: {
  lines: string[];
  className?: string;
  lineClassName?: string;
}) {
  return (
    <span className={className}>
      {lines.map((line, i) => (
        <span key={i} className="split-mask">
          <span className={`split-line ${lineClassName}`}>{line}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * Renders character-masked spans matching Marksverse's SplitText char reveals
 * for the giant price display (`[data-price]`) and footer wordmark (`[data-wordmark]`).
 */
export function MaskedChars({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  return (
    <span className={className}>
      {Array.from(text).map((ch, i) => (
        <span key={i} className="split-char-mask">
          <span className="split-char">{ch === " " ? "\u00A0" : ch}</span>
        </span>
      ))}
    </span>
  );
}
