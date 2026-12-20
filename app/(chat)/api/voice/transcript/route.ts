import { after } from "next/server";
import { generateTitleFromUserMessage } from "@/app/(chat)/actions";
import {
  getChatById,
  saveChat,
  saveNewMessages,
  updateChatTitleById,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { requireVoiceUser, voiceErrorResponse } from "@/lib/voice/server";
import {
  voiceEntryToMessage,
  voiceTranscriptSchema,
} from "@/lib/voice/transcript";

export async function POST(request: Request) {
  try {
    const session = await requireVoiceUser();
    const parsed = voiceTranscriptSchema.safeParse(
      await request.json().catch(() => null)
    );

    if (!parsed.success) {
      throw new ChatbotError("bad_request:api");
    }

    const { chatId, entries } = parsed.data;
    const messages = entries.map(voiceEntryToMessage);
    const created = await saveChat({
      id: chatId,
      title: "Voice conversation",
      userId: session.user.id,
      visibility: "private",
    });

    if (!created) {
      const chat = await getChatById({ id: chatId });

      if (chat?.userId !== session.user.id) {
        throw new ChatbotError("forbidden:chat");
      }
    }

    // Messages are ordered by timestamp, so entries in a batch need distinct ones.
    const now = Date.now();
    await saveNewMessages({
      messages: messages.map((message, index) => ({
        attachments: [],
        chatId,
        createdAt: new Date(now + index),
        id: message.id,
        parts: message.parts,
        role: message.role,
      })),
    });

    const firstUserMessage = messages.find(
      (message) => message.role === "user"
    );

    if (created && firstUserMessage) {
      after(async () => {
        try {
          const title = await generateTitleFromUserMessage({
            message: firstUserMessage,
          });
          if (title) {
            await updateChatTitleById({ chatId, title });
          }
        } catch (error) {
          console.error("Failed to title voice chat:", error);
        }
      });
    }

    return Response.json({ saved: messages.length });
  } catch (error) {
    return voiceErrorResponse(error);
  }
}
