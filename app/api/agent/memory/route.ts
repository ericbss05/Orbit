import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { getOwnedAgent } from "@/lib/agent-chat/handle-chat";
import { deleteMemory, listMemories, saveMemories } from "@/lib/memory";
import { isMemoryConfigured } from "@/lib/memory/embeddings";

async function authorize(agentId: string | null | undefined) {
    const session = await getServerSession(authOptions);
    const email = session?.user?.email;
    if (!email) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) } as const;
    if (!agentId || !(await getOwnedAgent(agentId, email))) {
        return { error: NextResponse.json({ error: "Agent not found" }, { status: 404 }) } as const;
    }
    return { email, agentId } as const;
}

/** GET ?agentId → souvenirs de l'agent. */
export async function GET(req: NextRequest) {
    const auth = await authorize(req.nextUrl.searchParams.get("agentId"));
    if ("error" in auth) return auth.error;
    return NextResponse.json({ enabled: isMemoryConfigured(), memories: await listMemories(auth.agentId, auth.email) });
}

/** POST { agentId, content } → ajoute un souvenir à la main. */
export async function POST(req: NextRequest) {
    const body = await req.json().catch(() => ({}));
    const auth = await authorize(body?.agentId);
    if ("error" in auth) return auth.error;
    if (typeof body.content !== "string" || body.content.trim().length < 3) {
        return NextResponse.json({ error: "Memory text is too short." }, { status: 400 });
    }
    try {
        await saveMemories({ agentId: auth.agentId, userEmail: auth.email, facts: [body.content], source: "user" });
    } catch (error) {
        console.error("Unable to save memory", error);
        return NextResponse.json({ error: "Unable to save this memory." }, { status: 502 });
    }
    return NextResponse.json({ memories: await listMemories(auth.agentId, auth.email) });
}

/** DELETE ?agentId&id → supprime un souvenir ; sans id, efface toute la mémoire de l'agent. */
export async function DELETE(req: NextRequest) {
    const auth = await authorize(req.nextUrl.searchParams.get("agentId"));
    if ("error" in auth) return auth.error;
    const deleted = await deleteMemory(auth.agentId, auth.email, req.nextUrl.searchParams.get("id") ?? undefined);
    return NextResponse.json({ deleted });
}
