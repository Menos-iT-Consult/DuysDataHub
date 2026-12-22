export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

import { NextRequest } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { processOne } from "@/workers/runner";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  const authorization = request.headers.get("authorization");
  const supplied = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  const suppliedHash = createHash("sha256").update(supplied).digest();
  const secretHash = createHash("sha256").update(secret).digest();
  if (!timingSafeEqual(suppliedHash, secretHash)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  let processed = 0;
  try {
    for (let index = 0; index < 20; index += 1) {
      const worked = await processOne();
      if (!worked) break;
      processed += 1;
    }
    return Response.json({ processed });
  } catch {
    console.error("Scheduled job processing failed");
    return Response.json({ error: "Worker processing failed." }, { status: 500 });
  }
}
