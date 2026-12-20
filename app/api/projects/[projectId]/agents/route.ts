import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { setProjectAgents } from "@/lib/projects";

/** PUT { agentIds: string[] } : remplace les agents invités dans le projet. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
    const userEmail = (await getServerSession(authOptions))?.user?.email;
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const payload = await req.json().catch(() => null);
    const { status, body } = await setProjectAgents((await params).projectId, userEmail, payload?.agentIds);
    return NextResponse.json(body, { status });
}
