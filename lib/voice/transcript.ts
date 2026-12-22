import { z } from "zod";
import type { ChatMessage } from "@/lib/types";

/** One voice event to show in the chat and save with it. */
export const voiceEntrySchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.uuid(),
    kind: z.literal("text"),
    role: z.enum(["user", "assistant"]),
    text: z.string().trim().min(1).max(20_000),
  }),
  z.object({
    id: z.uuid(),
    kind: z.literal("xray-form"),
    patientId: z.string().max(128).optional(),
    patientName: z.string().max(256).optional(),
  }),
  z.object({
    documentId: z.uuid(),
    id: z.uuid(),
    kind: z.literal("report"),
    title: z.string().max(20_000),
  }),
]);

export type VoiceEntry = z.infer<typeof voiceEntrySchema>;

export const voiceTranscriptSchema = z.object({
  chatId: z.uuid(),
  entries: z.array(voiceEntrySchema).min(1).max(50),
});

/**
 * Builds the same message shape typed chat produces, so voice turns render and
 * feed back into the text model normally. The `voice` metadata keeps spoken
 * turns out of the hourly typed-message limit.
 */
export function voiceEntryToMessage(entry: VoiceEntry): ChatMessage {
  if (entry.kind === "text") {
    return {
      id: entry.id,
      parts: [
        {
          providerMetadata: { voice: { spoken: true } },
          text: entry.text,
          type: "text",
        },
      ],
      role: entry.role,
    };
  }

  if (entry.kind === "xray-form") {
    return {
      id: entry.id,
      parts: [
        {
          input: {
            patientId: entry.patientId,
            patientName: entry.patientName,
          },
          output: {
            message:
              "Please fill out the patient details and upload the X-Ray image below.",
            status: "waiting_for_upload",
          },
          state: "output-available",
          toolCallId: `voice-${entry.id}`,
          type: "tool-analyzeXray",
        },
      ],
      role: "assistant",
    };
  }

  return {
    id: entry.id,
    parts: [
      {
        input: { kind: "pdf", title: entry.title },
        output: {
          content:
            "A clinical PDF report was created and is now visible to the user. They can download it as a PDF.",
          id: entry.documentId,
          kind: "pdf",
          title: entry.title,
        },
        state: "output-available",
        toolCallId: `voice-${entry.id}`,
        type: "tool-createDocument",
      },
    ],
    role: "assistant",
  };
}
