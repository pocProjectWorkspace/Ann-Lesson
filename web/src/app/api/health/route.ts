import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";

/** GET /api/health → 200 when the app and database are reachable. Used by Docker and load balancers. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true, db: "up", time: new Date().toISOString() });
  } catch (e) {
    // The reason goes to the logs, not to whoever is probing the endpoint.
    reportError(e, { where: "health" });
    return NextResponse.json({ ok: false, db: "down" }, { status: 503 });
  }
}
