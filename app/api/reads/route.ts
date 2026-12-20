import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../auth/[...nextauth]/route";
import { getUnread, markRead } from "@/lib/unread";

/** GET → conversations non lues (« agent:<id>» / « channel:<id> »). */
export async function GET() {
    const email = (await getServerSession(authOptions))?.user?.email;
    if (!email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
        return NextResponse.json({ unread: await getUnread(email) });
    } catch (error) {
        console.error("Unable to compute unread conversations", error);
        return NextResponse.json({ unread: [] });
    }
}

/** POST { kind, id } → la conversation vient d'être lue. */
export async function POST(req: NextRequest) {
    const email = (await getServerSession(authOptions))?.user?.email;
    if (!email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    if ((body?.kind !== "agent" && body?.kind !== "channel") || typeof body.id !== "string" || !body.id || body.id.length > 100) {
        return NextResponse.json({ error: "Invalid conversation" }, { status: 400 });
    }
    await markRead(email, body.kind, body.id);
    return NextResponse.json({ ok: true });
}
