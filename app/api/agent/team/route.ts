import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { approveTeamProposal } from "@/lib/teams";

/**
 * POST /api/agent/team
 * Body : { workflowId, team } — `team` est la proposition, éventuellement modifiée
 * par l'utilisateur. C'est le seul endroit qui crée les agents et le channel : il
 * n'est appelé qu'après le clic d'approbation de l'utilisateur.
 */
export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const payload = await req.json().catch(() => null);
    if (typeof payload?.workflowId !== "string" || !payload.workflowId) {
        return NextResponse.json({ error: "Missing workflowId" }, { status: 400 });
    }

    const result = await approveTeamProposal(session.user.email, payload.workflowId, payload.team);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ channelId: result.channelId, agentIds: result.agentIds });
}
