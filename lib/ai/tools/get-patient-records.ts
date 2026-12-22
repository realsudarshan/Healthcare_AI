import { tool } from "ai";
import type { Session } from "next-auth";
import { z } from "zod";
import {
  getPatientXrayRecords,
  getPatientXrayRecordsByPatientId,
} from "@/lib/db/queries";

function summarizeRecord(
  record: Awaited<ReturnType<typeof getPatientXrayRecordsByPatientId>>[number]
) {
  return {
    allProbabilities: record.allProbs,
    confidence: Number.parseFloat(record.confidence),
    createdAt: record.createdAt.toISOString(),
    diagnosis: record.prediction,
    patientId: record.patientId,
    patientMetadata: record.patientMetadata,
    patientName: record.patientName,
    recordId: record.id,
    tbDecision: record.tbDecision,
  };
}

function normalizePatientId(patientId: string) {
  return patientId.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Speech-to-text may return "p 001" for "P-001". When the exact ID has no
 * records, match ignoring case and punctuation, but only if that leaves a
 * single patient ID, so an ambiguous ID never resolves to the wrong patient.
 */
async function findBySpokenId(patientId: string, userId: string) {
  const spokenId = normalizePatientId(patientId);
  if (!spokenId) {
    return [];
  }
  const matches = (await getPatientXrayRecords({ userId })).filter(
    (record) => normalizePatientId(record.patientId) === spokenId
  );
  return new Set(matches.map((record) => record.patientId)).size === 1
    ? matches
    : [];
}

export async function findPatientRecords({
  matchSpokenId = false,
  patientId,
  userId,
}: {
  matchSpokenId?: boolean;
  patientId: string;
  userId: string;
}) {
  const requestedId = patientId.trim();
  let records = await getPatientXrayRecordsByPatientId({
    patientId: requestedId,
    userId,
  });

  if (records.length === 0 && matchSpokenId) {
    records = await findBySpokenId(requestedId, userId);
  }

  return {
    count: records.length,
    patientId: records[0]?.patientId ?? requestedId,
    records: records.map(summarizeRecord),
    reminder:
      "Image data is not included in chat responses. Open Patient Records and click View to inspect the X-ray image.",
    status: records.length > 0 ? "found" : "not_found",
  };
}

export const getPatientRecords = ({ session }: { session: Session }) =>
  tool({
    description:
      "Look up the logged-in user's saved X-ray diagnostic records for a patient ID. Use when the user asks to show patient data, history, lab details, TB details, diagnosis, confidence, or clinical metadata for a specific patient ID.",
    execute: async ({ patientId }) => {
      if (!session.user?.id) {
        return { error: "Unauthorized." };
      }

      return await findPatientRecords({ patientId, userId: session.user.id });
    },
    inputSchema: z.object({
      patientId: z
        .string()
        .min(1)
        .max(128)
        .describe("Exact patient ID to look up, for example 49."),
    }),
  });
