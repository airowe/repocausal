import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { hasRole } from "@/lib/auth/session";
import { EvidenceLedger } from "@/lib/audit/evidence-ledger";
import { apiErrorResponse } from "@/lib/http/api-error";
import { securitySettings } from "@/lib/runtime/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  if (!hasRole(session, "admin")) return NextResponse.json({ error: "Admin role required." }, { status: 403 });
  const privateKey = securitySettings().ledgerSigningKey;
  if (!privateKey) return NextResponse.json({ error: "Evidence signing key is not configured." }, { status: 503 });
  try {
    const attestation = await new EvidenceLedger().exportAttestation({ privateKey, signer: session.sub });
    return new NextResponse(JSON.stringify(attestation, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="causehound-evidence-attestation.json"' } });
  } catch (error) { return apiErrorResponse(error, { status: 409, code: "ATTESTATION_FAILED", message: "Evidence attestation could not be created." }); }
}
