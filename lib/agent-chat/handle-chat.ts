import { createStoreInMemoryTool, documentToolNote } from "@/lib/document-tools";
import { restrictToReadOnly } from "./approval-policy";
import { resolveComputerOwner } from "@/lib/e2b/vm-desktop";
import { loadKnowledge } from "@/lib/documents";
import { and, eq } from "drizzle-orm";
import { AgentConfig, db, Routines } from "@/db";
import { executeAgentChat } from "@/lib/openai/openai-agent";
import { createWebSearchTool, isWebSearchConfigured } from "@/lib/exa";
import type { ChatEventHandler } from "@/lib/chat-events";
import { createArtifactTools } from "@/lib/artifact-tools";
import { prepareModelMessages } from "@/lib/attachments";
import { isR2Configured } from "@/lib/storage/r2";
import { routineSchema } from "@/lib/openai/agent-response-schema";
import { getAnsweredClarificationIds } from "@/lib/openai/clarification-context";
import { getAgentChatHistory, saveAgentChatHistory } from "@/lib/agent-chat-history";
import { after } from "next/server";
import { formatMemoriesForPrompt, learnFromExchange, recallMemories } from "@/lib/memory";
import { createApprovalResponse } from "./approval";
import { createConnectionTool } from "./connection-tool";
import { buildExplicitConnectionResponse, loadToolContext } from "./connections";
import { finalizeAgentResponse } from "./finalize-response";
import {
    getLatestUserText, isRoutinePlanningConversation, requiresVmDesktopForRequest, runRoutineLanguage,
} from "./patterns";
import { handleRunRoutine } from "./run-routine";
import { handleSlackDestination } from "./slack";

export type ChatResult = { status: number; body: any };
const fail = (status: number, error: string): ChatResult => ({ status, body: { error } });

export async function getOwnedAgent(agentId: string, userEmail: string) {
    const [agent] = await db.select().from(AgentConfig)
        .where(and(eq(AgentConfig.agentId, agentId), eq(AgentConfig.userEmail, userEmail)))
        .limit(1);
    return agent ?? null;
}

async function loadEditingRoutine(routineId: unknown, agentId: string, userEmail: string) {
    if (typeof routineId !== "string" || !routineId) return { routine: null, notFound: false };

    const [saved] = await db.select().from(Routines)
        .where(and(eq(Routines.id, routineId), eq(Routines.agentId, agentId), eq(Routines.userEmail, userEmail)))
        .limit(1);
    if (!saved) return { routine: null, notFound: true };

    return {
        notFound: false,
        routine: routineSchema.parse({
            name: saved.name,
            goal: saved.goal,
            instructions: saved.instructions,
            schedule: saved.schedule,
            tools: saved.tools,
            manualApproval: saved.manualApproval,
        }),
    };
}

export async function getChatHistory(userEmail: string | null | undefined, agentId: string | null): Promise<ChatResult> {
    if (!userEmail) return fail(401, "Unauthorized");
    if (!agentId) return fail(400, "Missing agentId");
    if (!(await getOwnedAgent(agentId, userEmail))) return fail(404, "Agent not found");

    const history = await getAgentChatHistory(agentId, userEmail);
    return {
        status: 200,
        body: {
            history: history
                ? { messages: history.requestMessages, timezone: history.timezone, updatedAt: history.updatedAt }
                : null,
        },
    };
}

/**
 * Exécute un tour de conversation pour un agent, sans rien persister.
 * Partagé par le chat direct (handleChatPost) et les channels.
 */
export async function runAgentTurn(p: {
    agentConfig: NonNullable<Awaited<ReturnType<typeof getOwnedAgent>>>;
    userEmail: string;
    messages: any[];
    timezone: string;
    editingRoutineId?: unknown;
    /** Channel d'origine : y poste le résultat des plans lancés depuis ce tour. */
    channelId?: string | null;
    /** Reçoit en direct les événements (recherches web) du tour. */
    onEvent?: ChatEventHandler;
}): Promise<ChatResult> {
    const { agentConfig, userEmail, messages, timezone: requestTimezone, editingRoutineId } = p;
    const agentId = agentConfig.agentId;
    const latestUserText = getLatestUserText(messages);
    const ok = (response: unknown, toolCards: unknown = []): ChatResult => ({
        status: 200,
        body: { response, toolCards },
    });

    // 1. "Lance la routine X"
    if (runRoutineLanguage.test(latestUserText)) {
        return ok(await handleRunRoutine({ agentId, userEmail, latestUserText }));
    }

    // 2. Routine en cours d'édition
    const { routine: editingRoutine, notFound } = await loadEditingRoutine(editingRoutineId, agentId, userEmail);
    if (notFound) return fail(404, "Routine not found");

    const planningOnly = Boolean(editingRoutine) || isRoutinePlanningConversation(messages);

    // 3. Outils connectés
    const ctx = await loadToolContext(agentConfig, agentId, userEmail);

    // 4. Slack sans destination
    const slackResponse = await handleSlackDestination({ latestUserText, messages, ctx, planningOnly, requestTimezone });
    if (slackResponse) return ok(slackResponse);

    // Capacités réservées aux agents (pas aux sous-agents) : recherche web et plans en arrière-plan.
    const isSubAgent = Boolean(agentConfig.parentAgentId);
    const webSearch = !isSubAgent && isWebSearchConfigured() ? createWebSearchTool(userEmail, p.onEvent && ((e) => p.onEvent!({ ...e, agentId, agentName: agentConfig.name }))) : null;

    // Fichiers : l'agent peut lire les pièces jointes de l'utilisateur et en renvoyer (stockage R2 requis).
    const artifacts = isR2Configured() ? createArtifactTools({ userEmail, agentId, channelId: p.channelId }) : null;
    const modelMessages = await prepareModelMessages(messages, userEmail);

    // Mémoire à long terme : souvenirs de cet agent proches du dernier message.
    const recalled = planningOnly || isRoutinePlanningConversation(messages)
        ? []
        : await recallMemories({ agentId, userEmail, query: latestUserText });

    // Documents de contexte : ceux de l'agent, du channel, et du projet si le channel en fait partie.
    const knowledge = planningOnly
        ? { block: "", tools: [] as any[] }
        : await loadKnowledge({ userEmail, agentId, channelId: p.channelId, query: latestUserText });

    // Ranger un fichier dans la mémoire du channel : création libre (create_file), stockage soumis à l'accord de l'utilisateur.
    const documentTool = planningOnly || !isR2Configured() ? null : createStoreInMemoryTool({ userEmail, agentId, channelId: p.channelId });

    // Outil de pause : demander la connexion d'une app non connectée sans interrompre la tâche.
    const connectionTool = planningOnly
        ? null
        : createConnectionTool(ctx.tools.filter((t) => t.isActive !== false && !ctx.activeAccounts[t.slug.toLowerCase()]?.length));

    // 5. Exécution (connexion explicite ou LLM)
    const explicit = buildExplicitConnectionResponse(latestUserText, ctx);
    const execution: any = explicit
        ? { response: explicit, pendingApproval: null }
        : await executeAgentChat(
            agentConfig.name,
            agentConfig?.description ?? "",
            modelMessages,
            // Préparer une routine : lecture seule (vérifier ses sources) ; aucune écriture, aucun fichier, aucune pause.
            planningOnly
                ? [...restrictToReadOnly(ctx.agentComposioTools), ...(webSearch ? [webSearch.tool] : [])]
                : [...ctx.agentComposioTools, ...(webSearch ? [webSearch.tool] : []), ...(artifacts?.tools ?? []), ...(connectionTool ? [connectionTool] : []), ...knowledge.tools, ...(documentTool ? [documentTool] : [])],
            ctx.tools,
            ctx.connectedToolSlugs,
            requestTimezone,
            planningOnly,
            editingRoutine,
            requiresVmDesktopForRequest(latestUserText) ? { agentId, userEmail, channelId: p.channelId } : null,
            userEmail,
            { webSearch: Boolean(webSearch), planning: !isSubAgent, artifacts: Boolean(artifacts), sandboxFiles: artifacts?.sandbox, memories: recalled.map((m) => m.content), knowledge: [knowledge.block, documentTool ? documentToolNote(Boolean(p.channelId)) : ""].filter(Boolean).join("\n\n"), sharedComputer: Boolean(artifacts?.sandbox) && (await resolveComputerOwner(agentId, userEmail, p.channelId)).kind === "channel" }
        );

    // 6. Approbation en attente
    const agentResponse = execution.pendingApproval
        ? await createApprovalResponse({
            pendingApproval: execution.pendingApproval,
            agentId,
            userEmail,
            timezone: requestTimezone,
            channelId: p.channelId ?? null,
        })
        : execution.response
            ? {
                ...execution.response,
                ...(webSearch ? { webSearch: webSearch.info() } : {}),
                ...(artifacts && artifacts.attachments().length > 0 ? { attachments: artifacts.attachments() } : {}),
            }
            : execution.response;

    if (!agentResponse) return fail(502, "Agent returned no response");

    // 7. Normalisation finale
    const { response, toolCards } = await finalizeAgentResponse({
        agentResponse,
        messages,
        latestUserText,
        ctx,
        editingRoutine,
        requestTimezone,
        answeredClarificationIds: getAnsweredClarificationIds(messages),
        agentId,
        userEmail,
        plan: { allowed: !isSubAgent, channelId: p.channelId ?? null, toolAllowlist: agentConfig.toolAllowlist },
    });

    // Apprentissage en arrière-plan : n'allonge pas la réponse.
    if (!planningOnly && !explicit && typeof (response as any)?.message === "string") {
        const learn = () => learnFromExchange({
            agentId, userEmail, userMessage: latestUserText,
            assistantMessage: (response as any).message, knownMemories: recalled.map((m) => m.content),
        });
        try {
            after(learn);
        } catch {
            void learn(); // hors requête HTTP (ex. tâche Inngest)
        }
    }

    return ok(response, toolCards);
}

export async function handleChatPost(userEmail: string | null | undefined, payload: any, onEvent?: ChatEventHandler): Promise<ChatResult> {
    if (!userEmail) return fail(401, "Unauthorized");

    const { agentId, messages, timezone, editingRoutineId } = payload ?? {};
    if (!agentId || !Array.isArray(messages)) return fail(400, "Missing agentId or messages");

    const agentConfig = await getOwnedAgent(agentId, userEmail);
    if (!agentConfig) return fail(404, "Agent not found");

    const requestTimezone = typeof timezone === "string" && timezone ? timezone : "UTC";

    const result = await runAgentTurn({ agentConfig, userEmail, messages, timezone: requestTimezone, editingRoutineId, onEvent });
    if (result.status !== 200) return result;

    try {
        await saveAgentChatHistory({
            agentId,
            userEmail,
            messages,
            timezone: requestTimezone,
            editingRoutineId: typeof editingRoutineId === "string" ? editingRoutineId : null,
            response: result.body.response,
            toolCards: result.body.toolCards,
        });
    } catch (error) {
        console.error("Failed to save agent chat history", error);
    }
    return result;
}
