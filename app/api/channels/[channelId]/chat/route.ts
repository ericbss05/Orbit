import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { ndjsonResponse, wantsStream } from "@/lib/chat-stream";
import { getChannelHistory, handleChannelPost, truncateChannelHistory } from "@/lib/channels";

type Ctx = { params: Promise<{ channelId: string }> };

async function email() {
    return (await getServerSession(authOptions))?.user?.email ?? null;
}

export async function GET(_req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await getChannelHistory((await params).channelId, userEmail);
    return NextResponse.json(body, { status });
}

/** Body : { content, messageId?, timezone? } → { messages: réponses des agents } */
export async function POST(req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const payload = await req.json().catch(() => null);
    const channelId = (await params).channelId;
    if (wantsStream(req)) {
        return ndjsonResponse((onEvent) => handleChannelPost(userEmail, channelId, payload, onEvent));
    }
    const { status, body } = await handleChannelPost(userEmail, channelId, payload);
    return NextResponse.json(body, { status });
}

/** Body : { messageId } — supprime ce message utilisateur et les suivants. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const payload = await req.json().catch(() => null);
    if (typeof payload?.messageId !== "string" || !payload.messageId) {
        return NextResponse.json({ error: "Missing messageId" }, { status: 400 });
    }
    const { status, body } = await truncateChannelHistory((await params).channelId, userEmail, payload.messageId);
    return NextResponse.json(body, { status });
}
