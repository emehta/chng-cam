"use client";

import { useCallback, useRef, useState } from "react";

/*
 * Custom slider rather than <input type="range">, so the track, fill, and thumb
 * can be styled without adding element rules to globals.css. Interaction states
 * live in the scoped stylesheet in ChngCamera.tsx (.chng-slider*).
 */
export default function Slider({
  label,
  low,
  high,
  value,
  onChange,
}: {
  label: string;
  low: string;
  high: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const setFromClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width === 0) return;
      const next = (clientX - rect.left) / rect.width;
      onChange(Math.min(1, Math.max(0, next)));
    },
    [onChange],
  );

  const nudge = (delta: number) => onChange(Math.min(1, Math.max(0, value + delta)));
  const percent = Math.round(value * 100);

  return (
    <div className="chng-slider" data-dragging={dragging ? "true" : "false"}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
        <span style={{ fontSize: "var(--ui-type-subtitle)", fontWeight: 700, letterSpacing: "-0.01em" }}>{label}</span>
        <span className="chng-slider-value">{percent}%</span>
      </div>

      <div className="chng-slider-hints">
        <span>{low}</span>
        <span>{high}</span>
      </div>

      <div
        ref={trackRef}
        className="chng-slider-hit"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}% toward ${high}`}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          setFromClientX(event.clientX);
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          setFromClientX(event.clientX);
        }}
        onPointerUp={(event) => {
          event.currentTarget.releasePointerCapture(event.pointerId);
          setDragging(false);
        }}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
            event.preventDefault();
            nudge(-0.05);
          } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
            event.preventDefault();
            nudge(0.05);
          } else if (event.key === "Home") {
            event.preventDefault();
            onChange(0);
          } else if (event.key === "End") {
            event.preventDefault();
            onChange(1);
          }
        }}
      >
        <div className="chng-slider-track">
          <div className="chng-slider-fill" style={{ width: `${percent}%` }} />
        </div>
        <div className="chng-slider-thumb" style={{ left: `${percent}%` }} />
      </div>
    </div>
  );
}
