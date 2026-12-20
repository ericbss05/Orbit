import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { getPdfBytes } from "@/lib/documents";

/** PDF d'un document, servi par l'app pour l'afficher en ligne (même origine, pas de téléchargement). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const bytes = await getPdfBytes(session.user.email, (await params).id);
    if (!bytes) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new Response(Buffer.from(bytes), {
        headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": "inline",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=300",
        },
    });
}
