type GuidelineChunk = {
  content: string;
  metadata?: Record<string, unknown>;
  source: string;
};

type PatientRecord = {
  confidence: number;
  createdAt: string;
  diagnosis: string;
  patientId: string;
  patientName: string;
  tbDecision: unknown;
};

/** Stops record text being read as Markdown. */
function plain(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/[\\`*_[\]<>|#]/g, "\\$&")
    .trim();
}

function excerpt(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max).trimEnd()}…` : value;
}

/** Sources shown beside a spoken answer so doses can be checked by eye. */
export function formatGuidelines(query: string, chunks: GuidelineChunk[]) {
  const items = chunks.map((chunk) => {
    const title = chunk.metadata?.title;
    const heading =
      typeof title === "string"
        ? `**${plain(title)}** (${plain(chunk.source)})`
        : `**${plain(chunk.source)}**`;
    return `- ${heading}: ${plain(excerpt(chunk.content, 1200))}`;
  });
  return `**Guideline sources for “${plain(query)}”**\n\n${items.join("\n")}`;
}

export function formatPatientRecords(records: PatientRecord[]) {
  const [{ patientId, patientName }] = records;
  const rows = records.slice(0, 10).map((record) => {
    const label = (record.tbDecision as { label?: unknown } | null)?.label;
    const cells = [
      new Date(record.createdAt).toLocaleDateString(),
      plain(record.diagnosis),
      `${(record.confidence * 100).toFixed(1)}%`,
      typeof label === "string" ? plain(label) : "Not recorded",
    ];
    return `| ${cells.join(" | ")} |`;
  });
  return [
    `**Records for ${plain(patientName)} (ID ${plain(patientId)})**`,
    "",
    "| Date | X-ray model prediction | Confidence | TB classification |",
    "|---|---|---|---|",
    ...rows,
  ].join("\n");
}
