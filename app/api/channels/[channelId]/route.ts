import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { deleteChannel, getChannel, updateChannel } from "@/lib/channels";

type Ctx = { params: Promise<{ channelId: string }> };

async function email() {
    return (await getServerSession(authOptions))?.user?.email ?? null;
}

export async function GET(_req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await getChannel((await params).channelId, userEmail);
    return NextResponse.json(body, { status });
}

/** Body : { name?, description?, agentIds? } — agentIds remplace la liste des membres. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const payload = await req.json().catch(() => null);
    const { status, body } = await updateChannel((await params).channelId, userEmail, payload);
    return NextResponse.json(body, { status });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await deleteChannel((await params).channelId, userEmail);
    return NextResponse.json(body, { status });
}
