import "server-only";
import { aiAllowance } from "./client";
import type { AiViewer } from "@/components/ai/page-text-client";

/** The book viewer's AI settings for this file, or undefined when the school has AI off or the server has no AI key. */
export async function aiViewerFor(schoolId: string, fileId: string, token?: string): Promise<AiViewer | undefined> {
  const a = await aiAllowance(schoolId);
  return a.enabled && a.configured ? { fileId, token } : undefined;
}
