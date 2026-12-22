import { z } from "zod";
import { findPatientRecords } from "@/lib/ai/tools/get-patient-records";
import { searchHealthcareKnowledge } from "@/lib/ai/tools/search-knowledge";
import { ChatbotError } from "@/lib/errors";
import { requireVoiceUser, voiceErrorResponse } from "@/lib/voice/server";

const schema = z.discriminatedUnion("name", [
  z.object({
    name: z.literal("search_guidelines"),
    query: z.string().trim().min(1).max(500),
  }),
  z.object({
    name: z.literal("get_patient_records"),
    patientId: z.string().trim().min(1).max(128),
  }),
]);

export async function POST(request: Request) {
  try {
    const session = await requireVoiceUser();
    const parsed = schema.safeParse(await request.json().catch(() => null));

    if (!parsed.success) {
      throw new ChatbotError("bad_request:api");
    }

    if (parsed.data.name === "search_guidelines") {
      return Response.json(
        // Built-in TB notes are listed first, so ask for enough results that
        // the full guidelines, which hold the doses, are included as well.
        await searchHealthcareKnowledge({ query: parsed.data.query, topK: 8 })
      );
    }

    return Response.json(
      await findPatientRecords({
        matchSpokenId: true,
        patientId: parsed.data.patientId,
        userId: session.user.id,
      })
    );
  } catch (error) {
    return voiceErrorResponse(error);
  }
}
