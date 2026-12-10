import "server-only";
import { db } from "../db";

export const FEATURE_LABELS: Record<string, string> = {
  "page-read": "Reading book pages",
  "page-translate": "Read-aloud translation",
  "lesson-plan": "Lesson plans",
  quiz: "Quizzes",
  worksheet: "Worksheets",
  buddy: "Reading buddy answers",
  practice: "Practice questions",
  "parent-report": "Parent reports",
  "weekly-summary": "Weekly summaries",
};
export const featureLabel = (f: string) => FEATURE_LABELS[f] ?? f;

/** This month's AI requests and tokens for a school, by feature, busiest first. */
export async function aiUsageThisMonth(schoolId: string) {
  const d = new Date();
  const from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const rows = await db.aiUsage.groupBy({ by: ["feature"], where: { schoolId, createdAt: { gte: from } }, _count: { _all: true }, _sum: { inputTokens: true, outputTokens: true } });
  const features = rows
    .map((r) => ({ feature: r.feature, label: featureLabel(r.feature), requests: r._count._all, inputTokens: r._sum.inputTokens ?? 0, outputTokens: r._sum.outputTokens ?? 0 }))
    .sort((a, b) => b.requests - a.requests);
  return {
    features,
    requests: features.reduce((a, f) => a + f.requests, 0),
    inputTokens: features.reduce((a, f) => a + f.inputTokens, 0),
    outputTokens: features.reduce((a, f) => a + f.outputTokens, 0),
  };
}
