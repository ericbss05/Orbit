import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { AgentConfig, ChannelAgents, Channels, db, ProjectAgents, Projects } from "@/db";
import { deleteScopeDocuments } from "@/lib/documents";

export type ProjectResult = { status: number; body: any };
const fail = (status: number, error: string): ProjectResult => ({ status, body: { error } });
const ok = (body: any): ProjectResult => ({ status: 200, body });

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

async function getOwned(projectId: string, userEmail: string) {
    const [project] = await db.select().from(Projects)
        .where(and(eq(Projects.id, projectId), eq(Projects.userEmail, userEmail))).limit(1);
    return project ?? null;
}

const projectAgents = (projectId: string) => db
    .select({ agentId: AgentConfig.agentId, name: AgentConfig.name, description: AgentConfig.description, agentImage: AgentConfig.agentImage })
    .from(ProjectAgents)
    .innerJoin(AgentConfig, eq(AgentConfig.agentId, ProjectAgents.agentId))
    .where(eq(ProjectAgents.projectId, projectId))
    .orderBy(asc(ProjectAgents.addedAt));

export async function listProjects(userEmail: string): Promise<ProjectResult> {
    const projects = await db.select().from(Projects).where(eq(Projects.userEmail, userEmail)).orderBy(desc(Projects.createdAt));
    if (projects.length === 0) return ok({ projects: [] });
    const members = await db
        .select({ projectId: ProjectAgents.projectId, agentId: AgentConfig.agentId, name: AgentConfig.name, agentImage: AgentConfig.agentImage })
        .from(ProjectAgents)
        .innerJoin(AgentConfig, eq(AgentConfig.agentId, ProjectAgents.agentId))
        .where(inArray(ProjectAgents.projectId, projects.map((p) => p.id)));
    return ok({ projects: projects.map((p) => ({ ...p, agents: members.filter((m) => m.projectId === p.id) })) });
}

export async function getProject(projectId: string, userEmail: string): Promise<ProjectResult> {
    const project = await getOwned(projectId, userEmail);
    if (!project) return fail(404, "Project not found");
    return ok({ project: { ...project, agents: await projectAgents(projectId) } });
}

export async function createProject(userEmail: string, payload: any): Promise<ProjectResult> {
    const name = clean(payload?.name, 80);
    if (!name) return fail(400, "Missing project name");
    const id = crypto.randomUUID();
    await db.insert(Projects).values({
        id, userEmail, name,
        description: clean(payload?.description, 1000) || null,
        instructions: clean(payload?.instructions, 8000) || null,
    });
    return getProject(id, userEmail);
}

export async function updateProject(projectId: string, userEmail: string, payload: any): Promise<ProjectResult> {
    const project = await getOwned(projectId, userEmail);
    if (!project) return fail(404, "Project not found");
    const updates: Partial<typeof Projects.$inferInsert> = {};
    if (payload?.name !== undefined) {
        const name = clean(payload.name, 80);
        if (!name) return fail(400, "Invalid project name");
        updates.name = name;
    }
    if (payload?.description !== undefined) updates.description = clean(payload.description, 1000) || null;
    if (payload?.instructions !== undefined) updates.instructions = clean(payload.instructions, 8000) || null;
    if (Object.keys(updates).length > 0) await db.update(Projects).set(updates).where(eq(Projects.id, projectId));
    return getProject(projectId, userEmail);
}

export async function deleteProject(projectId: string, userEmail: string): Promise<ProjectResult> {
    const project = await getOwned(projectId, userEmail);
    if (!project) return fail(404, "Project not found");
    const channels = await db.select({ id: Channels.id }).from(Channels).where(eq(Channels.projectId, projectId));
    await db.delete(Projects).where(eq(Projects.id, projectId)); // cascade : channels du projet, agents invités
    await deleteScopeDocuments({ kind: "project", id: projectId });
    for (const channel of channels) await deleteScopeDocuments({ kind: "channel", id: channel.id });
    return ok({ success: true });
}

/** Remplace la liste des agents invités. Un agent retiré quitte aussi les channels du projet. */
export async function setProjectAgents(projectId: string, userEmail: string, agentIds: unknown): Promise<ProjectResult> {
    const project = await getOwned(projectId, userEmail);
    if (!project) return fail(404, "Project not found");
    if (!Array.isArray(agentIds)) return fail(400, "Invalid agentIds");

    const unique = [...new Set(agentIds.filter((id): id is string => typeof id === "string" && !!id))];
    if (unique.length > 0) {
        const owned = await db.select({ agentId: AgentConfig.agentId }).from(AgentConfig)
            .where(and(inArray(AgentConfig.agentId, unique), eq(AgentConfig.userEmail, userEmail)));
        if (owned.length !== unique.length) return fail(400, "Invalid agentIds");
    }

    const removedChannelIds: string[] = [];
    await db.transaction(async (tx) => {
        await tx.delete(ProjectAgents).where(eq(ProjectAgents.projectId, projectId));
        if (unique.length > 0) await tx.insert(ProjectAgents).values(unique.map((agentId) => ({ projectId, agentId })));

        // Les agents retirés quittent les channels du projet ; un channel resté vide est supprimé.
        const channels = await tx.select({ id: Channels.id, mainAgentId: Channels.mainAgentId }).from(Channels).where(eq(Channels.projectId, projectId));
        for (const channel of channels) {
            const members = await tx.select({ agentId: ChannelAgents.agentId }).from(ChannelAgents).where(eq(ChannelAgents.channelId, channel.id));
            const kept = members.filter((m) => unique.includes(m.agentId));
            if (kept.length === members.length) continue;
            if (kept.length === 0) {
                await tx.delete(Channels).where(eq(Channels.id, channel.id));
                removedChannelIds.push(channel.id);
                continue;
            }
            await tx.delete(ChannelAgents).where(and(eq(ChannelAgents.channelId, channel.id), inArray(ChannelAgents.agentId, members.filter((m) => !unique.includes(m.agentId)).map((m) => m.agentId))));
            if (!kept.some((m) => m.agentId === channel.mainAgentId)) {
                await tx.update(Channels).set({ mainAgentId: kept[0].agentId }).where(eq(Channels.id, channel.id));
            }
        }
    });
    for (const id of removedChannelIds) await deleteScopeDocuments({ kind: "channel", id });
    return getProject(projectId, userEmail);
}
