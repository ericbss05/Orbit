import { getServerSession } from "next-auth"
import { redirect } from "next/navigation"

import { AgentConfig, db } from "@/db"
import { authOptions } from "@/app/api/auth/[...nextauth]/route"
import { NewConversation } from "@/components/custom/workspace/NewConversation"
import { and, desc, eq, isNull } from "drizzle-orm"

async function WorkspacePage() {
  const session = await getServerSession(authOptions)

  if (!session?.user?.email) {
    redirect("/sign-in?callbackUrl=/workspace")
  }

  // Les sous-agents n'ont pas de conversation propre : on ne propose que les agents.
  const agents = await db
    .select({ agentId: AgentConfig.agentId, name: AgentConfig.name, agentImage: AgentConfig.agentImage })
    .from(AgentConfig)
    .where(and(eq(AgentConfig.userEmail, session.user.email), isNull(AgentConfig.parentAgentId)))
    .orderBy(desc(AgentConfig.createdAt))

  if (agents.length === 0) redirect("/workspace/create")

  return <NewConversation agents={agents} />
}

export default WorkspacePage
