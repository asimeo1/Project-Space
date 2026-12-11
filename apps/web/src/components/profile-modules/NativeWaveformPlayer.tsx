"use client";

import { useEffect, useRef, useState } from "react";
import type { BoundedPartStyle, ModulePartKey } from "@retro-social/shared";
import { partStyleToCss } from "./ModuleStyleWrapper";

const SPEEDS = [0.75, 1, 1.25, 1.5] as const;

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Platform-controlled native audio & video player with interactive peak waveform scrubber,
 * keyboard controls (Space, Left/Right seek, M mute), playback speed, and zero autoplay.
 */
export function NativeWaveformPlayer({
  mediaKind,
  src,
  posterUrl,
  title,
  durationMs,
  waveformPeaks,
  partStyles,
  highContrastMode,
  onPrev,
  onNext,
  hasPlaylist,
}: {
  mediaKind: "audio" | "video";
  src: string | null;
  posterUrl?: string | null;
  title: string;
  durationMs: number | null;
  waveformPeaks: number[] | null;
  partStyles: Partial<Record<ModulePartKey, BoundedPartStyle>>;
  highContrastMode: string;
  onPrev?: () => void;
  onNext?: () => void;
  hasPlaylist?: boolean;
}) {
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationMs ? durationMs / 1000 : 0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<number>(1);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(durationMs ? durationMs / 1000 : 0);
  }, [src, durationMs]);

  const peaks =
    waveformPeaks && waveformPeaks.length > 0
      ? waveformPeaks
      : Array.from({ length: 48 }, (_, i) =>
          Number(
            (0.25 + 0.65 * Math.abs(Math.sin(i * 0.43 + 0.8) * Math.cos(i * 0.17))).toFixed(3),
          ),
        );

  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  function togglePlay() {
    const el = mediaRef.current;
    if (!el || !src) {
      // Fallback visual toggle when inspecting waveform metadata without an active media stream
      setPlaying((p) => !p);
      return;
    }
    if (el.paused) {
      void el.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    } else {
      el.pause();
      setPlaying(false);
    }
  }

  function seekToRatio(ratio: number) {
    const clamped = Math.max(0, Math.min(1, ratio));
    const targetSec = clamped * (duration || 30);
    setCurrentTime(targetSec);
    if (
      mediaRef.current &&
      Number.isFinite(mediaRef.current.duration) &&
      mediaRef.current.duration > 0
    ) {
      mediaRef.current.currentTime = clamped * mediaRef.current.duration;
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seekToRatio((currentTime + 5) / (duration || 30));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekToRatio((currentTime - 5) / (duration || 30));
    } else if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      setMuted((prev) => {
        const next = !prev;
        if (mediaRef.current) mediaRef.current.muted = next;
        return next;
      });
    }
  }

  const playerStyle = partStyleToCss(partStyles.player, highContrastMode);
  const waveformStyle = partStyleToCss(partStyles.waveform, highContrastMode);
  const controlsStyle = partStyleToCss(partStyles.controls, highContrastMode);
  const isEnhanced = highContrastMode === "enhanced";
  const playedColor = isEnhanced
    ? "#000000"
    : (partStyles.waveform?.accentColor ?? "var(--ps-owner-accent, #184682)");
  const unplayedColor = isEnhanced ? "#b0b0b0" : "#b8c7dc";

  return (
    <div
      className="ps-part-player"
      data-testid="native-waveform-player"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label={`Media player for ${title}. Space to play or pause, Left and Right arrows to seek, M to mute.`}
      style={{
        border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
        background: "var(--ps-owner-surface-alt, #f4f6f9)",
        padding: "8px 10px",
        ...playerStyle,
      }}
    >
      {mediaKind === "video" && src ? (
        <video
          ref={mediaRef as React.RefObject<HTMLVideoElement>}
          src={src}
          poster={posterUrl ?? undefined}
          preload="metadata"
          autoPlay={false}
          playsInline
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setPlaying(false);
            if (onNext) onNext();
          }}
          style={{
            width: "100%",
            maxHeight: "300px",
            background: "#000000",
            display: "block",
            marginBottom: "8px",
          }}
        />
      ) : src ? (
        <audio
          ref={mediaRef as React.RefObject<HTMLAudioElement>}
          src={src}
          preload="metadata"
          autoPlay={false}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setPlaying(false);
            if (onNext) onNext();
          }}
        />
      ) : null}

      {/* Interactive Peak Waveform Scrubber */}
      <div
        className="ps-part-waveform"
        role="slider"
        aria-label={`Waveform seek bar for ${title}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 0)}
        aria-valuenow={Math.round(currentTime)}
        data-testid="waveform-scrubber"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width > 0) seekToRatio((e.clientX - rect.left) / rect.width);
        }}
        style={{
          display: "flex",
          alignItems: "flex-end",
          gap: "2px",
          height: "40px",
          padding: "4px 6px",
          background: isEnhanced ? "#ffffff" : "var(--ps-owner-surface, #ffffff)",
          border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
          cursor: "pointer",
          marginBottom: "7px",
          ...waveformStyle,
        }}
      >
        {peaks.map((pk, idx) => {
          const ratio = (idx + 0.5) / peaks.length;
          const isPlayed = ratio <= progressRatio;
          const pct = Math.max(12, Math.min(100, Math.round(pk * 100)));
          return (
            <span
              key={idx}
              style={{
                flex: "1 1 0",
                height: `${pct}%`,
                background: isPlayed ? playedColor : unplayedColor,
                display: "block",
                borderRadius: "1px",
              }}
            />
          );
        })}
      </div>

      {/* Controls Bar */}
      <div
        className="ps-part-controls"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "6px",
          fontSize: "11.5px",
          ...controlsStyle,
        }}
      >
        {hasPlaylist && onPrev && (
          <button type="button" onClick={onPrev} className="retro-btn" aria-label="Previous track">
            Prev
          </button>
        )}
        <button
          type="button"
          onClick={togglePlay}
          className="retro-btn retro-btn-primary"
          data-testid="player-play-toggle"
          aria-label={playing ? `Pause ${title}` : `Play ${title}`}
        >
          {playing ? "Pause" : "Play"}
        </button>
        {hasPlaylist && onNext && (
          <button type="button" onClick={onNext} className="retro-btn" aria-label="Next track">
            Next
          </button>
        )}

        <span
          data-testid="player-clock"
          style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}
        >
          {formatClock(currentTime)} / {formatClock(duration)}
        </span>

        <button
          type="button"
          className="retro-btn"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            if (mediaRef.current) mediaRef.current.muted = next;
          }}
          aria-label={muted ? "Unmute" : "Mute"}
        >
          {muted ? "Unmute" : "Mute"}
        </button>

        <label style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
          <span className="retro-help">Vol</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            aria-label="Volume"
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              setMuted(v === 0);
              if (mediaRef.current) {
                mediaRef.current.volume = v;
                mediaRef.current.muted = v === 0;
              }
            }}
            style={{ width: "62px" }}
          />
        </label>

        <label
          style={{ display: "inline-flex", alignItems: "center", gap: "4px", marginLeft: "auto" }}
        >
          <span className="retro-help">Speed</span>
          <select
            aria-label="Playback speed"
            value={speed}
            onChange={(e) => {
              const s = Number(e.target.value);
              setSpeed(s);
              if (mediaRef.current) mediaRef.current.playbackRate = s;
            }}
            className="retro-input"
            style={{ padding: "1px 4px", fontSize: "11px" }}
          >
            {SPEEDS.map((sp) => (
              <option key={sp} value={sp}>
                {sp}x
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
