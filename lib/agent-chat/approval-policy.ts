import { actionPolicy, type ApprovalLevel } from "@/lib/tool-actions/catalog";

export const excludedChatTools = new Set([
    "COMPOSIO_MANAGE_CONNECTIONS",
    "COMPOSIO_WAIT_FOR_CONNECTIONS",
    "COMPOSIO_REMOTE_BASH_TOOL",
    "COMPOSIO_REMOTE_WORKBENCH",
]);

// Ancienne règle, gardée pour les outils dont les actions ne sont pas encore classées par niveau.
const readOnlyAction = /(?:^|_)(?:GET|LIST|FETCH|SEARCH|FIND|READ|RETRIEVE|LOOKUP|QUERY|CHECK|VIEW)(?:_|$)/i;
const mutatingAction = /(?:^|_)(?:SEND|POST|CREATE|DELETE|REMOVE|UPDATE|EDIT|WRITE|REPLY|INVITE|PUBLISH|UPLOAD|MOVE|ARCHIVE|CANCEL)(?:_|$)/i;

export type ActionApproval = {
    slug: string;
    /** Niveau 1/2/3 pour un outil classé, null pour les autres (ancienne règle). */
    level: ApprovalLevel | null;
    label: string | null;
};

export function approvalInfoFor(slug: string): ActionApproval {
    const policy = actionPolicy(slug);
    return { slug, level: policy?.level ?? null, label: policy?.label ?? null };
}

/** Contexte d'exécution : `chat` (l'utilisateur est là) ou `routine` (sans personne ; validation manuelle optionnelle du niveau 2). */
export type ApprovalContext = { mode: "chat" } | { mode: "routine"; manualApproval: boolean };

/**
 * Cette action demande-t-elle une autorisation ? `missionGrants` = actions de niveau 2 pour lesquelles
 * l'utilisateur a répondu « toujours oui » (jamais valable pour le niveau 3).
 * En routine : niveau 1 libre, niveau 2 selon le choix de l'utilisateur, niveau 3 toujours validé ; les outils
 * non classés restent sans validation (comme avant).
 */
export function actionNeedsApproval(slug: string, missionGrants: ReadonlySet<string>, context: ApprovalContext = { mode: "chat" }) {
    const policy = actionPolicy(slug);
    if (!policy) return context.mode === "chat" && (mutatingAction.test(slug) || !readOnlyAction.test(slug));
    if (policy.level === 1) return false;
    if (policy.level === 2) {
        if (context.mode === "routine" && !context.manualApproval) return false;
        return !missionGrants.has(slug.toUpperCase());
    }
    return true;
}

/** Retire les outils exclus du chat et pose `needsApproval` selon les niveaux (et les « toujours oui »). */
export function applyApprovalRules(
    sessionTools: any[],
    missionGrants: ReadonlySet<string> = new Set(),
    context: ApprovalContext = { mode: "chat" }
) {
    return sessionTools
        // En routine, on garde l'outillage tel qu'il était (seules les validations s'ajoutent).
        .filter((tool: { name?: string }) => context.mode === "routine" || !excludedChatTools.has(tool.name ?? ""))
        .map((tool: { name?: string }) => {
            const toolName = tool.name ?? "";
            if (toolName === "COMPOSIO_MULTI_EXECUTE_TOOL") {
                return {
                    ...tool,
                    needsApproval: async (_ctx: unknown, args: { tools?: Array<{ tool_slug?: string }> }) =>
                        (args.tools ?? []).some(({ tool_slug = "" }) => actionNeedsApproval(tool_slug, missionGrants, context)),
                };
            }
            return actionNeedsApproval(toolName, missionGrants, context) ? { ...tool, needsApproval: true } : tool;
        });
}

/** Lecture seule : niveau 1 pour un outil classé, sinon une action de lecture sans verbe d'écriture. */
export function isReadOnlyAction(slug: string) {
    const policy = actionPolicy(slug);
    if (policy) return policy.level === 1;
    return readOnlyAction.test(slug) && !mutatingAction.test(slug);
}

const PLANNING_BLOCKED = JSON.stringify({
    successful: false,
    error:
        "Blocked: you are only planning a routine, so write actions are not executed now. " +
        "Do not retry it. That action will run when the routine runs: describe it in the routine instead.",
});

/**
 * Outils d'un agent qui PRÉPARE une routine : il peut lire (une page Notion, un site, une feuille…) pour vérifier ses
 * sources avant de proposer la routine, mais aucune action d'écriture ne s'exécute. Le blocage est fait à l'appel,
 * sans demande d'autorisation (rien n'est à autoriser tant que la routine n'existe pas).
 */
export function restrictToReadOnly(sessionTools: any[]) {
    return sessionTools
        .filter((tool: { name?: string }) => !excludedChatTools.has(tool.name ?? ""))
        // Un outil qui est directement une action d'écriture n'est pas proposé.
        .filter((tool: { name?: string }) => (tool.name ?? "").startsWith("COMPOSIO_") || isReadOnlyAction(tool.name ?? ""))
        .map((tool: any) => {
            const base = { ...tool, needsApproval: false };
            if (tool.name !== "COMPOSIO_MULTI_EXECUTE_TOOL") return base;
            return {
                ...base,
                invoke: async (runContext: unknown, input: string, details?: unknown) => {
                    let slugs: string[] = [];
                    try {
                        slugs = ((JSON.parse(input)?.tools ?? []) as Array<{ tool_slug?: string }>).map((t) => t.tool_slug ?? "");
                    } catch {
                        return PLANNING_BLOCKED;
                    }
                    if (slugs.some((slug) => !isReadOnlyAction(slug))) return PLANNING_BLOCKED;
                    return tool.invoke(runContext, input, details);
                },
            };
        });
}
