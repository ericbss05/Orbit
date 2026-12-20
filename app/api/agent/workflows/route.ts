import { createStoreInMemoryTool } from "@/lib/document-tools";
import { isR2Configured } from "@/lib/storage/r2";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { AgentConfig, AgentWorkflows, db, Tools } from "@/db";
import { getActiveConnectedAccounts, getOrCreateAgentSession } from "@/lib/composio/service";
import { agentResponseSchema } from "@/lib/openai/agent-response-schema";
import { createAgent } from "@/lib/openai/openai-agent";
import { buildAgentInstructions } from "@/lib/openai/prompts";
import { RunState, run } from "@openai/agents";
import { and, eq, isNull } from "drizzle-orm";
import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { inngest } from "@/lib/inngest/client";
import { getTokenUsage, recordTokens, tokenLimitMessage, tokensUsedBy } from "@/lib/limits";
import { createWebSearchTool, isWebSearchConfigured } from "@/lib/exa";
import { applyApprovalRules } from "@/lib/agent-chat/approval-policy";
import { actionPolicy } from "@/lib/tool-actions/catalog";
import { canAlwaysApprove, describePause, pauseResponse } from "@/lib/agent-chat/approval";
import { CONNECTION_TOOL_NAME, createConnectionTool } from "@/lib/agent-chat/connection-tool";
import { filterAllowedSlugs, parseToolAllowlist, restrictToolsToAllowlist } from "@/lib/agent-chat/tool-allowlist";

const decisionSchema = z.object({
  workflowId: z.string().min(1),
  approved: z.boolean(),
  // « Toujours oui » : valable uniquement pour la mission en cours (cette chaîne d'approbations).
  always: z.boolean().optional(),
});

const storedWorkflowSchema = z.object({
  snapshot: z.string(),
  timezone: z.string().default("UTC"),
  actions: z.array(
    z.object({
      tool: z.string(),
      summary: z.string(),
      level: z.number().nullable().default(null),
      label: z.string().nullable().default(null),
    })
  ),
  // Actions de niveau 2 déjà acceptées « pour toute la mission ».
  grants: z.array(z.string()).default([]),
  // « connection » : l'exécution attend que ces outils soient connectés avant de reprendre.
  kind: z.string().optional(),
  connectSlugs: z.array(z.string()).default([]),
  // Conversation de groupe d'origine (pour la création de fichiers).
  channelId: z.string().nullable().default(null),
});

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const workflowId = req.nextUrl.searchParams.get("workflowId");
  if (!workflowId) {
    return NextResponse.json({ error: "Missing workflowId" }, { status: 400 });
  }

  const [workflow] = await db
    .select({ decision: AgentWorkflows.decision, status: AgentWorkflows.status, state: AgentWorkflows.state })
    .from(AgentWorkflows)
    .where(
      and(
        eq(AgentWorkflows.id, workflowId),
        eq(AgentWorkflows.userEmail, session.user.email)
      )
    )
    .limit(1);

  if (!workflow) {
    return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
  }

  return NextResponse.json({
    decision: workflow.decision ?? null,
    status: workflow.status,
    // Équipe créée après approbation : permet de rouvrir le channel après rechargement.
    result: (workflow.state as { result?: unknown } | null)?.result ?? null,
  });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsedDecision = decisionSchema.safeParse(await req.json());
  if (!parsedDecision.success) {
    return NextResponse.json({ error: "Invalid workflow decision" }, { status: 400 });
  }

  const { workflowId, approved, always } = parsedDecision.data;

  // Récupération initiale du workflow
  const [workflow] = await db
    .select()
    .from(AgentWorkflows)
    .where(
      and(
        eq(AgentWorkflows.id, workflowId),
        eq(AgentWorkflows.userEmail, session.user.email),
        eq(AgentWorkflows.status, "pending_approval")
      )
    )
    .limit(1);

  if (!workflow) {
    return NextResponse.json(
      { error: "This approval request is no longer pending" },
      { status: 409 }
    );
  }

  // Les propositions d'équipe s'approuvent via /api/agent/team (pas de run à reprendre).
  if ((workflow.state as { kind?: string } | null)?.kind === "team_proposal" && approved) {
    return NextResponse.json({ error: "Use /api/agent/team to approve a team proposal" }, { status: 400 });
  }

  // Routine en pause : la reprise se fait dans la fonction Inngest qui attend cette décision.
  if ((workflow.state as { kind?: string } | null)?.kind === "routine_execution") {
    const routineState = storedWorkflowSchema.parse(workflow.state);
    const grants = new Set(routineState.grants.map((slug) => slug.toUpperCase()));
    if (approved && always && canAlwaysApprove(routineState.actions.map((a) => ({ level: actionPolicy(a.tool)?.level ?? null })))) {
      routineState.actions.forEach((a) => grants.add(a.tool.toUpperCase()));
    }

    const [decided] = await db
      .update(AgentWorkflows)
      .set({ decision: approved ? "approved" : "rejected", status: approved ? "approved" : "rejected", updatedAt: new Date() })
      .where(and(eq(AgentWorkflows.id, workflow.id), eq(AgentWorkflows.userEmail, session.user.email), isNull(AgentWorkflows.decision)))
      .returning({ id: AgentWorkflows.id });
    if (!decided) return NextResponse.json({ error: "This action was already decided" }, { status: 409 });

    try {
      await inngest.send({
        name: "routine/approval.decided",
        data: { workflowId: workflow.id, approved, grants: [...grants] },
      });
    } catch (error) {
      console.error("Unable to notify the paused routine", error);
      await db
        .update(AgentWorkflows)
        .set({ decision: null, status: "pending_approval", updatedAt: new Date() })
        .where(eq(AgentWorkflows.id, workflow.id));
      return NextResponse.json({ error: "Unable to send your decision. Please try again." }, { status: 502 });
    }
    return NextResponse.json({ ok: true, response: null, toolCards: [] });
  }

  // Traitement du refus
  if (!approved) {
    const [rejected] = await db
      .update(AgentWorkflows)
      .set({
        decision: "rejected",
        status: "rejected",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(AgentWorkflows.id, workflow.id),
          eq(AgentWorkflows.userEmail, session.user.email),
          isNull(AgentWorkflows.decision)
        )
      )
      .returning({ id: AgentWorkflows.id });

    if (!rejected) {
      return NextResponse.json({ error: "This action was already decided" }, { status: 409 });
    }

    return NextResponse.json({
      response: agentResponseSchema.parse({
        type: "message",
        intent: "immediate_action",
        message: "Cancelled. Nothing was sent or changed.",
        questions: [],
        suggestedTools: [],
        routine: null,
        confirmation: null,
      }),
      toolCards: [],
    });
  }

  // Traitement de l'approbation (verrouillage atomique)
  const stateData = storedWorkflowSchema.parse(workflow.state);

  // Vérifié avant le verrouillage : si la limite est atteinte, l'action reste en attente d'approbation
  // et pourra être confirmée plus tard.
  const budget = await getTokenUsage(session.user.email);
  if (budget.blocked) {
    return NextResponse.json({ error: tokenLimitMessage(budget, stateData.timezone) }, { status: 429 });
  }

  // Pause « connexion » : on ne reprend que lorsque tous les outils demandés sont réellement connectés.
  if (stateData.kind === "connection" && stateData.connectSlugs.length > 0) {
    const accounts = await getActiveConnectedAccounts(session.user.email, stateData.connectSlugs);
    const missing = stateData.connectSlugs.filter((slug) => !accounts[slug.toLowerCase()]?.length);
    if (missing.length > 0) {
      return NextResponse.json(
        { error: `Pas encore connecté : ${missing.join(", ")}. La tâche reste en pause.` },
        { status: 412 }
      );
    }
  }

  // Le serveur recalcule les niveaux : « toujours oui » n'est accepté que pour des actions de niveau 2.
  const grants = new Set(stateData.grants.map((slug) => slug.toUpperCase()));
  if (always && canAlwaysApprove(stateData.actions.map((a) => ({ level: actionPolicy(a.tool)?.level ?? null })))) {
    stateData.actions.forEach((a) => grants.add(a.tool.toUpperCase()));
  }

  const [claimed] = await db
    .update(AgentWorkflows)
    .set({
      decision: "approved",
      status: "executing",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(AgentWorkflows.id, workflow.id),
        eq(AgentWorkflows.userEmail, session.user.email),
        isNull(AgentWorkflows.decision)
      )
    )
    .returning({ id: AgentWorkflows.id });

  if (!claimed) {
    return NextResponse.json({ error: "This action was already decided" }, { status: 409 });
  }

  try {
    const [[agentConfig], catalog] = await Promise.all([
      db
        .select()
        .from(AgentConfig)
        .where(
          and(
            eq(AgentConfig.agentId, workflow.agentId),
            eq(AgentConfig.userEmail, session.user.email)
          )
        )
        .limit(1),
      db.select().from(Tools).where(eq(Tools.isActive, true)),
    ]);

    if (!agentConfig) throw new Error("Agent not found");

    const activeAccounts = await getActiveConnectedAccounts(
      session.user.email,
      catalog.map((tool) => tool.slug)
    );
    const allowlist = parseToolAllowlist(agentConfig.toolAllowlist);
    const connectedSlugs = filterAllowedSlugs(
      catalog
        .map((tool) => tool.slug)
        .filter((slug) => Boolean(activeAccounts[slug.toLowerCase()]?.length)),
      allowlist
    );

    const composioSession = await getOrCreateAgentSession(
      { ...agentConfig, tools: connectedSlugs },
      session.user.email,
      connectedSlugs
    );

    const webSearch = !agentConfig.parentAgentId && isWebSearchConfigured() ? createWebSearchTool(session.user.email) : null;
    const composioTools = restrictToolsToAllowlist(applyApprovalRules(await composioSession.tools(), grants), allowlist);
    // Le tool de pause doit exister pour que l'appel interrompu puisse reprendre (même si l'app est maintenant connectée).
    const connectionTool = createConnectionTool(catalog);
    // Idem pour le stockage en mémoire : l'appel interrompu doit pouvoir s'exécuter à la reprise.
    const documentTool = isR2Configured() ? createStoreInMemoryTool({ userEmail: session.user.email, agentId: workflow.agentId, channelId: stateData.channelId }) : null;
    const tools = [...composioTools, ...(webSearch ? [webSearch.tool] : []), ...(connectionTool ? [connectionTool] : []), ...(documentTool ? [documentTool] : [])];
    const instructions = buildAgentInstructions(
      agentConfig.name,
      agentConfig.description ?? "",
      catalog,
      connectedSlugs,
      stateData.timezone,
      false,
      null,
      false,
      { webSearch: Boolean(webSearch) }
    );

    const agent = createAgent(agentConfig.name, instructions, tools);
    const state = await RunState.fromString(agent, stateData.snapshot);
    const interruptions = state.getInterruptions();

    if (interruptions.length === 0) throw new Error("Approval state is no longer resumable");
    // Pause « connexion » : on n'approuve que les demandes de connexion ; toute autre action en attente
    // reste soumise à sa propre autorisation.
    const resumable = stateData.kind === "connection"
      ? interruptions.filter((interruption) => interruption.name === CONNECTION_TOOL_NAME)
      : interruptions;
    resumable.forEach((interruption) => state.approve(interruption));

    // L'état repris embarque l'usage de l'exécution précédente, déjà comptée : on ne compte que le delta.
    const tokensBefore = tokensUsedBy({ state });
    const result = await run(agent, state, { maxTurns: 10 });
    await recordTokens(session.user.email, tokensUsedBy(result) - tokensBefore);

    if (result.interruptions.length > 0) {
      // Nouvelle pause (autre action à approuver, autre outil à connecter) : même workflow, nouvel état.
      const pause = await describePause(
        result.interruptions.map((i) => ({ tool: i.name ?? "External action", arguments: i.arguments ?? "{}" })),
        [...grants]
      );
      await db
        .update(AgentWorkflows)
        .set({
          status: "pending_approval",
          decision: null, // On réinitialise la décision pour la nouvelle étape
          state: {
            snapshot: result.state.toString(), timezone: stateData.timezone, actions: pause.actions,
            grants: pause.grants, kind: pause.kind, connectSlugs: pause.connectSlugs, channelId: stateData.channelId,
          },
          updatedAt: new Date(),
        })
        .where(eq(AgentWorkflows.id, workflow.id));

      return NextResponse.json({ response: pauseResponse(workflow.id, pause), toolCards: [] });
    }

    const response = agentResponseSchema.parse({
      ...(result.finalOutput as object),
      webSearch: webSearch?.info() ?? null,
    });
    await db
      .update(AgentWorkflows)
      .set({ status: "completed", updatedAt: new Date() })
      .where(eq(AgentWorkflows.id, workflow.id));

    return NextResponse.json({ response, toolCards: [] });
  } catch (error) {
    await db
      .update(AgentWorkflows)
      .set({ status: "failed", updatedAt: new Date() })
      .where(eq(AgentWorkflows.id, workflow.id));

    console.error("Unable to resume approved workflow", error);
    return NextResponse.json({ error: "Unable to execute the approved action" }, { status: 502 });
  }
}