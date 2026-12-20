import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { relayUpload } from "@/lib/attachments";
import { describeStorageError } from "@/lib/storage/r2";

/**
 * PUT (corps = le fichier) : envoi de secours via le serveur quand le PUT direct vers R2
 * n'est pas possible depuis le navigateur. Le client appelle ensuite PATCH /api/attachments/[id].
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const bytes = new Uint8Array(await req.arrayBuffer());
        const result = await relayUpload(session.user.email, (await params).id, bytes);
        if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error("Relay upload to R2 failed", error);
        return NextResponse.json({ error: describeStorageError(error) }, { status: 502 });
    }
}
