"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { useLocalStorage } from "usehooks-ts";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import { initialArtifactData, useArtifact } from "@/hooks/use-artifact";
import { guestRegex } from "@/lib/constants";
import { isNavigating } from "@/lib/pending-navigation";
import type { ChatMessage } from "@/lib/types";
import {
  fetchWithErrorHandlers,
  generateUUID,
  getTextFromMessage,
} from "@/lib/utils";
import type { VoiceLanguage } from "@/lib/voice/config";
import { formatGuidelines, formatPatientRecords } from "@/lib/voice/on-screen";
import { VoiceSession, type VoiceStatus } from "@/lib/voice/session";
import { type VoiceEntry, voiceEntryToMessage } from "@/lib/voice/transcript";
import { getActiveXrayForm } from "@/lib/voice/xray-form-bridge";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const HISTORY_MESSAGES = 12;
const HISTORY_MESSAGE_LENGTH = 1500;

async function postJson(
  path: string,
  body: unknown,
  init?: Pick<RequestInit, "keepalive" | "signal">
) {
  const response = await fetchWithErrorHandlers(
    `${BASE_PATH}/api/voice/${path}`,
    {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      method: "POST",
      ...init,
    }
  );
  return response.json();
}

function toHistory(messages: ChatMessage[]) {
  return messages
    .map((message) => ({
      content: getTextFromMessage(message)
        .trim()
        .slice(0, HISTORY_MESSAGE_LENGTH),
      role: message.role as "user" | "assistant",
    }))
    .filter((entry) => entry.content)
    .slice(-HISTORY_MESSAGES);
}

function optionalText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function useVoiceAgent({
  chatId,
  isHidden,
  messages,
  setMessages,
  showChat,
}: {
  chatId: string;
  isHidden: boolean;
  messages: ChatMessage[];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  /** Brings the chat back on screen if another page is covering it. */
  showChat: () => void;
}) {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [savedChatId, setSavedChatId] = useState<string | null>(null);
  const [storedLanguage, setLanguage] = useLocalStorage<VoiceLanguage>(
    "voice-language",
    "en",
    { initializeWithValue: false }
  );
  const language: VoiceLanguage = storedLanguage === "ne" ? "ne" : "en";
  const [noiseFilter, setNoiseFilter] = useLocalStorage("voice-focus", true, {
    initializeWithValue: false,
  });
  const { data: authSession } = useSession();
  const { setArtifact } = useArtifact();
  const { mutate } = useSWRConfig();
  const router = useRouter();
  const sessionRef = useRef<VoiceSession | null>(null);
  const chatIdRef = useRef(chatId);
  const showChatRef = useRef(showChat);

  useEffect(() => {
    showChatRef.current = showChat;
  }, [showChat]);

  useEffect(() => {
    chatIdRef.current = chatId;
    // Leaving the chat (or the page) ends its voice session.
    return () => sessionRef.current?.end();
  }, [chatId]);

  // Gives a saved conversation its own address, once its page is on screen.
  useEffect(() => {
    if (
      savedChatId === chatId &&
      !isHidden &&
      !isNavigating() &&
      window.location.pathname === `${BASE_PATH}/`
    ) {
      window.history.replaceState({}, "", `${BASE_PATH}/chat/${chatId}`);
    }
  }, [chatId, isHidden, savedChatId]);

  const start = useCallback(() => {
    if (sessionRef.current) {
      return;
    }
    if (!authSession?.user || guestRegex.test(authSession.user.email ?? "")) {
      toast.error("Sign in to use the voice assistant.", {
        action: { label: "Sign in", onClick: () => router.push("/login") },
      });
      return;
    }

    let unsaved: VoiceEntry[] = [];
    let saving: Promise<void> = Promise.resolve();
    let openTurn: Extract<VoiceEntry, { kind: "text" }> | null = null;
    let hasUserSpoken = false;
    let hasWarnedAboutSaving = false;

    const showEntry = (entry: VoiceEntry) => {
      if (chatIdRef.current !== chatId) {
        return;
      }
      const message = voiceEntryToMessage(entry);
      setMessages((current) =>
        current.some(({ id }) => id === entry.id)
          ? current.map((existing) =>
              existing.id === entry.id ? message : existing
            )
          : [...current, message]
      );
    };

    const closeTurn = () => {
      if (openTurn) {
        unsaved.push(openTurn);
        openTurn = null;
      }
    };

    const addEntry = (entry: VoiceEntry) => {
      closeTurn();
      unsaved.push(entry);
      showEntry(entry);
    };

    const save = () => {
      closeTurn();
      saving = saving.then(async () => {
        if (unsaved.length === 0) {
          return;
        }
        const entries = unsaved.slice(0, 50);
        unsaved = unsaved.slice(entries.length);
        try {
          // keepalive lets the last turns through while the page is closing.
          const body = { chatId, entries };
          await postJson("transcript", body, {
            keepalive: JSON.stringify(body).length < 20_000,
          });
          setSavedChatId(chatId);
          mutate(unstable_serialize(getChatHistoryPaginationKey));
        } catch (error) {
          // Keep the turns so the next save retries them.
          unsaved = [...entries, ...unsaved];
          console.error("Failed to save voice transcript:", error);
          if (!hasWarnedAboutSaving) {
            hasWarnedAboutSaving = true;
            toast.error("This voice conversation is not being saved.");
          }
        }
      });
    };

    const onText = (role: "user" | "assistant", text: string) => {
      if (role === "user") {
        hasUserSpoken = true;
      } else if (!hasUserSpoken) {
        // The spoken greeting is not part of the conversation record.
        return;
      }
      if (openTurn?.role === role) {
        openTurn = { ...openTurn, text: `${openTurn.text} ${text}` };
      } else {
        closeTurn();
        openTurn = { id: generateUUID(), kind: "text", role, text };
      }
      showEntry(openTurn);
    };

    const addAssistantText = (text: string) =>
      addEntry({ id: generateUUID(), kind: "text", role: "assistant", text });

    const createReport = async (patientId: string) => {
      try {
        const report = await postJson("report", { patientId });
        if (report.status !== "created") {
          session.say(`I found no saved records for patient ID ${patientId}.`);
          return;
        }
        addEntry({
          documentId: report.documentId,
          id: generateUUID(),
          kind: "report",
          title: report.title,
        });
        save();
        if (chatIdRef.current === chatId) {
          showChatRef.current();
          setArtifact({
            ...initialArtifactData,
            content: report.content,
            documentId: report.documentId,
            isVisible: true,
            kind: "pdf",
            status: "idle",
            title: report.title,
          });
        }
        session.say(
          `The report for ${report.patientName}, ID ${report.patientId}, is on screen. Please review it before use.`
        );
      } catch (error) {
        console.error("Voice report failed:", error);
        toast.error("The report could not be created.");
        session.say("Sorry, I could not create that report.");
      }
    };

    const onFunctionCall = async (
      name: string,
      args: Record<string, unknown>,
      signal: AbortSignal
    ): Promise<unknown> => {
      switch (name) {
        case "search_guidelines": {
          const query = String(args.query ?? "");
          const result = await postJson(
            "tools",
            {
              drugNamesConfirmed: args.drugNamesConfirmed === true,
              name,
              query,
            },
            { signal }
          );
          if (result.chunks.length > 0 && !signal.aborted) {
            addAssistantText(formatGuidelines(query, result.chunks));
          }
          return result;
        }
        case "get_patient_records": {
          const result = await postJson(
            "tools",
            { name, patientId: String(args.patientId ?? "") },
            { signal }
          );
          if (result.records.length > 0 && !signal.aborted) {
            addAssistantText(formatPatientRecords(result.records));
          }
          return { ...result, records: result.records.slice(0, 5) };
        }
        case "open_xray_form":
          showChatRef.current();
          addEntry({
            id: generateUUID(),
            kind: "xray-form",
            patientId: optionalText(args.patientId)?.slice(0, 128),
            patientName: optionalText(args.patientName)?.slice(0, 256),
          });
          return {
            next: "The doctor must check the details, attach the image and press Analyze Radiograph.",
            status: "form_shown",
          };
        case "correct_patient_details":
          showChatRef.current();
          return (
            getActiveXrayForm()?.setPatient({
              patientId: optionalText(args.patientId)?.slice(0, 128),
              patientName: optionalText(args.patientName)?.slice(0, 256),
            }) ?? { error: "No X-ray form is open." }
          );
        case "get_xray_form_status":
          return getActiveXrayForm()?.getStatus() ?? { step: "no_form_open" };
        case "fill_lab_results":
        case "fill_clinical_details":
          showChatRef.current();
          return (
            getActiveXrayForm()?.fill(
              name === "fill_lab_results" ? "lab" : "clinical",
              args
            ) ?? { error: "No X-ray form is open." }
          );
        case "create_patient_report": {
          const patientId = optionalText(args.patientId);
          if (!patientId) {
            return { error: "A patient ID is needed." };
          }
          // Reports take too long to hold the conversation, so finish it later.
          createReport(patientId);
          return {
            next: "It will be announced when ready. Tell the doctor it may take up to a minute.",
            status: "started",
          };
        }
        case "switch_language": {
          // A switch opens a new connection, so this reply is dropped
          // and onLanguage announces the change instead.
          const isSwitched = await session.setLanguage(
            args.language === "nepali" ? "ne" : "en"
          );
          return isSwitched
            ? { status: "switched" }
            : { error: "The language could not be changed. It is unchanged." };
        }
        default:
          return { error: `Unknown function ${name}.` };
      }
    };

    const session = new VoiceSession({
      getToken: async (isSwitch) =>
        (await postJson("token", { isSwitch })).token,
      history: toHistory(messages),
      language,
      noiseFilter,
      onEnd: (error) => {
        save();
        sessionRef.current = null;
        setStatus(null);
        setIsMuted(false);
        if (error) {
          toast.error(error);
        }
      },
      onFunctionCall,
      onLanguage: (next) => {
        setLanguage(next);
        session.say(
          `The language is now ${next === "ne" ? "Nepali" : "English"}. Please go ahead.`
        );
      },
      onReplyDone: save,
      onStatus: setStatus,
      onText,
      publicUrl: BASE_PATH,
    });
    sessionRef.current = session;
    session.start();
  }, [
    authSession,
    chatId,
    language,
    messages,
    mutate,
    noiseFilter,
    router,
    setArtifact,
    setLanguage,
    setMessages,
  ]);

  useEffect(() => {
    const endSession = () => sessionRef.current?.end();
    window.addEventListener("pagehide", endSession);
    return () => window.removeEventListener("pagehide", endSession);
  }, []);

  const end = useCallback(() => sessionRef.current?.end(), []);

  const toggleMute = useCallback(() => {
    sessionRef.current?.setMuted(!isMuted);
    setIsMuted(!isMuted);
  }, [isMuted]);

  const toggleLanguage = useCallback(async () => {
    const next = language === "ne" ? "en" : "ne";
    const session = sessionRef.current;
    if (!session) {
      setLanguage(next);
      return;
    }
    // During a call the choice is saved by onLanguage, once it has worked.
    if (!(await session.setLanguage(next)) && sessionRef.current === session) {
      toast.error("The language could not be changed. Please try again.");
    }
  }, [language, setLanguage]);

  const toggleNoiseFilter = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || (await session.setNoiseFilter(!noiseFilter))) {
      setNoiseFilter(!noiseFilter);
    } else if (sessionRef.current === session) {
      toast.error("The noise filter could not be changed.");
    }
  }, [noiseFilter, setNoiseFilter]);

  return {
    end,
    isMuted,
    language,
    noiseFilter,
    start,
    status,
    toggleLanguage,
    toggleMute,
    toggleNoiseFilter,
  };
}
