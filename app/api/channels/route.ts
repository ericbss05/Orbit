import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../auth/[...nextauth]/route";
import { createChannel, listChannels } from "@/lib/channels";

export async function GET(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await listChannels(session.user.email, req.nextUrl.searchParams.get("projectId"));
    return NextResponse.json(body, { status });
}

/** Body : { name, description?, agentIds: string[] } */
export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const payload = await req.json().catch(() => null);
    const { status, body } = await createChannel(session.user.email, payload);
    return NextResponse.json(body, { status });
}
