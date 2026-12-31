import { z } from "zod";
import { findPatientRecords } from "@/lib/ai/tools/get-patient-records";
import { searchHealthcareKnowledge } from "@/lib/ai/tools/search-knowledge";
import { ChatbotError } from "@/lib/errors";
import { requireVoiceUser, voiceErrorResponse } from "@/lib/voice/server";
import { findEasilyConfused, findUnclearDrugs } from "@/lib/voice/vocabulary";

const schema = z.discriminatedUnion("name", [
  z.object({
    drugNamesConfirmed: z.boolean().optional(),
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
      const { drugNamesConfirmed, query } = parsed.data;
      const unclear = drugNamesConfirmed ? [] : findUnclearDrugs(query);

      // Searching a misheard name could return another drug's dose.
      if (unclear.length > 0) {
        return Response.json({ chunks: [], needsConfirmation: unclear });
      }

      return Response.json({
        // Built-in TB notes are listed first, so ask for enough results that
        // the full guidelines, which hold the doses, are included as well.
        ...(await searchHealthcareKnowledge({ query, topK: 8 })),
        easilyConfused: findEasilyConfused(query),
      });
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
