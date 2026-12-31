"use client";

import {
  AudioWaveformIcon,
  MicIcon,
  MicOffIcon,
  PhoneOffIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { VoiceLanguage } from "@/lib/voice/config";
import type { VoiceStatus } from "@/lib/voice/session";
import { Button } from "../ui/button";

const statusLabels: Record<VoiceStatus, string> = {
  connecting: "Connecting…",
  listening: "Listening",
  speaking: "Speaking. Talk to interrupt.",
  thinking: "Thinking…",
};

export function VoicePanel({
  isMuted,
  language,
  noiseFilter,
  onEnd,
  onToggleLanguage,
  onToggleMute,
  onToggleNoiseFilter,
  status,
}: {
  isMuted: boolean;
  language: VoiceLanguage;
  noiseFilter: boolean;
  onEnd: () => void;
  onToggleLanguage: () => void;
  onToggleMute: () => void;
  onToggleNoiseFilter: () => void;
  status: VoiceStatus;
}) {
  const label =
    isMuted && status === "listening" ? "Muted" : statusLabels[status];

  return (
    <section
      aria-label="Voice assistant"
      className="flex w-full items-center gap-4 rounded-2xl border border-border/30 bg-card/70 px-4 py-4 shadow-[var(--shadow-composer)]"
      data-testid="voice-panel"
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-3 shrink-0 rounded-full",
          status === "speaking" && "animate-pulse bg-emerald-500",
          status === "listening" && (isMuted ? "bg-red-500" : "bg-emerald-500"),
          (status === "connecting" || status === "thinking") &&
            "animate-pulse bg-amber-500"
        )}
      />
      <div className="min-w-0 flex-1">
        <p
          aria-live="polite"
          className="text-sm font-medium"
          data-testid="voice-status"
        >
          {label}
        </p>
        <p className="text-xs text-muted-foreground">
          {language === "ne" ? "Speak Nepali; replies are in English. " : null}
          Audio is processed by Deepgram. Decision support only; check results
          on screen.
        </p>
      </div>
      <Button
        aria-label={
          language === "ne"
            ? "Switch to speaking English"
            : "Switch to speaking Nepali"
        }
        className="rounded-full px-3 text-xs"
        data-testid="voice-panel-language"
        disabled={status === "connecting"}
        onClick={onToggleLanguage}
        type="button"
        variant="outline"
      >
        {language === "ne" ? "नेपाली" : "EN"}
      </Button>
      <Button
        aria-label="Ignore background voices"
        aria-pressed={noiseFilter}
        className={cn("rounded-full", noiseFilter && "text-emerald-500")}
        data-testid="voice-panel-noise-filter"
        disabled={status === "connecting"}
        onClick={onToggleNoiseFilter}
        size="icon"
        title={
          noiseFilter
            ? "Ignoring background voices. Stay close to the microphone."
            : "Hearing everyone in the room"
        }
        type="button"
        variant="outline"
      >
        <AudioWaveformIcon className="size-4" />
      </Button>
      <Button
        aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
        aria-pressed={isMuted}
        className="rounded-full"
        onClick={onToggleMute}
        size="icon"
        type="button"
        variant="outline"
      >
        {isMuted ? (
          <MicOffIcon className="size-4" />
        ) : (
          <MicIcon className="size-4" />
        )}
      </Button>
      <Button
        aria-label="End voice conversation"
        className="rounded-full"
        onClick={onEnd}
        size="icon"
        type="button"
        variant="destructive"
      >
        <PhoneOffIcon className="size-4" />
      </Button>
    </section>
  );
}
