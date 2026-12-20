import { db, Tools } from "@/db";
import { eq } from "drizzle-orm";
import { setAgentToolConnection } from "@/lib/agent-tools";
import { getActiveConnectedAccounts, getOrCreateAgentSession } from "@/lib/composio/service";
import { includesCatalogTool } from "./patterns";
import { applyApprovalRules, excludedChatTools } from "./approval-policy";
import { filterAllowedSlugs, parseToolAllowlist, restrictToolsToAllowlist } from "./tool-allowlist";

export type ToolContext = Awaited<ReturnType<typeof loadToolContext>>;

export { excludedChatTools };

/** Le provider est la source de vérité : on découvre les comptes actifs, on lie à l'agent, on prépare les tools. */
export async function loadToolContext(agentConfig: any, agentId: string, userEmail: string) {
    const tools = await db.select().from(Tools).where(eq(Tools.isActive, true));
    const activeAccounts = await getActiveConnectedAccounts(userEmail, tools.map((t) => t.slug));
    const allowlist = parseToolAllowlist(agentConfig?.toolAllowlist);
    const connectedToolSlugs = filterAllowedSlugs(
        tools.map((t) => t.slug).filter((slug) => Boolean(activeAccounts[slug.toLowerCase()]?.length)),
        allowlist
    );

    await Promise.all(
        connectedToolSlugs.map((slug) => setAgentToolConnection(agentId, userEmail, slug, true))
    );

    let agentComposioTools: any[] = [];
    let agentComposioSession: any = null;
    if (connectedToolSlugs.length > 0) {
        agentComposioSession = await getOrCreateAgentSession(
            { ...agentConfig, tools: connectedToolSlugs },
            userEmail,
            connectedToolSlugs
        );
        agentComposioTools = restrictToolsToAllowlist(applyApprovalRules(await agentComposioSession.tools()), allowlist);
    }

    return { tools, activeAccounts, connectedToolSlugs, agentComposioTools, agentComposioSession };
}

/** Si l'utilisateur dit "connecte Notion", on répond directement sans appeler le LLM. */
export function buildExplicitConnectionResponse(latestUserText: string, ctx: ToolContext) {
    if (!/\b(?:connect|link|authorize)\b/i.test(latestUserText)) return null;

    const mentioned = ctx.tools.filter((t) => includesCatalogTool(latestUserText, t.slug, t.name));
    if (mentioned.length === 0) return null;

    const isConnected = (slug: string) => Boolean(ctx.activeAccounts[slug.toLowerCase()]?.length);
    const allConnected = mentioned.every((t) => isConnected(t.slug));

    return {
        type: allConnected ? ("message" as const) : ("tool_connection" as const),
        intent: "immediate_action" as const,
        message: allConnected
            ? `${mentioned.map((t) => t.name).join(", ")} is already connected and available to this agent.`
            : `Connect ${mentioned.filter((t) => !isConnected(t.slug)).map((t) => t.name).join(", ")} below to give this agent access.`,
        questions: [],
        suggestedTools: mentioned.map((t) => ({
            slug: t.slug,
            name: t.name,
            description: t.description,
            reason: `Connect ${t.name} so this agent can use it on your behalf.`,
            icon: "",
            isConnected: false,
            isEnabled: true,
        })),
        routine: null,
        confirmation: null,
    };
}