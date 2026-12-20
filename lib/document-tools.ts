import { tool } from "@openai/agents";
import { z } from "zod";
import { getReadyAttachment, readAttachmentBytes } from "@/lib/attachments";
import { addDocument, ownsScope, type Scope } from "@/lib/documents";

export const STORE_DOCUMENT_TOOL_NAME = "store_in_memory";

/** Où un agent range un document : la mémoire du channel (groupe) ou, en conversation privée, sa propre mémoire. */
export const documentScopeFor = (p: { agentId: string; channelId?: string | null }): Scope =>
    p.channelId ? { kind: "channel", id: p.channelId } : { kind: "agent", id: p.agentId };

/**
 * Ranger un fichier de la conversation (créé par l'agent ou envoyé par l'utilisateur) dans la mémoire documentaire.
 * Créer ou envoyer un fichier est libre ; le STOCKER exige l'accord de l'utilisateur (`needsApproval`) : la tâche se met
 * en pause, puis reprend une fois autorisée.
 */
export function createStoreInMemoryTool(p: { userEmail: string; agentId: string; channelId?: string | null }) {
    const scope = documentScopeFor(p);

    return tool({
        name: STORE_DOCUMENT_TOOL_NAME,
        description:
            `Store a file of the conversation (by attachmentId: one you created with create_file or one the user sent) in ${p.channelId ? "the shared memory of this channel, where every agent of the channel can read it afterwards" : "your own memory"}. ` +
            "The user must authorize each storage: you will be paused until they answer. " +
            "Only propose it when the user asked to keep the file or it will clearly be needed again.",
        parameters: z.object({
            attachmentId: z.string().describe("The attachmentId of the file to store."),
            fileName: z.string().describe("The file's name, shown to the user in the authorization."),
            purpose: z.string().describe("One short sentence shown to the user: why keep it in memory."),
        }),
        needsApproval: true,
        execute: async ({ attachmentId }) => {
            try {
                // La portée est revérifiée au moment d'écrire (la reprise peut arriver plus tard).
                if (!(await ownsScope(p.userEmail, scope))) return JSON.stringify({ error: "The destination is no longer available." });
                const row = await getReadyAttachment(p.userEmail, attachmentId);
                if (!row) return JSON.stringify({ error: "File not found." });
                const saved = await addDocument(p.userEmail, scope, { name: row.name, mime: row.mime, bytes: await readAttachmentBytes(row) });
                return JSON.stringify({
                    stored: true,
                    documentId: saved.id,
                    name: saved.name,
                    where: p.channelId ? "the channel's shared memory" : "your memory",
                    note: "Tell the user the file is now in memory and where to find it (Documents panel).",
                });
            } catch (error) {
                return JSON.stringify({ error: error instanceof Error ? error.message : "Unable to store the file." });
            }
        },
    });
}

/** Phrase de contexte donnée à l'agent pour qu'il sache comment fonctionnent fichiers et mémoire. */
export const documentToolNote = (inChannel: boolean) =>
    `FILES AND MEMORY: create_file makes a Word/Excel/Markdown/CSV/JSON/HTML/text file and sends it to the user (free). ` +
    `store_in_memory keeps a file in ${inChannel ? "this channel's shared memory (readable by every agent of the channel)" : "your own memory"}; the user approves each storage.`;
