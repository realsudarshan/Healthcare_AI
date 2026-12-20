import type { UIMessageStreamWriter } from "ai";
import { z } from "zod";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { findPatientRecords } from "@/lib/ai/tools/get-patient-records";
import { documentHandlersByArtifactKind } from "@/lib/artifacts/server";
import { getDocumentById } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { consumeUserLimit } from "@/lib/ratelimit";
import type { ChatMessage } from "@/lib/types";
import { generateUUID } from "@/lib/utils";
import { requireVoiceUser, voiceErrorResponse } from "@/lib/voice/server";

export const maxDuration = 60;

const MAX_REPORTS_PER_HOUR = 10;
const schema = z.object({ patientId: z.string().trim().min(1).max(128) });

/** The report is returned when complete, so streaming deltas are dropped. */
const discardStream: UIMessageStreamWriter<ChatMessage> = {
  merge: () => undefined,
  onError: undefined,
  write: () => undefined,
};

export async function POST(request: Request) {
  try {
    const session = await requireVoiceUser();
    const parsed = schema.safeParse(await request.json().catch(() => null));

    if (!parsed.success) {
      throw new ChatbotError("bad_request:api");
    }

    const { records } = await findPatientRecords({
      matchSpokenId: true,
      patientId: parsed.data.patientId,
      userId: session.user.id,
    });
    const [latest] = records;

    if (!latest) {
      return Response.json({ status: "not_found" });
    }

    if (
      !(await consumeUserLimit(
        "voice-report",
        session.user.id,
        MAX_REPORTS_PER_HOUR
      ))
    ) {
      throw new ChatbotError("rate_limit:voice");
    }

    const pdfHandler = documentHandlersByArtifactKind.find(
      ({ kind }) => kind === "pdf"
    );

    if (!pdfHandler) {
      throw new Error("No PDF document handler is registered.");
    }

    const id = generateUUID();
    const title = JSON.stringify(latest);

    await pdfHandler.onCreateDocument({
      dataStream: discardStream,
      id,
      modelId: DEFAULT_CHAT_MODEL,
      session,
      title,
    });

    // A failed model stream ends quietly with an empty document.
    const document = await getDocumentById({ id });

    if (!document?.content) {
      throw new Error("The report model returned no content.");
    }

    return Response.json({
      content: document.content,
      documentId: id,
      patientId: latest.patientId,
      patientName: latest.patientName,
      status: "created",
      title,
    });
  } catch (error) {
    return voiceErrorResponse(error);
  }
}
