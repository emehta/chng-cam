"use client";

import type { CSSProperties, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRenderer, type Renderer } from "./engine";
import Slider from "./Slider";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  SLIDERS,
  type SettingKey,
  type Settings,
} from "./settings";

type Mode = "idle" | "camera" | "video";
type Panel = "about" | "settings" | null;

/** Where the project is listed. Override with NEXT_PUBLIC_SITE_URL. */
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://vitae-tau.vercel.app";

const INK = "#111111";
const DIM = "rgba(0, 0, 0, 0.55)";
const RULE = "rgba(0, 0, 0, 0.14)";

/*
 * Scoped stylesheet. Hover/press/focus states need pseudo-elements and
 * transitions that inline styles can't express, and project rules keep custom
 * element CSS out of globals.css, so it rides along with the component (the
 * same pattern HeroRoom uses).
 */
const STYLES = `
.rfx-link, .rfx-nav {
  position: relative;
  appearance: none;
  border: none;
  background: none;
  margin: 0;
  padding: 2px 1px;
  font: inherit;
  font-size: var(--ui-type-subtitle);
  color: ${DIM};
  cursor: pointer;
  transition: color 150ms ease, transform 120ms ease;
}
.rfx-link::after, .rfx-nav::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 1.5px;
  background: currentColor;
  transform: scaleX(0);
  transform-origin: left center;
  transition: transform 260ms cubic-bezier(0.2, 0.7, 0.3, 1);
}
.rfx-link:hover, .rfx-nav:hover { color: ${INK}; }
.rfx-link:hover::after, .rfx-nav:hover::after { transform: scaleX(1); }
.rfx-link:active, .rfx-nav:active { transform: translateY(1px); }
.rfx-nav[aria-pressed="true"] { color: ${INK}; }
.rfx-nav[aria-pressed="true"]::after { transform: scaleX(1); }
.rfx-link--strong { color: ${INK}; font-weight: 700; }
.rfx-link--strong::after { transform: scaleX(1); }
.rfx-link:focus-visible, .rfx-nav:focus-visible {
  outline: 2px solid ${INK};
  outline-offset: 4px;
  border-radius: var(--ui-radius-xs);
}

@keyframes rfx-panel-in {
  from { opacity: 0; transform: translateY(-8px); }
  to { opacity: 1; transform: translateY(0); }
}
.rfx-panel { animation: rfx-panel-in 200ms cubic-bezier(0.2, 0.7, 0.3, 1); }

.rfx-slider { display: flex; flex-direction: column; gap: 6px; }
.rfx-slider-value {
  font-size: var(--ui-type-body-sm);
  font-variant-numeric: tabular-nums;
  color: ${DIM};
  opacity: 0;
  transition: opacity 160ms ease;
}
.rfx-slider:hover .rfx-slider-value,
.rfx-slider[data-dragging="true"] .rfx-slider-value { opacity: 1; }
.rfx-slider-hints {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: var(--ui-type-body-sm);
  color: ${DIM};
}
.rfx-slider-hit {
  position: relative;
  display: flex;
  align-items: center;
  height: 22px;
  margin-top: 2px;
  cursor: pointer;
  touch-action: none;
  outline: none;
}
.rfx-slider-track {
  width: 100%;
  height: 3px;
  border-radius: var(--ui-radius-round);
  background: rgba(0, 0, 0, 0.14);
  overflow: hidden;
}
.rfx-slider-fill {
  height: 100%;
  background: ${INK};
  border-radius: var(--ui-radius-round);
  transition: width 90ms linear;
}
.rfx-slider-thumb {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: var(--ui-radius-round);
  background: ${INK};
  transform: translate(-50%, -50%);
  transition: transform 160ms cubic-bezier(0.2, 0.7, 0.3, 1), box-shadow 160ms ease, left 90ms linear;
  pointer-events: none;
}
.rfx-slider:hover .rfx-slider-thumb { transform: translate(-50%, -50%) scale(1.18); }
.rfx-slider[data-dragging="true"] .rfx-slider-thumb {
  transform: translate(-50%, -50%) scale(1.3);
  box-shadow: 0 0 0 6px rgba(0, 0, 0, 0.09);
}
.rfx-slider-hit:focus-visible .rfx-slider-thumb {
  box-shadow: 0 0 0 4px rgba(0, 0, 0, 0.18);
}
@media (prefers-reduced-motion: reduce) {
  .rfx-link, .rfx-nav, .rfx-link::after, .rfx-nav::after,
  .rfx-panel, .rfx-slider-thumb, .rfx-slider-fill, .rfx-slider-value {
    transition: none;
    animation: none;
  }
}
`;

const RECORDER_MIME_TYPES = [
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
  "video/mp4",
];

function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  return RECORDER_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function cameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Camera access was blocked. Allow it in your browser’s address bar, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No camera was found on this device.";
  }
  if (name === "NotReadableError") {
    return "The camera is already in use by another app.";
  }
  return "The camera could not be started.";
}

function ActionLink({
  onClick,
  strong = false,
  children,
}: {
  onClick: () => void;
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={strong ? "rfx-link rfx-link--strong" : "rfx-link"}
    >
      {children}
    </button>
  );
}

function NavButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="rfx-nav">
      {children}
    </button>
  );
}

const panelStyle: CSSProperties = {
  position: "absolute",
  top: 0,
  right: 0,
  width: "min(340px, 86vw)",
  maxHeight: "min(720px, calc(100dvh - 96px))",
  overflowY: "auto",
  padding: "26px 28px 30px",
  borderLeft: `1px solid ${RULE}`,
  borderBottom: `1px solid ${RULE}`,
  background: "rgba(255, 255, 255, 0.94)",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 18px 44px rgba(0, 0, 0, 0.10)",
};

export default function Reflections() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [mode, setMode] = useState<Mode>("idle");
  const [panel, setPanel] = useState<Panel>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);

  // Kept in a ref so the renderer effect can read the latest settings without
  // re-creating the renderer on every slider move.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const hydratedRef = useRef(false);

  /* ── Settings: load once on mount, persist on change ── */
  useEffect(() => {
    setSettings(loadSettings());
    hydratedRef.current = true;
  }, []);

  useEffect(() => {
    rendererRef.current?.setSettings(settings);
    if (hydratedRef.current) saveSettings(settings);
  }, [settings]);

  /* ── Renderer lifecycle ── */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: Renderer;
    try {
      renderer = createRenderer(canvas);
    } catch {
      setError("This browser can’t render the canvas needed for Reflections.");
      return;
    }

    rendererRef.current = renderer;
    renderer.setSettings(settingsRef.current);
    renderer.resize();
    renderer.start();

    const observer = new ResizeObserver(() => renderer.resize());
    observer.observe(canvas);

    return () => {
      observer.disconnect();
      renderer.stop();
      rendererRef.current = null;
    };
  }, []);

  const releaseSource = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
      video.removeAttribute("src");
      video.load();
    }
    rendererRef.current?.setSource(null);
  }, []);

  /* Stop everything on unmount, including the live camera. */
  useEffect(() => releaseSource, [releaseSource]);

  const startCamera = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });

      releaseSource();
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      video.loop = false;
      await video.play();

      rendererRef.current?.clear();
      rendererRef.current?.setSource({ el: video, mirror: true });
      setMode("camera");
    } catch (err) {
      setError(cameraErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [releaseSource]);

  const playFile = useCallback(
    async (file: File) => {
      setError(null);
      setBusy(true);
      try {
        releaseSource();
        const url = URL.createObjectURL(file);
        objectUrlRef.current = url;

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = null;
        video.src = url;
        video.loop = true;
        await video.play();

        rendererRef.current?.clear();
        rendererRef.current?.setSource({ el: video, mirror: false });
        setMode("video");
      } catch {
        setError("That video couldn’t be played. Try an MP4 or WebM file.");
        setMode("idle");
      } finally {
        setBusy(false);
      }
    },
    [releaseSource],
  );

  /* ── Recording the rendered canvas ── */
  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
  }, []);

  const startRecording = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined") {
      setError("This browser doesn’t support recording.");
      return;
    }

    const mimeType = pickRecorderMime();
    let recorder: MediaRecorder;
    try {
      const stream = canvas.captureStream(30);
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      setError("This browser doesn’t support recording.");
      return;
    }

    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const type = recorder.mimeType || "video/webm";
      const blob = new Blob(chunksRef.current, { type });
      chunksRef.current = [];
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `reflections.${type.includes("mp4") ? "mp4" : "webm"}`;
      link.click();
      URL.revokeObjectURL(url);
      recorderRef.current = null;
      setRecording(false);
    };

    recorderRef.current = recorder;
    recorder.start();
    setRecording(true);
  }, []);

  useEffect(() => {
    return () => {
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    };
  }, []);

  /* ── Escape closes the open panel ── */
  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);

  const setSetting = (key: SettingKey, value: number) =>
    setSettings((current) => ({ ...current, [key]: value }));

  const live = mode !== "idle";

  return (
    <div
      style={{
        position: "relative",
        flex: 1,
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: "#ffffff",
        color: INK,
      }}
    >
      <style>{STYLES}</style>

      <canvas
        ref={canvasRef}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}
      />

      {/* Source element, decoded for the canvas and never shown. */}
      <video
        ref={videoRef}
        muted
        playsInline
        aria-hidden="true"
        style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
      />

      <input
        ref={fileInputRef}
        type="file"
        aria-label="Choose a reflection video"
        accept="video/*"
        style={{ display: "none" }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void playFile(file);
          event.target.value = "";
        }}
      />

      {/* ── Top bar ── */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          padding: "18px 24px",
          zIndex: 2,
        }}
      >
        {/*
          Standalone, this is the only page, so the title links back to where
          the project is listed rather than to an in-app route.
        */}
        <a
          href={`${SITE_URL}/#projects`}
          style={{
            fontSize: "var(--ui-type-title-sm)",
            fontWeight: 600,
            letterSpacing: "-0.02em",
            color: INK,
            textDecoration: "none",
          }}
        >
          Reflections
        </a>
        <nav style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <NavButton active={panel === "about"} onClick={() => setPanel(panel === "about" ? null : "about")}>
            About
          </NavButton>
          <NavButton
            active={panel === "settings"}
            onClick={() => setPanel(panel === "settings" ? null : "settings")}
          >
            Settings
          </NavButton>
        </nav>
      </div>

      {/* ── Idle state: heading, subtext, then the source controls right beneath it ── */}
      {!live ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 14,
            padding: 24,
            textAlign: "center",
            pointerEvents: "none",
          }}
        >
          <p style={{ margin: 0, fontSize: "clamp(20px, 3vw, 26px)", fontWeight: 700, letterSpacing: "-0.02em" }}>
            Only what moves is drawn.
          </p>
          <p style={{ margin: 0, maxWidth: 460, fontSize: "var(--ui-type-subtitle)", lineHeight: 1.55, color: DIM }}>
            Turn on your camera or load a video. Everything is processed on your device. Nothing is
            uploaded.
          </p>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: 26,
              marginTop: 10,
              pointerEvents: "auto",
            }}
          >
            <ActionLink strong onClick={() => void startCamera()}>
              {busy ? "Starting…" : "Turn On Camera"}
            </ActionLink>
            <ActionLink onClick={() => fileInputRef.current?.click()}>Upload a Video</ActionLink>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          style={{
            position: "absolute",
            left: "50%",
            bottom: 84,
            transform: "translateX(-50%)",
            maxWidth: "min(520px, 90vw)",
            padding: "10px 14px",
            borderRadius: "var(--ui-radius-sm)",
            border: `1px solid ${RULE}`,
            background: "rgba(255, 255, 255, 0.96)",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.10)",
            fontSize: "var(--ui-type-body)",
            lineHeight: 1.5,
            textAlign: "center",
            zIndex: 3,
          }}
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {/* ── Live controls: recording + source switching, pinned to the bottom ── */}
      {live ? (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "center",
            gap: 26,
            padding: "22px 24px",
            zIndex: 2,
          }}
        >
          <ActionLink strong onClick={() => (recording ? stopRecording() : startRecording())}>
            {recording ? "Stop Recording" : "Start Recording"}
          </ActionLink>

          <ActionLink onClick={() => fileInputRef.current?.click()}>Upload a Video</ActionLink>

          {mode === "video" ? (
            <ActionLink onClick={() => void startCamera()}>Use Camera</ActionLink>
          ) : null}
        </div>
      ) : null}

      {/* ── About ── */}
      {panel === "about" ? (
        <div className="rfx-panel" style={{ ...panelStyle, top: 60, zIndex: 4 }}>
          <h2 style={{ margin: "0 0 12px", fontSize: "var(--ui-type-title-sm)", fontWeight: 700, letterSpacing: "-0.02em" }}>
            About Reflections
          </h2>
          <p style={{ margin: "0 0 12px", fontSize: "var(--ui-type-body)", lineHeight: 1.6, color: "rgba(0, 0, 0, 0.72)" }}>
            This tool visualizes change. It compares each frame to the last and draws only where
            something moved.
          </p>
          <p style={{ margin: "0 0 12px", fontSize: "var(--ui-type-body)", lineHeight: 1.6, color: "rgba(0, 0, 0, 0.72)" }}>
            It&rsquo;s a camera that records movement rather than scenes. Leaves shifting in the wind,
            rain on pavement, the flutter of a hand, turned into studies of flicker, drift, and
            gesture. An invitation to slow down and notice what changes.
          </p>
          <p style={{ margin: 0, fontSize: "var(--ui-type-body)", lineHeight: 1.6, color: "rgba(0, 0, 0, 0.72)" }}>
            Your content stays on your device. Your camera feed and videos are processed entirely in
            your browser and never uploaded to an external server.
          </p>
        </div>
      ) : null}

      {/* ── Settings ── */}
      {panel === "settings" ? (
        <div className="rfx-panel" style={{ ...panelStyle, top: 60, zIndex: 4 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            {SLIDERS.map((slider) => (
              <Slider
                key={slider.key}
                label={slider.label}
                low={slider.low}
                high={slider.high}
                value={settings[slider.key]}
                onChange={(value) => setSetting(slider.key, value)}
              />
            ))}
            <div>
              <ActionLink onClick={() => setSettings(DEFAULT_SETTINGS)}>Reset to Defaults</ActionLink>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
