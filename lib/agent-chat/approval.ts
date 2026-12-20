import { AgentWorkflows, db, Tools } from "@/db";
import { eq } from "drizzle-orm";
import { CONNECTION_TOOL_NAME } from "./connection-tool";
import { agentResponseSchema } from "@/lib/openai/agent-response-schema";
import { approvalInfoFor } from "./approval-policy";
import { STORE_DOCUMENT_TOOL_NAME } from "@/lib/document-tools";

export type ApprovalAction = { tool: string; summary: string; level: number | null; label: string | null };

export function summarizeApprovalActions(actions: Array<{ tool: string; arguments: string }>): ApprovalAction[] {
    const withLevel = (tool: string, summary: string): ApprovalAction => {
        const info = approvalInfoFor(tool);
        return { tool, summary, level: info.level, label: info.label };
    };
    return actions.flatMap((action) => {
        try {
            const parsed = JSON.parse(action.arguments);
            // Stockage d'un fichier en mémoire : on montre le nom et l'usage.
            if (action.tool === STORE_DOCUMENT_TOOL_NAME) {
                return [{
                    tool: action.tool,
                    label: `Ranger « ${String(parsed?.fileName ?? "ce fichier")} » dans la mémoire`,
                    summary: String(parsed?.purpose ?? "Conserver ce fichier pour les prochaines conversations."),
                    level: null,
                }];
            }
            if (Array.isArray(parsed?.tools)) {
                return parsed.tools.map((item: { tool_slug?: string; arguments?: unknown }) =>
                    withLevel(item.tool_slug ?? action.tool, JSON.stringify(item.arguments ?? {}))
                );
            }
        } catch {
            // On ne divulgue pas l'état non parsé.
        }
        return [withLevel(action.tool, "Exécuter cette action externe.")];
    });
}

/** « Toujours oui » n'est proposé que si toutes les actions en attente sont de niveau 2. */
export function canAlwaysApprove(actions: Array<{ level: number | null }>) {
    return actions.length > 0 && actions.every((a) => a.level === 2);
}

type Interruption = { tool: string; arguments: string };

/** Description d'une pause : approbation d'actions, ou connexion d'outils (prioritaire : l'exécution ne peut pas avancer sans). */
export async function describePause(interruptions: Interruption[], grants: string[] = []) {
    const connectionCalls = interruptions.filter((i) => i.tool === CONNECTION_TOOL_NAME);

    if (connectionCalls.length > 0) {
        const requested = connectionCalls.flatMap((call) => {
            try {
                const parsed = JSON.parse(call.arguments);
                return typeof parsed?.toolkit_slug === "string" ? [{ slug: parsed.toolkit_slug as string, reason: String(parsed.reason ?? "") }] : [];
            } catch {
                return [];
            }
        });
        const catalog = await db.select().from(Tools).where(eq(Tools.isActive, true));
        const connectTools = requested.flatMap(({ slug, reason }) => {
            const tool = catalog.find((t) => t.slug.toLowerCase() === slug.toLowerCase());
            return tool
                ? [{
                    slug: tool.slug, name: tool.name, description: tool.description, icon: tool.icon,
                    reason: reason || `Connect ${tool.name} so this agent can use it on your behalf.`,
                    isConnected: false, isEnabled: tool.isActive !== false,
                }]
                : [];
        });
        const actions: ApprovalAction[] = connectTools.map((t) => ({
            tool: CONNECTION_TOOL_NAME, summary: t.reason, level: null, label: `Connecter ${t.name}`,
        }));
        return {
            kind: "connection" as const,
            actions,
            connectTools,
            connectSlugs: connectTools.map((t) => t.slug),
            grants,
            confirmation: {
                title: "Connexion requise",
                description: "La tâche est en pause. Elle reprend toute seule dès que le compte est connecté.",
                actions,
                canAlwaysApprove: false,
                kind: "connection" as const,
                connectTools,
            },
        };
    }

    const actions = summarizeApprovalActions(interruptions);
    return {
        kind: "approval" as const,
        actions,
        connectTools: [],
        connectSlugs: [] as string[],
        grants,
        confirmation: {
            title: "Confirmer l'action externe",
            description: "La tâche est en pause. Aucune donnée n'a encore été envoyée et aucune modification n'a été effectuée.",
            actions,
            canAlwaysApprove: canAlwaysApprove(actions),
            kind: "approval" as const,
            connectTools: [],
        },
    };
}

/** Réponse « confirmation » pour une pause décrite par describePause. */
export function pauseResponse(workflowId: string, pause: Awaited<ReturnType<typeof describePause>>) {
    return agentResponseSchema.parse({
        type: "confirmation",
        intent: "immediate_action",
        message: pause.kind === "connection"
            ? "Je mets la tâche en pause : connectez l'outil ci-dessous et je reprends automatiquement."
            : "Vérifiez cette action avant que je l'exécute.",
        questions: [],
        suggestedTools: [],
        routine: null,
        confirmation: { workflowId, ...pause.confirmation },
    });
}

/** Persiste le workflow en pause (état de l'exécution inclus) et renvoie la réponse "confirmation". */
export async function createApprovalResponse(params: {
    pendingApproval: { state: unknown; actions: Interruption[] };
    agentId: string;
    userEmail: string;
    timezone: string;
    /** Conversation de groupe : nécessaire pour reprendre (la création de fichier cible la mémoire du channel). */
    channelId?: string | null;
}) {
    const { pendingApproval, agentId, userEmail, timezone, channelId } = params;
    const workflowId = crypto.randomUUID();
    const pause = await describePause(pendingApproval.actions);

    await db.insert(AgentWorkflows).values({
        id: workflowId,
        agentId,
        userEmail,
        status: "pending_approval",
        state: {
            snapshot: pendingApproval.state, actions: pause.actions, timezone, grants: [],
            kind: pause.kind, connectSlugs: pause.connectSlugs, channelId: channelId ?? null,
        },
    });

    return pauseResponse(workflowId, pause);
}
