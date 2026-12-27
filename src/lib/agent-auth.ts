import crypto from "node:crypto";
import { NextRequest } from "next/server";

export function verifyAgentSecret(request: NextRequest): boolean {
  const expected = process.env.AGENT_SECRET;
  const provided = request.headers.get("x-agent-secret");

  if (!expected || !provided) return false;

  const hashA = crypto.createHash("sha256").update(provided).digest();
  const hashB = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
