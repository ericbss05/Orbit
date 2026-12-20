import { authOptions } from "@/app/api/auth/[...nextauth]/route"
import { AgentConfig, AgentWorkflows, ChannelAgents, Channels, db } from "@/db"
import { canAlwaysApprove } from "@/lib/agent-chat/approval"
import { and, desc, eq, inArray } from "drizzle-orm"
import { getServerSession } from "next-auth"
import { NextRequest, NextResponse } from "next/server"

/** Validations en attente pour un agent : actions de routines en pause (panneau de droite). */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const agentId = req.nextUrl.searchParams.get("agentId")
  const channelId = req.nextUrl.searchParams.get("channelId")
  if (!agentId && !channelId) return NextResponse.json({ error: "Missing agentId" }, { status: 400 })

  // Un groupe réunit les validations en attente de tous ses agents.
  let agentIds: string[] = agentId ? [agentId] : []
  if (channelId) {
    const [channel] = await db.select({ id: Channels.id }).from(Channels)
      .where(and(eq(Channels.id, channelId), eq(Channels.userEmail, session.user.email))).limit(1)
    if (!channel) return NextResponse.json({ error: "Channel not found" }, { status: 404 })
    agentIds = (await db.select({ agentId: ChannelAgents.agentId }).from(ChannelAgents).where(eq(ChannelAgents.channelId, channelId))).map((m) => m.agentId)
  }
  const names = new Map(
    (await db.select({ agentId: AgentConfig.agentId, name: AgentConfig.name }).from(AgentConfig).where(eq(AgentConfig.userEmail, session.user.email))).map((a) => [a.agentId, a.name])
  )

  const rows = await db
    .select({ id: AgentWorkflows.id, agentId: AgentWorkflows.agentId, state: AgentWorkflows.state, createdAt: AgentWorkflows.createdAt })
    .from(AgentWorkflows)
    .where(
      and(
        // Un groupe lit les validations de ses routines (par état), quel que soit l'agent qui les exécute.
        channelId ? undefined : inArray(AgentWorkflows.agentId, agentIds),
        eq(AgentWorkflows.userEmail, session.user.email),
        eq(AgentWorkflows.status, "pending_approval")
      )
    )
    .orderBy(desc(AgentWorkflows.createdAt))

  const approvals = rows.flatMap((row) => {
    const state = row.state as {
      kind?: string
      routineName?: string
      channelId?: string | null
      actions?: Array<{ tool: string; summary: string; level: number | null; label: string | null }>
    } | null
    if (state?.kind !== "routine_execution") return []
    // Les validations d'une routine de groupe n'apparaissent que dans le groupe ; celles d'un agent, chez l'agent.
    if (channelId ? state.channelId !== channelId : state.channelId) return []
    const actions = state.actions ?? []
    return [{
      workflowId: row.id,
      agentId: row.agentId,
      agentName: names.get(row.agentId) ?? null,
      routineName: state.routineName ?? "Routine",
      actions,
      canAlwaysApprove: canAlwaysApprove(actions),
      createdAt: row.createdAt,
    }]
  })

  return NextResponse.json({ approvals })
}
