import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
    AgentConfig, AgentWorkflows, ChannelAgents, ChannelChatHistory, Channels, db, ProjectAgents, Projects, Routines,
} from "@/db";
import { Agent, run } from "@openai/agents";
import type { ChatEventHandler } from "@/lib/chat-events";
import { z } from "zod";
import { currentAbortSignal } from "@/lib/chat-stream";
import { getOwnedAgent, runAgentTurn, type ChatResult } from "@/lib/agent-chat/handle-chat";
import { recordTokens, tokensUsedBy } from "@/lib/limits";
import { killDesktopSandbox } from "@/lib/e2b/vm-desktop";
import { deleteScopeDocuments } from "@/lib/documents";
import { resolveAttachmentIds } from "@/lib/attachments";
import type { AttachmentInfo } from "@/lib/attachment-types";

const fail = (status: number, error: string): ChatResult => ({ status, body: { error } });
const ok = (body: any): ChatResult => ({ status: 200, body });

const MAX_NAME_LENGTH = 80;
const HISTORY_TTL = "3 days"; // même durée de rétention que le chat direct

type StoredMessage = {
    id: string;
    role: "user" | "agent";
    content: string;
    time: string;
    agentId?: string;
    agentName?: string;
    agentImage?: string | null;
    response?: any;
    toolCards?: unknown;
    attachments?: AttachmentInfo[];
    [key: string]: unknown;
};

export type ChannelAgent = {
    agentId: string;
    name: string;
    description: string | null;
    agentImage: string | null;
    toolAllowlist?: unknown;
};

/* -------------------------------------------------------------------------- */
/*                                   Lookups                                  */
/* -------------------------------------------------------------------------- */

async function getOwnedChannel(channelId: string, userEmail: string) {
    const [channel] = await db.select().from(Channels)
        .where(and(eq(Channels.id, channelId), eq(Channels.userEmail, userEmail)))
        .limit(1);
    return channel ?? null;
}

async function getChannelAgents(channelId: string): Promise<(ChannelAgent & { position: number })[]> {
    return db
        .select({
            agentId: AgentConfig.agentId,
            name: AgentConfig.name,
            description: AgentConfig.description,
            agentImage: AgentConfig.agentImage,
            toolAllowlist: AgentConfig.toolAllowlist,
            position: ChannelAgents.position,
        })
        .from(ChannelAgents)
        .innerJoin(AgentConfig, eq(AgentConfig.agentId, ChannelAgents.agentId))
        .where(eq(ChannelAgents.channelId, channelId))
        .orderBy(asc(ChannelAgents.position), asc(ChannelAgents.addedAt));
}

/** Ne garde que les agents appartenant à l'utilisateur (dédupliqués, ordre conservé). */
async function resolveOwnedAgentIds(agentIds: unknown, userEmail: string) {
    if (!Array.isArray(agentIds)) return null;
    const unique = [...new Set(agentIds.filter((id): id is string => typeof id === "string" && !!id))];
    if (unique.length === 0) return [];
    const owned = await db.select({ agentId: AgentConfig.agentId }).from(AgentConfig)
        .where(and(inArray(AgentConfig.agentId, unique), eq(AgentConfig.userEmail, userEmail)));
    const ownedSet = new Set(owned.map((a) => a.agentId));
    return unique.every((id) => ownedSet.has(id)) ? unique : null;
}

function cleanName(value: unknown) {
    return typeof value === "string" ? value.trim().slice(0, MAX_NAME_LENGTH) : "";
}

/* -------------------------------------------------------------------------- */
/*                                    CRUD                                    */
/* -------------------------------------------------------------------------- */

/** Sans `projectId` : les channels hors projet (ceux des projets restent dans leur page). */
export async function listChannels(userEmail: string, projectId?: string | null): Promise<ChatResult> {
    const channels = await db.select().from(Channels)
        .where(and(eq(Channels.userEmail, userEmail), projectId ? eq(Channels.projectId, projectId) : isNull(Channels.projectId)))
        .orderBy(desc(Channels.createdAt));
    if (channels.length === 0) return ok({ channels: [] });

    const ids = channels.map((c) => c.id);
    const members = await db
        .select({
            channelId: ChannelAgents.channelId,
            agentId: AgentConfig.agentId,
            name: AgentConfig.name,
            agentImage: AgentConfig.agentImage,
        })
        .from(ChannelAgents)
        .innerJoin(AgentConfig, eq(AgentConfig.agentId, ChannelAgents.agentId))
        .where(inArray(ChannelAgents.channelId, ids))
        .orderBy(asc(ChannelAgents.position));

    const histories = await db
        .select({ channelId: ChannelChatHistory.channelId, messages: ChannelChatHistory.messages, updatedAt: ChannelChatHistory.updatedAt })
        .from(ChannelChatHistory)
        .where(inArray(ChannelChatHistory.channelId, ids));
    const historyById = new Map(histories.map((h) => [h.channelId, h]));

    return ok({
        channels: channels.map((channel) => {
            const history = historyById.get(channel.id);
            const last = Array.isArray(history?.messages)
                ? (history!.messages as StoredMessage[]).at(-1)
                : undefined;
            return {
                ...channel,
                agents: members.filter((m) => m.channelId === channel.id),
                lastMessage: last?.content ?? null,
                lastMessageTime: last?.time ?? null,
            };
        }),
    });
}

export async function getChannel(channelId: string, userEmail: string): Promise<ChatResult> {
    const channel = await getOwnedChannel(channelId, userEmail);
    if (!channel) return fail(404, "Channel not found");
    const agents = await getChannelAgents(channelId);
    return ok({ channel: { ...channel, mainAgentId: resolveMainAgentId(agents, channel.mainAgentId), agents } });
}

/** L'agent principal doit être membre ; à défaut, c'est le premier du channel. */
function resolveMainAgentId(agents: { agentId: string }[], mainAgentId: string | null | undefined) {
    return agents.find((a) => a.agentId === mainAgentId)?.agentId ?? agents[0]?.agentId ?? null;
}

export async function createChannel(userEmail: string, payload: any): Promise<ChatResult> {
    const name = cleanName(payload?.name);
    if (!name) return fail(400, "Missing channel name");

    const agentIds = await resolveOwnedAgentIds(payload?.agentIds ?? [], userEmail);
    if (!agentIds) return fail(400, "Invalid agentIds");
    if (agentIds.length === 0) return fail(400, "A channel needs at least one agent");

    // Channel de projet : le projet doit être à l'utilisateur et n'accepte que ses agents invités.
    let projectId: string | null = null;
    if (typeof payload?.projectId === "string" && payload.projectId) {
        const [project] = await db.select({ id: Projects.id }).from(Projects)
            .where(and(eq(Projects.id, payload.projectId), eq(Projects.userEmail, userEmail))).limit(1);
        if (!project) return fail(404, "Project not found");
        // Un agent qui rejoint un channel du projet rejoint le projet (et accède donc à ses documents, dans ces channels).
        await db.insert(ProjectAgents).values(agentIds.map((agentId) => ({ projectId: project.id, agentId }))).onConflictDoNothing();
        projectId = project.id;
    }

    const id = crypto.randomUUID();
    await db.insert(Channels).values({
        id,
        userEmail,
        projectId,
        name,
        description: typeof payload?.description === "string" ? payload.description.trim() || null : null,
        mainAgentId: resolveMainAgentId(agentIds.map((agentId) => ({ agentId })), payload?.mainAgentId),
    });
    await db.insert(ChannelAgents).values(agentIds.map((agentId, position) => ({ channelId: id, agentId, position })));

    return getChannel(id, userEmail);
}

/** Renomme le channel et/ou remplace la liste de ses agents. */
export async function updateChannel(channelId: string, userEmail: string, payload: any): Promise<ChatResult> {
    const channel = await getOwnedChannel(channelId, userEmail);
    if (!channel) return fail(404, "Channel not found");

    const updates: { name?: string; description?: string | null; mainAgentId?: string | null } = {};
    if (payload?.name !== undefined) {
        const name = cleanName(payload.name);
        if (!name) return fail(400, "Invalid channel name");
        updates.name = name;
    }
    if (payload?.description !== undefined) {
        updates.description = typeof payload.description === "string" ? payload.description.trim() || null : null;
    }

    if (payload?.agentIds !== undefined) {
        const agentIds = await resolveOwnedAgentIds(payload.agentIds, userEmail);
        if (!agentIds) return fail(400, "Invalid agentIds");
        if (agentIds.length === 0) return fail(400, "A channel needs at least one agent");
        if (channel.projectId) {
            await db.insert(ProjectAgents).values(agentIds.map((agentId) => ({ projectId: channel.projectId!, agentId }))).onConflictDoNothing();
        }

        updates.mainAgentId = resolveMainAgentId(
            agentIds.map((id) => ({ agentId: id })),
            payload.mainAgentId !== undefined ? payload.mainAgentId : channel.mainAgentId,
        );

        await db.transaction(async (tx) => {
            await tx.delete(ChannelAgents).where(eq(ChannelAgents.channelId, channelId));
            await tx.insert(ChannelAgents).values(agentIds.map((agentId, position) => ({ channelId, agentId, position })));
        });
    }

    if (payload?.agentIds === undefined && payload?.mainAgentId !== undefined) {
        const members = await getChannelAgents(channelId);
        if (!members.some((m) => m.agentId === payload.mainAgentId)) return fail(400, "Main agent must be a channel member");
        updates.mainAgentId = payload.mainAgentId;
    }

    if (Object.keys(updates).length > 0) {
        await db.update(Channels).set(updates).where(eq(Channels.id, channelId));
    }
    return getChannel(channelId, userEmail);
}

export async function deleteChannel(channelId: string, userEmail: string): Promise<ChatResult> {
    const channel = await getOwnedChannel(channelId, userEmail);
    if (!channel) return fail(404, "Channel not found");
    if (channel.e2bSandboxId) await killDesktopSandbox(channel.e2bSandboxId);
    await db.delete(Channels).where(eq(Channels.id, channelId)); // cascade : membres + historique
    await deleteScopeDocuments({ kind: "channel", id: channelId });
    return ok({ success: true });
}

/** Channel créé automatiquement avec un nouvel agent (il en est l'agent principal). */
export async function createDefaultChannelForAgent(agent: { agentId: string; name: string }, userEmail: string) {
    const id = crypto.randomUUID();
    await db.insert(Channels).values({ id, userEmail, name: agent.name, mainAgentId: agent.agentId });
    await db.insert(ChannelAgents).values({ channelId: id, agentId: agent.agentId, position: 0 });
    return id;
}

/** Channels dans lesquels un agent est présent (utile pour l'UI de l'agent). */
export async function listChannelsOfAgent(agentId: string, userEmail: string) {
    return db
        .select({ id: Channels.id, name: Channels.name })
        .from(ChannelAgents)
        .innerJoin(Channels, eq(Channels.id, ChannelAgents.channelId))
        .where(and(eq(ChannelAgents.agentId, agentId), eq(Channels.userEmail, userEmail)));
}

/* -------------------------------------------------------------------------- */
/*                                   History                                  */
/* -------------------------------------------------------------------------- */

async function purgeExpiredChannelHistories() {
    await db.delete(ChannelChatHistory).where(
        sql`${ChannelChatHistory.updatedAt} < now() - ${sql.raw(`interval '${HISTORY_TTL}'`)}`
    );
}

async function loadMessages(channelId: string): Promise<{ messages: StoredMessage[]; timezone: string | null }> {
    await purgeExpiredChannelHistories();
    const [row] = await db.select().from(ChannelChatHistory)
        .where(eq(ChannelChatHistory.channelId, channelId)).limit(1);
    const raw = Array.isArray(row?.messages) ? (row!.messages as StoredMessage[]) : [];
    return {
        messages: raw.map((m) => (m?.id ? m : { ...m, id: crypto.randomUUID() })),
        timezone: row?.timezone ?? null,
    };
}

async function saveMessages(channelId: string, userEmail: string, messages: StoredMessage[], timezone: string | null) {
    const values = { userEmail, timezone, messages, updatedAt: new Date() };
    await db.insert(ChannelChatHistory)
        .values({ id: crypto.randomUUID(), channelId, ...values })
        .onConflictDoUpdate({ target: [ChannelChatHistory.channelId], set: values });
}

export async function getChannelHistory(channelId: string, userEmail: string): Promise<ChatResult> {
    const channel = await getOwnedChannel(channelId, userEmail);
    if (!channel) return fail(404, "Channel not found");
    const { messages, timezone } = await loadMessages(channelId);
    return ok({ history: messages.length > 0 ? { messages, timezone } : null });
}

/**
 * Supprime le message utilisateur ciblé et tout ce qui suit, et annule les
 * approbations en attente des agents du channel.
 */
export async function truncateChannelHistory(channelId: string, userEmail: string, messageId: string): Promise<ChatResult> {
    const channel = await getOwnedChannel(channelId, userEmail);
    if (!channel) return fail(404, "Channel not found");

    const { messages, timezone } = await loadMessages(channelId);
    const index = messages.findIndex((m) => m.id === messageId);
    if (index < 0) return fail(404, "Message not found");
    if (messages[index].role !== "user") return fail(400, "Only user messages can be edited");

    const kept = messages.slice(0, index);
    await saveMessages(channelId, userEmail, kept, timezone);

    const members = await getChannelAgents(channelId);
    if (members.length > 0) {
        await db.update(AgentWorkflows).set({ status: "cancelled" }).where(and(
            inArray(AgentWorkflows.agentId, members.map((m) => m.agentId)),
            eq(AgentWorkflows.userEmail, userEmail),
            eq(AgentWorkflows.status, "pending_approval"),
        ));
    }

    return ok({
        messages: kept,
        timezone,
        removedCount: messages.length - index,
        editedContent: messages[index].content,
    });
}

/* -------------------------------------------------------------------------- */
/*                                   Routing                                  */
/* -------------------------------------------------------------------------- */

/**
 * Désignation explicite, avec ou sans « @ » : le nom de l'agent apparaît comme
 * mot entier dans le message. Les noms les plus longs passent en premier et
 * sont masqués, pour que « Ana Lee » ne déclenche pas aussi « Ana ».
 * `@all` / `@everyone` désigne tous les agents. Retourne [] si personne n'est désigné.
 */
export function findExplicitResponders<T extends { agentId: string; name: string }>(text: string, members: T[]): T[] {
    let rest = text.toLowerCase();
    if (/(^|\s)@(all|everyone)(?![\p{L}\p{N}_])/u.test(rest)) return members;

    const found = new Set<string>();
    for (const member of [...members].sort((a, b) => b.name.length - a.name.length)) {
        const name = member.name.trim().toLowerCase();
        if (!name) continue;
        const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])@?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "u");
        const match = pattern.exec(rest);
        if (!match) continue;
        found.add(member.agentId);
        rest = rest.slice(0, match.index) + " ".repeat(match[0].length) + rest.slice(match.index + match[0].length);
    }
    return members.filter((m) => found.has(m.agentId));
}

const routerSchema = z.object({ agentId: z.string(), reason: z.string() });

/**
 * Sans désignation explicite : l'agent principal répond, sauf si un autre agent
 * est clairement plus qualifié d'après sa description (son « prompt système »)
 * ou s'il vient de poser une question à l'utilisateur.
 */
async function chooseResponder<T extends ChannelAgent>(
    text: string,
    members: T[],
    mainAgentId: string,
    history: StoredMessage[],
    userEmail: string,
): Promise<T> {
    const main = members.find((m) => m.agentId === mainAgentId) ?? members[0];
    if (members.length === 1) return main;

    try {
        const roster = members.map((m) => ({
            agentId: m.agentId,
            name: m.name,
            isMain: m.agentId === main.agentId,
            expertise: m.description?.trim().slice(0, 700) || "(no description)",
            tools: Array.isArray(m.toolAllowlist) ? m.toolAllowlist : "all connected tools",
        }));
        const recent = history.slice(-6).map((m) =>
            `${m.role === "user" ? "User" : (m.agentName ?? "Agent")}: ${String(m.content).slice(0, 400)}`
        );

        const router = new Agent({
            name: "Channel router",
            model: process.env.OPENAI_MODEL || "gpt-5.4-mini",
            outputType: routerSchema,
            instructions: [
                "You route a user's message in a multi-agent chat channel to exactly one agent.",
                "The MAIN agent is the default. Pick another agent only if its expertise clearly matches the request better than the main agent's,",
                "or if that agent just asked the user a question and the message answers it.",
                "When unsure, pick the main agent. Answer with the agentId of one agent in the roster.",
                `Roster: ${JSON.stringify(roster)}`,
            ].join("\n"),
        });
        const result = await run(router, `Recent messages:\n${recent.join("\n") || "(none)"}\n\nNew user message:\n${text}`);
        await recordTokens(userEmail, tokensUsedBy(result));
        const choice = result.finalOutput as z.infer<typeof routerSchema> | undefined;
        return members.find((m) => m.agentId === choice?.agentId) ?? main;
    } catch (error) {
        console.error("Channel routing failed, using the main agent", error);
        return main;
    }
}

/**
 * Vue de la conversation du point de vue d'un agent : ses propres messages
 * restent des messages "agent", ceux des autres agents sont présentés comme
 * du contexte préfixé par leur nom.
 */
function buildAgentView(messages: StoredMessage[], agentId: string, members: ChannelAgent[]) {
    const nameOf = new Map(members.map((m) => [m.agentId, m.name]));
    return messages
        .filter((m) => m.content || m.response || m.attachments?.length)
        .map((m) => {
            if (m.role === "user" || m.agentId === agentId) return m;
            const author = m.agentName ?? nameOf.get(m.agentId ?? "") ?? "Another agent";
            const { response: _response, toolCards: _toolCards, editingRoutineId: _routine, ...rest } = m;
            return { ...rest, role: "user" as const, content: `[${author} said in this channel]: ${m.content}` };
        });
}

/* -------------------------------------------------------------------------- */
/*                                    Chat                                    */
/* -------------------------------------------------------------------------- */

export async function handleChannelPost(userEmail: string, channelId: string, payload: any, onEvent?: ChatEventHandler): Promise<ChatResult> {
    const channel = await getOwnedChannel(channelId, userEmail);
    if (!channel) return fail(404, "Channel not found");

    const content = typeof payload?.content === "string" ? payload.content.trim() : "";
    const attachments = await resolveAttachmentIds(userEmail, payload?.attachments);
    if (!content && attachments.length === 0) return fail(400, "Missing content");

    const members = await getChannelAgents(channelId);
    if (members.length === 0) return fail(400, "This channel has no agents");

    const timezone = typeof payload?.timezone === "string" && payload.timezone ? payload.timezone : "UTC";
    const { messages: history } = await loadMessages(channelId);

    const userMessage: StoredMessage = {
        id: typeof payload?.messageId === "string" && payload.messageId ? payload.messageId : crypto.randomUUID(),
        role: "user",
        content,
        ...(attachments.length > 0 ? { attachments } : {}),
        time: new Date().toISOString(),
    };

    const transcript: StoredMessage[] = [...history, userMessage];
    const replies: StoredMessage[] = [];
    const errors: string[] = [];

    // Les agents répondent à tour de rôle et voient les réponses précédentes.
    const mainAgentId = resolveMainAgentId(members, channel.mainAgentId)!;
    // Modifier une routine du groupe : c'est l'agent qui l'exécute qui répond (il connaît ses outils).
    const editingRoutineId = typeof payload?.editingRoutineId === "string" && payload.editingRoutineId ? payload.editingRoutineId : null;
    let editingMember: ChannelAgent | undefined;
    if (editingRoutineId) {
        const [saved] = await db.select({ agentId: Routines.agentId }).from(Routines)
            .where(and(eq(Routines.id, editingRoutineId), eq(Routines.channelId, channelId), eq(Routines.userEmail, userEmail))).limit(1);
        editingMember = members.find((m) => m.agentId === saved?.agentId);
        if (!editingMember) return fail(404, "Routine not found");
    }
    const explicit = findExplicitResponders(content, members);
    const responders = editingMember ? [editingMember] : explicit.length > 0
        ? explicit
        : [await chooseResponder(content, members, mainAgentId, history, userEmail)];

    for (const member of responders) {
        if (currentAbortSignal()?.aborted) break;
        onEvent?.({ type: "agent_started", agentId: member.agentId, agentName: member.name });
        const agentConfig = await getOwnedAgent(member.agentId, userEmail);
        if (!agentConfig) {
            errors.push(`${member.name}: agent not found`);
            continue;
        }

        let result: ChatResult;
        try {
            result = await runAgentTurn({
                agentConfig,
                userEmail,
                messages: buildAgentView(transcript, member.agentId, members),
                timezone,
                channelId,
                editingRoutineId,
                onEvent,
            });
        } catch (error) {
            console.error(`Channel agent ${member.agentId} failed`, error);
            result = fail(500, "Agent failed to respond");
        }

        if (result.status !== 200) {
            errors.push(`${member.name}: ${result.body?.error ?? "error"}`);
            continue;
        }

        const reply: StoredMessage = {
            id: crypto.randomUUID(),
            role: "agent",
            content: result.body.response?.message ?? "",
            response: result.body.response,
            toolCards: result.body.toolCards ?? [],
            attachments: result.body.response?.attachments ?? [],
            ...(editingRoutineId ? { editingRoutineId } : {}),
            agentId: member.agentId,
            agentName: member.name,
            agentImage: member.agentImage,
            time: new Date().toISOString(),
        };
        replies.push(reply);
        transcript.push(reply);
    }

    // Aucun agent n'a répondu : on ne sauvegarde rien, le client restaure sa saisie.
    if (replies.length === 0) return fail(502, errors[0] ?? "No agent responded");

    try {
        await saveMessages(channelId, userEmail, transcript, timezone);
    } catch (error) {
        console.error("Failed to save channel history", error);
    }

    return ok({ messages: replies, errors });
}

/** Poste un message d'agent dans un channel hors d'un tour de conversation (ex. résultat d'un plan). */
export async function appendChannelAgentMessage(p: {
    channelId: string;
    userEmail: string;
    agent: { agentId: string; name: string; agentImage?: string | null };
    content: string;
    response: unknown;
    attachments?: AttachmentInfo[];
}) {
    const channel = await getOwnedChannel(p.channelId, p.userEmail);
    if (!channel) return false;
    const { messages, timezone } = await loadMessages(p.channelId);
    messages.push({
        id: crypto.randomUUID(),
        role: "agent",
        content: p.content,
        response: p.response,
        toolCards: [],
        attachments: p.attachments ?? [],
        agentId: p.agent.agentId,
        agentName: p.agent.name,
        agentImage: p.agent.agentImage ?? null,
        time: new Date().toISOString(),
    });
    await saveMessages(p.channelId, p.userEmail, messages, timezone);
    return true;
}
