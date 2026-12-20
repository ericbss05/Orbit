import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { AgentConfig, AgentWorkflows, ChannelAgents, Channels, db, Tools } from "@/db";
import { buildAvatarUrl, normalizeAvatarColor } from "@/lib/avatar";
import type { TeamProposal } from "@/lib/openai/agent-response-schema";

export const MAX_TEAM_AGENTS = 6;
/** Garde-fou moindre privilège : un agent proposé n'a jamais plus de N outils. */
export const MAX_PROPOSED_TOOLS_PER_AGENT = 5;

const editedTeamSchema = z.object({
    channelName: z.string().trim().min(1).max(80),
    mainAgentIndex: z.number().int().min(0),
    agents: z.array(z.object({
        name: z.string().trim().min(1).max(60),
        description: z.string().trim().max(6000),
        avatarSeed: z.string().trim().min(1).max(80),
        avatarColor: z.string(),
        toolsReason: z.string().trim().max(500).default(""),
        toolSlugs: z.array(z.string()).max(50),
    })).min(1).max(MAX_TEAM_AGENTS),
});

type Fail = { status: number; error: string };

/** Valide une équipe (proposée par le modèle ou éditée par l'utilisateur) contre le catalogue. */
function normalizeTeam(raw: unknown, catalogSlugs: string[]): { team: TeamProposal } | Fail {
    const parsed = editedTeamSchema.safeParse(raw);
    if (!parsed.success) return { status: 400, error: "Invalid team: check the names, prompts and agent count (max 6)." };

    const canonical = new Map(catalogSlugs.map((slug) => [slug.toLowerCase(), slug]));
    const names = new Set<string>();
    for (const agent of parsed.data.agents) {
        const key = agent.name.toLowerCase();
        if (names.has(key)) return { status: 400, error: `Two agents are named "${agent.name}": names must be unique.` };
        names.add(key);
    }

    const unknownTool = parsed.data.agents.flatMap((a) => a.toolSlugs).find((s) => !canonical.has(s.toLowerCase()));
    if (unknownTool) return { status: 400, error: `Unknown tool: ${unknownTool}` };

    return {
        team: {
            channelName: parsed.data.channelName,
            mainAgentIndex: Math.min(parsed.data.mainAgentIndex, parsed.data.agents.length - 1),
            workflowId: null,
            agents: parsed.data.agents.map((agent, index) => ({
                ...agent,
                avatarColor: normalizeAvatarColor(agent.avatarColor, index),
                toolSlugs: [...new Set(agent.toolSlugs.map((s) => canonical.get(s.toLowerCase())!))],
            })),
        },
    };
}

/**
 * Nettoie la proposition du modèle (outils hors catalogue retirés, noms
 * dédupliqués, 6 agents max) et l'enregistre en attente d'approbation.
 * Retourne null si rien d'exploitable.
 */
export async function persistTeamProposal(p: {
    proposal: TeamProposal;
    catalogSlugs: string[];
    agentId: string;
    userEmail: string;
    timezone: string;
}): Promise<TeamProposal | null> {
    const canonical = new Map(p.catalogSlugs.map((slug) => [slug.toLowerCase(), slug]));
    const seen = new Set<string>();
    const agents = p.proposal.agents
        .filter((agent) => {
            const key = agent.name.trim().toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(0, MAX_TEAM_AGENTS)
        .map((agent) => ({
            ...agent,
            name: agent.name.trim().slice(0, 60),
            description: agent.description.trim().slice(0, 6000),
            avatarSeed: agent.avatarSeed.trim().slice(0, 80) || agent.name.trim(),
            toolSlugs: [...new Set(agent.toolSlugs.map((s) => canonical.get(s.toLowerCase())).filter((s): s is string => Boolean(s)))]
                .slice(0, MAX_PROPOSED_TOOLS_PER_AGENT),
        }));
    if (agents.length === 0) return null;

    const normalized = normalizeTeam(
        { channelName: p.proposal.channelName.trim() || agents[0].name, mainAgentIndex: Math.max(0, Math.round(p.proposal.mainAgentIndex) || 0), agents },
        p.catalogSlugs
    );
    if ("error" in normalized) return null;

    // Une nouvelle proposition remplace les précédentes encore en attente.
    await db.update(AgentWorkflows).set({ status: "cancelled", updatedAt: new Date() }).where(and(
        eq(AgentWorkflows.agentId, p.agentId),
        eq(AgentWorkflows.userEmail, p.userEmail),
        eq(AgentWorkflows.status, "pending_approval"),
        sql`${AgentWorkflows.state}->>'kind' = 'team_proposal'`,
    ));

    const workflowId = crypto.randomUUID();
    const team = { ...normalized.team, workflowId };
    await db.insert(AgentWorkflows).values({
        id: workflowId,
        agentId: p.agentId,
        userEmail: p.userEmail,
        status: "pending_approval",
        state: { kind: "team_proposal", proposal: team, timezone: p.timezone },
    });
    return team;
}

/**
 * Approbation par l'utilisateur : crée les agents, le channel et ses membres en
 * une seule transaction. `edited` est la version éventuellement modifiée à la main.
 */
export async function approveTeamProposal(userEmail: string, workflowId: string, edited: unknown) {
    const catalog = await db.select({ slug: Tools.slug }).from(Tools).where(eq(Tools.isActive, true));
    const normalized = normalizeTeam(edited, catalog.map((t) => t.slug));
    if ("error" in normalized) return normalized;
    const { team } = normalized;

    // Verrou atomique : une proposition ne peut être approuvée qu'une fois.
    const [claimed] = await db.update(AgentWorkflows)
        .set({ status: "executing", decision: "approved", updatedAt: new Date() })
        .where(and(
            eq(AgentWorkflows.id, workflowId),
            eq(AgentWorkflows.userEmail, userEmail),
            eq(AgentWorkflows.status, "pending_approval"),
            sql`${AgentWorkflows.state}->>'kind' = 'team_proposal'`,
        ))
        .returning({ id: AgentWorkflows.id, agentId: AgentWorkflows.agentId, state: AgentWorkflows.state });
    if (!claimed) return { status: 409, error: "This proposal is no longer pending." } as Fail;

    try {
        const channelId = crypto.randomUUID();
        const agentIds = team.agents.map(() => crypto.randomUUID());

        await db.transaction(async (tx) => {
            await tx.insert(AgentConfig).values(team.agents.map((agent, index) => ({
                agentId: agentIds[index],
                name: agent.name,
                description: agent.description,
                agentImage: buildAvatarUrl(agent.avatarSeed, agent.avatarColor),
                toolAllowlist: agent.toolSlugs,
                parentAgentId: claimed.agentId, // sous-agent : pas de channel par défaut
                userEmail,
            })));
            await tx.insert(Channels).values({
                id: channelId,
                userEmail,
                name: team.channelName,
                mainAgentId: agentIds[team.mainAgentIndex],
            });
            await tx.insert(ChannelAgents).values(agentIds.map((agentId, position) => ({ channelId, agentId, position })));
        });

        const result = { channelId, agentIds };
        await db.update(AgentWorkflows).set({
            status: "completed",
            state: { ...(claimed.state as object), proposal: { ...team, workflowId }, result },
            updatedAt: new Date(),
        }).where(eq(AgentWorkflows.id, workflowId));

        return { status: 200, ...result };
    } catch (error) {
        console.error("Unable to create the approved team", error);
        // La proposition redevient approuvable : rien n'a été créé (transaction annulée).
        await db.update(AgentWorkflows)
            .set({ status: "pending_approval", decision: null, updatedAt: new Date() })
            .where(eq(AgentWorkflows.id, workflowId));
        return { status: 500, error: "Unable to create the team. Nothing was created, please try again." } as Fail;
    }
}
