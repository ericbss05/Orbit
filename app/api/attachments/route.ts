import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../auth/[...nextauth]/route";
import { createUploadSlot } from "@/lib/attachments";
import { isR2Configured } from "@/lib/storage/r2";

/**
 * POST { name, mime, size } → { attachment, uploadUrl, contentType }
 * Le navigateur envoie ensuite le fichier avec un PUT sur `uploadUrl` (même Content-Type),
 * puis appelle PATCH /api/attachments/[id] pour valider l'envoi.
 */
export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!isR2Configured()) return NextResponse.json({ error: "File storage is not configured on this server." }, { status: 503 });

    const payload = await req.json().catch(() => null);
    const result = await createUploadSlot(session.user.email, { name: payload?.name, mime: payload?.mime, size: payload?.size });
    if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ attachment: result.attachment, uploadUrl: result.uploadUrl, contentType: result.contentType });
}
