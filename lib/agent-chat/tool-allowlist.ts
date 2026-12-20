/** Slugs autorisés pour un agent (null = tous les outils connectés). */
export function parseToolAllowlist(value: unknown): string[] | null {
    if (!Array.isArray(value)) return null;
    return value.filter((slug): slug is string => typeof slug === "string" && slug.length > 0);
}

export function filterAllowedSlugs(slugs: string[], allowlist: string[] | null) {
    if (!allowlist) return slugs;
    const allowed = new Set(allowlist.map((s) => s.toLowerCase()));
    return slugs.filter((slug) => allowed.has(slug.toLowerCase()));
}

/** Les actions Composio sont préfixées par leur toolkit (ex. SLACK_SEND_MESSAGE → slack). */
function isActionAllowed(actionSlug: string, allowed: Set<string>) {
    const action = actionSlug.toLowerCase();
    return [...allowed].some((slug) => action.startsWith(`${slug}_`));
}

/**
 * Applique la liste blanche à l'exécution : un appel COMPOSIO_MULTI_EXECUTE_TOOL
 * qui vise un toolkit non autorisé est refusé, même si l'utilisateur l'a connecté
 * pour un autre agent.
 */
export function restrictToolsToAllowlist(tools: any[], allowlist: string[] | null) {
    if (!allowlist) return tools;
    const allowed = new Set(allowlist.map((s) => s.toLowerCase()));

    return tools.map((tool) => {
        if (tool?.name !== "COMPOSIO_MULTI_EXECUTE_TOOL" || typeof tool.invoke !== "function") return tool;

        return {
            ...tool,
            invoke: async (runContext: unknown, input: string, details?: unknown) => {
                let slugs: string[] = [];
                try {
                    const parsed = JSON.parse(input);
                    slugs = (parsed?.tools ?? []).map((t: { tool_slug?: string }) => t?.tool_slug ?? "");
                } catch {
                    // Entrée illisible : on laisse l'outil la rejeter lui-même.
                }
                const blocked = slugs.filter((slug) => slug && !isActionAllowed(slug, allowed));
                if (blocked.length > 0) {
                    return JSON.stringify({
                        successful: false,
                        error: `This agent is not allowed to use: ${blocked.join(", ")}. Allowed apps: ${[...allowed].join(", ") || "none"}. Tell the user instead of retrying.`,
                    });
                }
                return tool.invoke(runContext, input, details);
            },
        };
    });
}
