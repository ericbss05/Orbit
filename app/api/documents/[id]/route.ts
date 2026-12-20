import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { deleteDocument, getDocumentDownloadUrl, getDocumentText, getDocumentView, updateTextDocument } from "@/lib/documents";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await params;
    return (await deleteDocument(session.user.email, id))
        ? NextResponse.json({ ok: true })
        : NextResponse.json({ error: "Not found" }, { status: 404 });
}

/** Renvoie un lien de téléchargement temporaire du fichier d'origine. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // ?view=1 : contenu prêt à afficher dans l'app.
    if (new URL(req.url).searchParams.get("view")) {
        try {
            const view = await getDocumentView(session.user.email, (await params).id);
            return view ? NextResponse.json(view) : NextResponse.json({ error: "Not found" }, { status: 404 });
        } catch (error) {
            console.error("Document preview failed", error);
            return NextResponse.json({ error: "Aperçu indisponible pour ce document." }, { status: 422 });
        }
    }
    // ?content=1 : texte d'un document texte, pour le modifier.
    if (new URL(req.url).searchParams.get("content")) {
        const doc = await getDocumentText(session.user.email, (await params).id);
        return doc ? NextResponse.json({ name: doc.name.replace(/\.(md|markdown|txt)$/i, ""), text: doc.content }) : NextResponse.json({ error: "Not editable" }, { status: 404 });
    }
    const url = await getDocumentDownloadUrl(session.user.email, (await params).id);
    return url ? NextResponse.json({ url }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

/** Body { title, text } : remplace un document texte (le nouvel identifiant est renvoyé). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json().catch(() => null);
    if (typeof body?.text !== "string" || !body.text.trim()) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    try {
        const doc = await updateTextDocument(session.user.email, (await params).id, typeof body.title === "string" ? body.title : "", body.text.slice(0, 200_000));
        return doc ? NextResponse.json({ document: doc }) : NextResponse.json({ error: "Not found" }, { status: 404 });
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "Impossible de modifier ce document." }, { status: 422 });
    }
}
