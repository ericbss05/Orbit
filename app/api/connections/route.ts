import { authOptions } from "@/app/api/auth/[...nextauth]/route"
import { AgentConfig, db, Tools } from "@/db"
import { setAgentToolConnection } from "@/lib/agent-tools"
import { composio } from "@/lib/composio/composio"
import { getActiveConnectedAccounts } from "@/lib/composio/service"
import { and, eq } from "drizzle-orm"
import { getServerSession } from "next-auth"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

/**
 * Connexions du compte : la table `tools` est le catalogue (outils actifs), Composio dit lesquels sont
 * connectés pour cet utilisateur. Indépendant de tout agent : les agents voient les outils connectés
 * (restreints éventuellement par leur liste blanche).
 */

async function requireUser() {
  const session = await getServerSession(authOptions)
  return session?.user?.email ?? null
}

async function findActiveTool(slug: string) {
  const [tool] = await db
    .select()
    .from(Tools)
    .where(and(eq(Tools.slug, slug), eq(Tools.isActive, true)))
    .limit(1)
  return tool ?? null
}

export async function GET(req: NextRequest) {
  const userEmail = await requireUser()
  if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Statut d'un seul outil (sondage pendant l'autorisation OAuth).
  const toolkitSlug = req.nextUrl.searchParams.get("toolkitSlug")
  if (toolkitSlug) {
    const tool = await findActiveTool(toolkitSlug)
    if (!tool) return NextResponse.json({ error: "Tool not found" }, { status: 404 })
    const accounts = await getActiveConnectedAccounts(userEmail, [tool.slug])
    return NextResponse.json({ isConnected: Boolean(accounts[tool.slug.toLowerCase()]?.length) })
  }

  const tools = await db.select().from(Tools).where(eq(Tools.isActive, true))
  const accounts = await getActiveConnectedAccounts(userEmail, tools.map((t) => t.slug))

  return NextResponse.json({
    tools: tools
      .map((tool) => ({
        slug: tool.slug,
        name: tool.name,
        description: tool.description,
        icon: tool.icon,
        category: tool.category ?? "General",
        isConnected: Boolean(accounts[tool.slug.toLowerCase()]?.length),
      }))
      .sort((a, b) => Number(b.isConnected) - Number(a.isConnected) || a.name.localeCompare(b.name)),
  })
}

const bodySchema = z.object({ toolkitSlug: z.string().min(1) })

/** Démarre l'autorisation OAuth : renvoie l'URL de connexion du fournisseur. */
export async function POST(req: NextRequest) {
  const userEmail = await requireUser()
  if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: "Invalid connection request" }, { status: 400 })

  const tool = await findActiveTool(parsed.data.toolkitSlug)
  if (!tool) return NextResponse.json({ error: "Tool not found or unavailable" }, { status: 404 })

  try {
    const composioSession = await composio.sessions.create(userEmail)
    const request = await composioSession.authorize(tool.slug, {
      callbackUrl: `${req.nextUrl.origin}/workspace/connections`,
    })
    if (!request.redirectUrl) {
      return NextResponse.json({ error: "This tool did not provide an authorization URL" }, { status: 502 })
    }
    return NextResponse.json({ redirectUrl: request.redirectUrl })
  } catch (error) {
    console.error("Unable to start tool connection", error)
    return NextResponse.json({ error: "Unable to start tool connection" }, { status: 502 })
  }
}

/** Déconnecte le compte de l'utilisateur pour cet outil, pour tous ses agents. */
export async function DELETE(req: NextRequest) {
  const userEmail = await requireUser()
  if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json())
  if (!parsed.success) return NextResponse.json({ error: "Invalid disconnect request" }, { status: 400 })

  const [tool] = await db.select({ slug: Tools.slug }).from(Tools).where(eq(Tools.slug, parsed.data.toolkitSlug)).limit(1)
  if (!tool) return NextResponse.json({ error: "Tool not found" }, { status: 404 })

  try {
    const accounts = await composio.connectedAccounts.list({
      userIds: [userEmail],
      toolkitSlugs: [tool.slug],
      statuses: ["ACTIVE"],
    })
    await Promise.all(accounts.items.map((account) => composio.connectedAccounts.delete(account.id)))

    const agents = await db.select({ agentId: AgentConfig.agentId }).from(AgentConfig).where(eq(AgentConfig.userEmail, userEmail))
    await Promise.all(agents.map((a) => setAgentToolConnection(a.agentId, userEmail, tool.slug, false)))

    return NextResponse.json({ isConnected: false })
  } catch (error) {
    console.error("Unable to disconnect tool", error)
    return NextResponse.json({ error: "Unable to disconnect tool" }, { status: 502 })
  }
}
