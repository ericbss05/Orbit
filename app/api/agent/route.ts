import { deleteScopeDocuments } from "@/lib/documents";
import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../auth/[...nextauth]/route";
import { AgentChatHistory, AgentConfig, AgentWorkflows, Channels, db, RoutineExecutions, Routines, Tools } from "@/db";
import { and, desc, eq } from "drizzle-orm";
import { createDefaultChannelForAgent } from "@/lib/channels";

export async function POST(req: NextRequest) {
    const { agentId, name, description, agentImage } = await req.json();
    const session = await getServerSession(authOptions);

    if (!session?.user?.email) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Insert the new agent configuration into the database
    const newAgentConfig = await db.insert(AgentConfig).values({
        agentId: agentId,
        name,
        description,
        agentImage,
        userEmail: session.user.email
    }).returning();

    // Chaque nouvel agent obtient son propre channel (il en est l'agent principal).
    // On peut ensuite créer d'autres channels avec ou sans lui.
    let channelId: string | null = null;
    try {
        channelId = await createDefaultChannelForAgent({ agentId, name }, session.user.email);
    } catch (error) {
        console.error("Failed to create default channel for agent", error);
    }

    return NextResponse.json({ message: "Agent configuration saved successfully", agentConfig: newAgentConfig, channelId });
}

export async function GET(req: NextRequest) {
    const session = await getServerSession(authOptions);

    const { searchParams } = new URL(req.url);
    const agentId = searchParams.get("agentId");


    if (!session?.user?.email) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (agentId) {

        // Fetch the specific agent configuration for the logged-in user
        const agentConfig = await db.select().from(AgentConfig)
            .where(and(eq(AgentConfig.userEmail, session.user.email),
                eq(AgentConfig.agentId, agentId)));

        return NextResponse.json(agentConfig[0]);
    }

    // Fetch all agent configurations for the logged-in user, along with the
    // last message exchanged with each one (agent_chat_history has one row
    // per agent/user pair, so this left join can't create duplicates).
    const agentConfigs = await db.select({
        id: AgentConfig.id,
        agentId: AgentConfig.agentId,
        name: AgentConfig.name,
        description: AgentConfig.description,
        agentImage: AgentConfig.agentImage,
        tools: AgentConfig.tools,
        toolAllowlist: AgentConfig.toolAllowlist,
        parentAgentId: AgentConfig.parentAgentId,
        composioSessionId: AgentConfig.composioSessionId,
        e2bSandboxId: AgentConfig.e2bSandboxId,
        e2bSandboxStatus: AgentConfig.e2bSandboxStatus,
        e2bLastActiveAt: AgentConfig.e2bLastActiveAt,
        e2bPausedAt: AgentConfig.e2bPausedAt,
        createdAt: AgentConfig.createdAt,
        userEmail: AgentConfig.userEmail,
        lastMessage: AgentChatHistory.agentMessage,
        lastMessageTime: AgentChatHistory.updatedAt,
    })
        .from(AgentConfig)
        .leftJoin(
            AgentChatHistory,
            and(
                eq(AgentChatHistory.agentId, AgentConfig.agentId),
                eq(AgentChatHistory.userEmail, session.user.email)
            )
        )
        .where(eq(AgentConfig.userEmail, session.user.email))
        .orderBy(desc(AgentChatHistory.updatedAt), desc(AgentConfig.createdAt));

    return NextResponse.json(agentConfigs);
}

export async function PUT(req: NextRequest) {
    const agentConfig = await req.json();
    const session = await getServerSession(authOptions);

    if (!session?.user?.email) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!agentConfig?.agentId) {
        return NextResponse.json({ error: "Agent ID is required" }, { status: 400 });
    }

    const parseTimestamp = (value: unknown) => {
        if (value === null) return null;
        if (value === undefined) return undefined;
        if (value instanceof Date) return value;
        if (typeof value !== "string") return undefined;

        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? undefined : date;
    }

    const updateValues: Partial<typeof AgentConfig.$inferInsert> = {};
    const setIfDefined = <K extends keyof typeof updateValues>(
        key: K,
        value: typeof updateValues[K] | undefined
    ) => {
        if (value !== undefined) updateValues[key] = value;
    }

    setIfDefined("name", typeof agentConfig.name === "string" ? agentConfig.name : undefined);
    setIfDefined("description", typeof agentConfig.description === "string" ? agentConfig.description : null);
    setIfDefined("agentImage", typeof agentConfig.agentImage === "string" ? agentConfig.agentImage : null);
    setIfDefined("tools", agentConfig.tools ?? undefined);
    if (agentConfig.toolAllowlist === null) {
        updateValues.toolAllowlist = null;
    } else if (Array.isArray(agentConfig.toolAllowlist)) {
        const slugs: string[] = (agentConfig.toolAllowlist as unknown[]).filter((s): s is string => typeof s === "string");
        const catalog = await db.select({ slug: Tools.slug }).from(Tools).where(eq(Tools.isActive, true));
        const known = new Set(catalog.map((t) => t.slug.toLowerCase()));
        updateValues.toolAllowlist = [...new Set(slugs)].filter((s) => known.has(s.toLowerCase()));
    }
    setIfDefined("composioSessionId", typeof agentConfig.composioSessionId === "string" ? agentConfig.composioSessionId : null);
    setIfDefined("e2bSandboxId", typeof agentConfig.e2bSandboxId === "string" ? agentConfig.e2bSandboxId : null);
    setIfDefined("e2bSandboxStatus", typeof agentConfig.e2bSandboxStatus === "string" ? agentConfig.e2bSandboxStatus : null);
    setIfDefined("e2bLastActiveAt", parseTimestamp(agentConfig.e2bLastActiveAt));
    setIfDefined("e2bPausedAt", parseTimestamp(agentConfig.e2bPausedAt));

    //Update the Agent Config record
    const result = await db.update(AgentConfig)
        .set(updateValues).where(and(eq(AgentConfig.userEmail, session.user.email),
            eq(AgentConfig.agentId, agentConfig.agentId)))
        .returning();

    if (!result[0]) {
        return NextResponse.json({ error: "Agent configuration not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Agent configuration updated successfully", agentConfig: result[0] });
}

export async function DELETE(req: NextRequest) {
    const session = await getServerSession(authOptions);

    if (!session?.user?.email) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const agentId = searchParams.get("agentId");

    if (!agentId) {
        return NextResponse.json({ error: "Agent ID is required" }, { status: 400 });
    }

    const [agent] = await db.select({ agentId: AgentConfig.agentId }).from(AgentConfig)
        .where(and(eq(AgentConfig.userEmail, session.user.email), eq(AgentConfig.agentId, agentId)))
        .limit(1);

    if (!agent) {
        return NextResponse.json({ error: "Agent configuration not found" }, { status: 404 });
    }

    // L'agent part avec ses sous-agents (ils n'existent que pour lui).
    const subAgents = await db.select({ agentId: AgentConfig.agentId }).from(AgentConfig)
        .where(and(eq(AgentConfig.userEmail, session.user.email), eq(AgentConfig.parentAgentId, agentId)));
    const ids = [agentId, ...subAgents.map((a) => a.agentId)];

    for (const id of ids) {
        const routines = await db.select({ id: Routines.id }).from(Routines)
            .where(and(eq(Routines.userEmail, session.user.email), eq(Routines.agentId, id)));

        await Promise.all([
            ...routines.map((routine) => db.delete(RoutineExecutions).where(eq(RoutineExecutions.routineId, routine.id))),
            db.delete(AgentChatHistory).where(and(eq(AgentChatHistory.userEmail, session.user.email), eq(AgentChatHistory.agentId, id))),
            db.delete(AgentWorkflows).where(and(eq(AgentWorkflows.userEmail, session.user.email), eq(AgentWorkflows.agentId, id))),
        ]);

        await db.delete(Routines).where(and(eq(Routines.userEmail, session.user.email), eq(Routines.agentId, id)));
        // Un channel dont c'était l'agent principal retombe sur son premier membre.
        await db.update(Channels).set({ mainAgentId: null })
            .where(and(eq(Channels.userEmail, session.user.email), eq(Channels.mainAgentId, id)));
        await db.delete(AgentConfig).where(and(eq(AgentConfig.userEmail, session.user.email), eq(AgentConfig.agentId, id)));
        await deleteScopeDocuments({ kind: "agent", id });
    }

    return NextResponse.json({ message: "Agent deleted successfully" });
}