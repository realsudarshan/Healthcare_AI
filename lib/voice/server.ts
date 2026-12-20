import "server-only";

import { auth } from "@/app/(auth)/auth";
import { ChatbotError } from "@/lib/errors";

/**
 * Voice is billed per minute and every visitor is silently given a guest
 * account, so it is limited to registered users.
 */
export async function requireVoiceUser() {
  const session = await auth();

  if (!session?.user?.id) {
    throw new ChatbotError("unauthorized:auth");
  }
  if (session.user.type !== "regular") {
    throw new ChatbotError("forbidden:auth");
  }

  return session;
}

export function voiceErrorResponse(error: unknown) {
  if (error instanceof ChatbotError) {
    return error.toResponse();
  }
  console.error("Voice API error:", error);
  return new ChatbotError("offline:voice").toResponse();
}
