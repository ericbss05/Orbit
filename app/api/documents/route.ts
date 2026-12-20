import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../auth/[...nextauth]/route";
import { addDocument, isScopeKind, listDocuments, MAX_FILE_BYTES, ownsScope, textToFile } from "@/lib/documents";

/** GET ?scopeKind=agent|channel|project&scopeId=… → documents de cette portée. */
export async function GET(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const kind = req.nextUrl.searchParams.get("scopeKind");
    const id = req.nextUrl.searchParams.get("scopeId");
    if (!isScopeKind(kind) || !id) return NextResponse.json({ error: "Invalid scope" }, { status: 400 });
    if (!(await ownsScope(session.user.email, { kind, id }))) return NextResponse.json({ error: "Not found" }, { status: 404 });

    return NextResponse.json({ documents: await listDocuments(session.user.email, { kind, id }) });
}

/** POST multipart : file, scopeKind, scopeId. Le texte est extrait et indexé côté serveur. */
export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // Texte saisi à la main (JSON) : enregistré comme fichier Markdown.
    if (req.headers.get("content-type")?.includes("application/json")) {
        const body = await req.json().catch(() => null);
        if (!isScopeKind(body?.scopeKind) || typeof body?.scopeId !== "string" || typeof body?.text !== "string" || !body.text.trim()) {
            return NextResponse.json({ error: "Invalid request" }, { status: 400 });
        }
        if (!(await ownsScope(session.user.email, { kind: body.scopeKind, id: body.scopeId }))) return NextResponse.json({ error: "Not found" }, { status: 404 });
        try {
            const file = textToFile(typeof body.title === "string" ? body.title : "", body.text.slice(0, 200_000));
            return NextResponse.json({ document: await addDocument(session.user.email, { kind: body.scopeKind, id: body.scopeId }, file) });
        } catch (error) {
            return NextResponse.json({ error: error instanceof Error ? error.message : "Impossible d'enregistrer ce texte." }, { status: 422 });
        }
    }

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    const kind = form?.get("scopeKind");
    const id = form?.get("scopeId");
    if (!(file instanceof File) || !isScopeKind(kind) || typeof id !== "string" || !id) {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "Fichier trop volumineux (max 10 Mo)." }, { status: 413 });
    if (!(await ownsScope(session.user.email, { kind, id }))) return NextResponse.json({ error: "Not found" }, { status: 404 });

    try {
        const result = await addDocument(session.user.email, { kind, id }, {
            name: file.name, mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()),
        });
        return NextResponse.json({ document: result });
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "Impossible d'ajouter ce document." }, { status: 422 });
    }
}
