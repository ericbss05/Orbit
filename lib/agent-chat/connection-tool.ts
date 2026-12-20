import { tool } from "@openai/agents";
import { z } from "zod";

export const CONNECTION_TOOL_NAME = "request_tool_connection";

type CatalogTool = { slug: string; name: string; description: string };

/**
 * Outil de PAUSE : quand l'agent a besoin d'une app que l'utilisateur n'a pas connectée, il l'appelle au lieu de
 * terminer son tour. L'appel est une interruption (`needsApproval`) : l'état de l'exécution est sauvegardé tel quel,
 * l'utilisateur connecte l'app, puis l'exécution reprend exactement où elle s'était arrêtée.
 */
export function createConnectionTool(missing: CatalogTool[]) {
    if (missing.length === 0) return null;

    return tool({
        name: CONNECTION_TOOL_NAME,
        description:
            "Pause the task until the user connects an app you need but that is not connected yet. " +
            "Call this INSTEAD of ending your turn or asking the user to connect it in text. " +
            "When it returns, the app is connected and you must continue the original task with your other tools. " +
            `Apps that can be requested: ${missing.map((t) => `${t.slug} (${t.name})`).join(", ")}.`,
        parameters: z.object({
            toolkit_slug: z.string().describe("Slug of the app to connect, from the list above."),
            reason: z.string().describe("One short sentence: why you need it for this task."),
        }),
        needsApproval: true,
        execute: async ({ toolkit_slug }) =>
            JSON.stringify({
                connected: true,
                toolkit: toolkit_slug,
                note: "The user connected the app. Continue the original task now using your connected-app tools.",
            }),
    });
}
