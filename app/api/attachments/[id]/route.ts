import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { confirmUpload, getReadyAttachment, signedUrlFor } from "@/lib/attachments";
import { describeStorageError } from "@/lib/storage/r2";

type Ctx = { params: Promise<{ id: string }> };

/** Sert un fichier : redirige vers une URL R2 signée de courte durée (réservé au propriétaire). */
export async function GET(_req: NextRequest, { params }: Ctx) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const row = await getReadyAttachment(session.user.email, (await params).id);
    if (!row) return NextResponse.json({ error: "File not found" }, { status: 404 });

    const response = NextResponse.redirect(await signedUrlFor(row, 600), 302);
    response.headers.set("Cache-Control", "private, max-age=300");
    return response;
}

/** Valide un envoi terminé (vérifie que le fichier est bien dans R2). */
export async function PATCH(_req: NextRequest, { params }: Ctx) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const result = await confirmUpload(session.user.email, (await params).id);
        if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({ attachment: result.attachment });
    } catch (error) {
        console.error("Confirming the upload failed", error);
        return NextResponse.json({ error: describeStorageError(error) }, { status: 502 });
    }
}
