import { ChatbotError } from "@/lib/errors";
import { consumeUserLimit } from "@/lib/ratelimit";
import { requireVoiceUser, voiceErrorResponse } from "@/lib/voice/server";

const MAX_SESSIONS_PER_HOUR = 12;
/** Changing language reconnects, which should not use up a session. */
const MAX_SWITCHES_PER_HOUR = 30;

export async function POST(request: Request) {
  try {
    const session = await requireVoiceUser();
    const apiKey = process.env.DEEPGRAM_API_KEY;

    if (!apiKey) {
      console.error("Voice agent: DEEPGRAM_API_KEY is not set.");
      throw new ChatbotError("offline:voice");
    }

    const body = await request.json().catch(() => null);
    const isSwitch = body?.isSwitch === true;

    if (
      !(await consumeUserLimit(
        isSwitch ? "voice-switch" : "voice-session",
        session.user.id,
        isSwitch ? MAX_SWITCHES_PER_HOUR : MAX_SESSIONS_PER_HOUR
      ))
    ) {
      throw new ChatbotError("rate_limit:voice");
    }

    // The token only has to be valid for the WebSocket handshake.
    const response = await fetch("https://api.deepgram.com/v1/auth/grant", {
      body: JSON.stringify({ ttl_seconds: 30 }),
      cache: "no-store",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      console.error(
        `Voice agent: Deepgram refused to issue a token (${response.status}).${
          response.status === 403
            ? " DEEPGRAM_API_KEY needs the Member role or higher."
            : ""
        }`
      );
      throw new ChatbotError("offline:voice");
    }

    const { access_token: token } = (await response.json()) as {
      access_token: string;
    };

    return Response.json(
      { token },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return voiceErrorResponse(error);
  }
}
