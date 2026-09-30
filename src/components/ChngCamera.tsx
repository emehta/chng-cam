"use client";

import type { CSSProperties, ReactNode, Ref } from "react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Camera, Moon, Record, Stop, Sun, UploadSimple, X } from "@phosphor-icons/react";
import { createRenderer, type Renderer } from "./engine";
import Slider from "./Slider";
import {
  APP_NAME,
  APPEARANCE_ATTRIBUTE,
  appearanceSnapshot,
  DEFAULT_APPEARANCE,
  DEFAULT_SETTINGS,
  loadSettings,
  PALETTES,
  saveSettings,
  SLIDERS,
  subscribeAppearance,
  writeAppearance,
  type Appearance,
  type SettingKey,
  type Settings,
} from "./settings";

type Mode = "idle" | "camera" | "video";
type Panel = "about" | "settings" | null;
type Starting = "camera" | "video" | null;

/*
 * Scoped stylesheet. Hover/press/focus states need pseudo-elements and
 * transitions that inline styles can't express, and project rules keep custom
 * element CSS out of globals.css, so it rides along with the component (the
 * same pattern HeroRoom uses). The two appearances are variables on the root,
 * so every rule below reads the same names in light and dark. Dark is keyed on
 * <html> rather than on the root itself so the pre-paint script can set it
 * before React has rendered anything; see APPEARANCE_ATTRIBUTE.
 */
const STYLES = `
.chng-root {
  --chng-paper: #ffffff;
  --chng-ink: #111111;
  --chng-dim: rgba(0, 0, 0, 0.55);
  --chng-body: rgba(0, 0, 0, 0.72);
  --chng-rule: rgba(0, 0, 0, 0.14);
  --chng-panel: rgba(255, 255, 255, 0.94);
  --chng-shadow: rgba(0, 0, 0, 0.10);
  --chng-halo: rgba(0, 0, 0, 0.09);
  --chng-focus-halo: rgba(0, 0, 0, 0.18);
  --chng-scrim: rgba(255, 255, 255, 0.5);
  color-scheme: light;
  background: var(--chng-paper);
  color: var(--chng-ink);
}
html[${APPEARANCE_ATTRIBUTE}="dark"] .chng-root {
  --chng-paper: #000000;
  --chng-ink: #f5f5f5;
  --chng-dim: rgba(255, 255, 255, 0.58);
  --chng-body: rgba(255, 255, 255, 0.76);
  --chng-rule: rgba(255, 255, 255, 0.16);
  --chng-panel: rgba(14, 14, 14, 0.94);
  --chng-shadow: rgba(0, 0, 0, 0.6);
  --chng-halo: rgba(255, 255, 255, 0.12);
  --chng-focus-halo: rgba(255, 255, 255, 0.24);
  --chng-scrim: rgba(0, 0, 0, 0.5);
  color-scheme: dark;
}

.chng-link, .chng-nav, .chng-title {
  position: relative;
  appearance: none;
  border: none;
  background: none;
  margin: 0;
  padding: 2px 1px;
  font: inherit;
  font-size: var(--ui-type-subtitle);
  color: var(--chng-dim);
  cursor: pointer;
  transition: color 150ms ease, transform 120ms ease;
}
.chng-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.chng-link svg { flex-shrink: 0; }
.chng-link-label { position: relative; }
.chng-link-label::after, .chng-nav::after {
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
.chng-link:hover, .chng-nav:hover, .chng-title:hover { color: var(--chng-ink); }
.chng-link:hover .chng-link-label::after, .chng-nav:hover::after { transform: scaleX(1); }
.chng-link:active, .chng-nav:active, .chng-title:active { transform: translateY(1px); }
.chng-link:disabled { cursor: progress; }
.chng-nav[aria-pressed="true"] { color: var(--chng-ink); }
.chng-nav[aria-pressed="true"]::after { transform: scaleX(1); }
.chng-link--strong { color: var(--chng-ink); font-weight: 700; }
.chng-link--strong .chng-link-label::after { transform: scaleX(1); }
.chng-title {
  font-size: var(--ui-type-title-sm);
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--chng-ink);
}
.chng-link:focus-visible, .chng-nav:focus-visible, .chng-title:focus-visible,
.chng-mode:focus-visible, .chng-close:focus-visible {
  outline: 2px solid var(--chng-ink);
  outline-offset: 4px;
  border-radius: var(--ui-radius-xs);
}

@keyframes chng-starting {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.chng-link[data-starting="true"] svg { animation: chng-starting 1s ease-in-out infinite; }

/* Fades rather than vanishing when a source starts, then leaves the tab order. */
.chng-intro {
  transition: opacity 220ms ease;
}
.chng-intro[data-leaving="true"] {
  opacity: 0;
  visibility: hidden;
  transition: opacity 220ms ease, visibility 0s linear 220ms;
}

@keyframes chng-panel-in {
  from { opacity: 0; transform: translateY(-8px); }
  to { opacity: 1; transform: translateY(0); }
}
.chng-panel { animation: chng-panel-in 200ms cubic-bezier(0.2, 0.7, 0.3, 1); }

@keyframes chng-scrim-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes chng-card-in {
  from { opacity: 0; transform: translateY(10px) scale(0.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.chng-scrim { animation: chng-scrim-in 180ms ease; }
.chng-card { animation: chng-card-in 240ms cubic-bezier(0.2, 0.7, 0.3, 1); }

.chng-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin: -6px -8px 0 0;
  padding: 0;
  border: none;
  background: none;
  color: var(--chng-dim);
  cursor: pointer;
  transition: color 150ms ease;
}
.chng-close:hover { color: var(--chng-ink); }
.chng-close:focus-visible { outline-offset: 0; }

.chng-modes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.chng-mode {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 40px;
  margin: 0;
  padding: 0 12px;
  border: 1px solid var(--chng-rule);
  border-radius: var(--ui-radius-xs);
  background: none;
  font: inherit;
  font-size: var(--ui-type-body);
  font-weight: 600;
  color: var(--chng-dim);
  cursor: pointer;
  transition: color 150ms ease, border-color 150ms ease, background-color 150ms ease;
}
.chng-mode:hover { color: var(--chng-ink); border-color: var(--chng-ink); }
.chng-mode[aria-pressed="true"] {
  background: var(--chng-ink);
  border-color: var(--chng-ink);
  color: var(--chng-paper);
}

.chng-slider { display: flex; flex-direction: column; gap: 6px; }
.chng-slider-value {
  font-size: var(--ui-type-body-sm);
  font-variant-numeric: tabular-nums;
  color: var(--chng-dim);
  opacity: 0;
  transition: opacity 160ms ease;
}
.chng-slider:hover .chng-slider-value,
.chng-slider[data-dragging="true"] .chng-slider-value { opacity: 1; }
.chng-slider-hints {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: var(--ui-type-body-sm);
  color: var(--chng-dim);
}
.chng-slider-hit {
  position: relative;
  display: flex;
  align-items: center;
  height: 22px;
  margin-top: 2px;
  cursor: pointer;
  touch-action: none;
  outline: none;
}
.chng-slider-track {
  width: 100%;
  height: 3px;
  border-radius: var(--ui-radius-round);
  background: var(--chng-rule);
  overflow: hidden;
}
.chng-slider-fill {
  height: 100%;
  background: var(--chng-ink);
  border-radius: var(--ui-radius-round);
  transition: width 90ms linear;
}
.chng-slider-thumb {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: var(--ui-radius-round);
  background: var(--chng-ink);
  transform: translate(-50%, -50%);
  transition: transform 160ms cubic-bezier(0.2, 0.7, 0.3, 1), box-shadow 160ms ease, left 90ms linear;
  pointer-events: none;
}
.chng-slider:hover .chng-slider-thumb { transform: translate(-50%, -50%) scale(1.18); }
.chng-slider[data-dragging="true"] .chng-slider-thumb {
  transform: translate(-50%, -50%) scale(1.3);
  box-shadow: 0 0 0 6px var(--chng-halo);
}
.chng-slider-hit:focus-visible .chng-slider-thumb {
  box-shadow: 0 0 0 4px var(--chng-focus-halo);
}
@media (prefers-reduced-motion: reduce) {
  .chng-link, .chng-nav, .chng-title, .chng-link-label::after, .chng-nav::after,
  .chng-panel, .chng-scrim, .chng-card, .chng-intro, .chng-link svg,
  .chng-slider-thumb, .chng-slider-fill, .chng-slider-value {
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

/*
 * Asked of the camera. The finest grid the engine draws is about 330 cells
 * across (MAX_CELLS caps it on the largest screens), so 640 pixels still gives
 * every cell two of its own. A frame a quarter the size of 720p is a quarter
 * the copy each frame, since the sample canvas is read on the CPU, and many
 * cameras open their smaller modes sooner.
 */
const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 360 } },
  audio: false,
};

const ICON_SIZE = 18;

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
  icon,
  starting = false,
  disabled = false,
  children,
}: {
  onClick: () => void;
  strong?: boolean;
  icon?: ReactNode;
  starting?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-starting={starting ? "true" : "false"}
      className={strong ? "chng-link chng-link--strong" : "chng-link"}
    >
      {icon}
      <span className="chng-link-label">{children}</span>
    </button>
  );
}

function NavButton({
  active,
  onClick,
  buttonRef,
  children,
}: {
  active: boolean;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <button ref={buttonRef} type="button" onClick={onClick} aria-pressed={active} className="chng-nav">
      {children}
    </button>
  );
}

const panelStyle: CSSProperties = {
  position: "absolute",
  top: 60,
  right: 0,
  width: "min(340px, 86vw)",
  maxHeight: "min(760px, calc(100dvh - 96px))",
  overflowY: "auto",
  padding: "26px 28px 30px",
  borderLeft: "1px solid var(--chng-rule)",
  borderBottom: "1px solid var(--chng-rule)",
  background: "var(--chng-panel)",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 18px 44px var(--chng-shadow)",
  zIndex: 4,
};

const aboutParagraph: CSSProperties = {
  margin: "0 0 12px",
  fontSize: "var(--ui-type-body)",
  lineHeight: 1.6,
  color: "var(--chng-body)",
};

export default function ChngCamera() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const aboutButtonRef = useRef<HTMLButtonElement | null>(null);
  const aboutCloseRef = useRef<HTMLButtonElement | null>(null);

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [mode, setMode] = useState<Mode>("idle");
  const [panel, setPanel] = useState<Panel>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<Starting>(null);
  const [recording, setRecording] = useState(false);

  const appearance = useSyncExternalStore<Appearance>(
    subscribeAppearance,
    appearanceSnapshot,
    () => DEFAULT_APPEARANCE,
  );

  // Kept in refs so the renderer effect can read the latest values without
  // re-creating the renderer on every slider move.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;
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

  useEffect(() => {
    rendererRef.current?.setPalette(PALETTES[appearance]);
    const root = document.documentElement;
    if (appearance === "dark") root.setAttribute(APPEARANCE_ATTRIBUTE, "dark");
    else root.removeAttribute(APPEARANCE_ATTRIBUTE);
  }, [appearance]);

  /* The attribute is this page's alone; leaving takes it off. */
  useEffect(() => () => document.documentElement.removeAttribute(APPEARANCE_ATTRIBUTE), []);

  /* ── Renderer lifecycle ── */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: Renderer;
    try {
      renderer = createRenderer(canvas);
    } catch {
      setError(`This browser can’t render the canvas needed for ${APP_NAME}.`);
      return;
    }

    rendererRef.current = renderer;
    renderer.setSettings(settingsRef.current);
    renderer.setPalette(PALETTES[appearanceRef.current]);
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
    setStarting("camera");
    try {
      const stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);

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
      setStarting(null);
    }
  }, [releaseSource]);

  const playFile = useCallback(
    async (file: File) => {
      setError(null);
      setStarting("video");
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
        setStarting(null);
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
      link.download = `chng-camera.${type.includes("mp4") ? "mp4" : "webm"}`;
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

  /*
   * The title is this app's home: it goes back to the start screen, stopping
   * the camera or video, rather than leaving for another site. A recording in
   * progress is finished and saved first, never thrown away.
   */
  const returnToStart = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    releaseSource();
    rendererRef.current?.clear();
    setMode("idle");
    setPanel(null);
    setError(null);
  }, [releaseSource]);

  /* ── Escape closes the open panel ── */
  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);

  /* ── About is a dialog: focus goes in when it opens and back when it closes ── */
  const aboutOpen = panel === "about";
  useEffect(() => {
    if (!aboutOpen) return;
    aboutCloseRef.current?.focus();
    const opener = aboutButtonRef.current;
    return () => opener?.focus();
  }, [aboutOpen]);

  const live = mode !== "idle";

  const setSetting = (key: SettingKey, value: number) =>
    setSettings((current) => ({ ...current, [key]: value }));

  const cameraIcon = <Camera size={ICON_SIZE} weight={starting === "camera" ? "fill" : "regular"} aria-hidden="true" />;
  const uploadIcon = <UploadSimple size={ICON_SIZE} aria-hidden="true" />;

  return (
    <div
      className="chng-root"
      style={{
        position: "relative",
        flex: 1,
        width: "100%",
        height: "100%",
        overflow: "hidden",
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
        aria-label="Choose a video"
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
        <button
          type="button"
          className="chng-title"
          onClick={returnToStart}
          aria-label={live ? `${APP_NAME}, back to the start` : APP_NAME}
        >
          {APP_NAME}
        </button>
        <nav style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <NavButton
            buttonRef={aboutButtonRef}
            active={panel === "about"}
            onClick={() => setPanel(panel === "about" ? null : "about")}
          >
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

      {/* ── Start screen: heading, subtext, then the source controls right beneath it ── */}
      <div
        className="chng-intro"
        data-leaving={live ? "true" : "false"}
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
          The camera that only captures change.
        </p>
        <p style={{ margin: 0, maxWidth: 460, fontSize: "var(--ui-type-subtitle)", lineHeight: 1.55, color: "var(--chng-dim)" }}>
          Turn on your camera or upload a video. Everything is processed on your device. Nothing is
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
            pointerEvents: live ? "none" : "auto",
          }}
        >
          <ActionLink
            strong
            icon={cameraIcon}
            starting={starting === "camera"}
            disabled={starting !== null}
            onClick={() => void startCamera()}
          >
            {starting === "camera" ? "Starting Camera…" : "Turn On Camera"}
          </ActionLink>
          <ActionLink
            icon={uploadIcon}
            starting={starting === "video"}
            disabled={starting !== null}
            onClick={() => fileInputRef.current?.click()}
          >
            {starting === "video" ? "Loading Video…" : "Upload a Video"}
          </ActionLink>
        </div>
      </div>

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
            border: "1px solid var(--chng-rule)",
            background: "var(--chng-panel)",
            boxShadow: "0 10px 30px var(--chng-shadow)",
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
          <ActionLink
            strong
            icon={
              recording ? (
                <Stop size={ICON_SIZE} weight="fill" aria-hidden="true" />
              ) : (
                <Record size={ICON_SIZE} aria-hidden="true" />
              )
            }
            onClick={() => (recording ? stopRecording() : startRecording())}
          >
            {recording ? "Stop Recording" : "Start Recording"}
          </ActionLink>

          <ActionLink
            icon={uploadIcon}
            starting={starting === "video"}
            disabled={starting !== null}
            onClick={() => fileInputRef.current?.click()}
          >
            {starting === "video" ? "Loading Video…" : "Upload a Video"}
          </ActionLink>

          {mode === "video" ? (
            <ActionLink
              icon={cameraIcon}
              starting={starting === "camera"}
              disabled={starting !== null}
              onClick={() => void startCamera()}
            >
              {starting === "camera" ? "Starting Camera…" : "Use Camera"}
            </ActionLink>
          ) : null}
        </div>
      ) : null}

      {/* ── About: a card in the middle of the screen, over a light scrim ── */}
      {aboutOpen ? (
        <div
          className="chng-scrim"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPanel(null);
          }}
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            background: "var(--chng-scrim)",
            zIndex: 5,
          }}
        >
          <div
            className="chng-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chng-about-title"
            onKeyDown={(event) => {
              // One control inside, so Tab stays on it rather than reaching
              // the page behind the scrim.
              if (event.key === "Tab") {
                event.preventDefault();
                aboutCloseRef.current?.focus();
              }
            }}
            style={{
              width: "min(460px, 100%)",
              maxHeight: "calc(100dvh - 32px)",
              overflowY: "auto",
              padding: "26px 28px 28px",
              border: "1px solid var(--chng-rule)",
              background: "var(--chng-panel)",
              backdropFilter: "blur(14px)",
              WebkitBackdropFilter: "blur(14px)",
              boxShadow: "0 24px 60px var(--chng-shadow)",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 12 }}>
              <h2
                id="chng-about-title"
                style={{ margin: 0, fontSize: "var(--ui-type-title-sm)", fontWeight: 700, letterSpacing: "-0.02em" }}
              >
                About {APP_NAME}
              </h2>
              <button
                ref={aboutCloseRef}
                type="button"
                className="chng-close"
                aria-label="Close"
                onClick={() => setPanel(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <p style={aboutParagraph}>
              The camera that only captures change. It compares each frame to the last and draws
              only where something moved.
            </p>
            <p style={aboutParagraph}>
              It records movement rather than scenes. Leaves shifting in the wind, rain on
              pavement, the flutter of a hand, turned into studies of flicker, drift, and gesture.
              An invitation to slow down and notice what changes.
            </p>
            <p style={{ ...aboutParagraph, margin: 0 }}>
              Your content stays on your device. Your camera feed and videos are processed entirely
              in your browser and never uploaded to an external server.
            </p>
          </div>
        </div>
      ) : null}

      {/* ── Settings ── */}
      {panel === "settings" ? (
        <div className="chng-panel" style={panelStyle}>
          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            <div role="group" aria-label="Appearance" className="chng-modes">
              <button
                type="button"
                className="chng-mode"
                aria-pressed={appearance === "light"}
                onClick={() => writeAppearance("light")}
              >
                <Sun size={16} weight={appearance === "light" ? "fill" : "regular"} aria-hidden="true" />
                Light
              </button>
              <button
                type="button"
                className="chng-mode"
                aria-pressed={appearance === "dark"}
                onClick={() => writeAppearance("dark")}
              >
                <Moon size={16} weight={appearance === "dark" ? "fill" : "regular"} aria-hidden="true" />
                Dark
              </button>
            </div>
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
