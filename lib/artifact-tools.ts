import { tool } from "@openai/agents";
import { z } from "zod";
import { type AttachmentInfo } from "@/lib/attachment-types";
import { getReadyAttachment, readAttachmentBytes, signedUrlFor, storeAgentFile, storeAgentFileFromUrl } from "@/lib/attachments";
import { getOrCreateDesktopSandbox, isE2BConfigured } from "@/lib/e2b/vm-desktop";
import { sanitizeFileName, mimeFromName } from "@/lib/attachment-types";
import { buildFile, WRITABLE_EXTENSIONS } from "@/lib/document-files";

/** Un tour (ou une étape de plan) ne peut pas envoyer plus de fichiers que ça. */
export const MAX_AGENT_FILES_PER_RUN = 6;

const SANDBOX_UPLOAD_DIR = "/home/user/uploads";

const errorResult = (error: unknown) =>
    JSON.stringify({ error: error instanceof Error ? error.message : "The file operation failed." });

/**
 * Outils fichiers d'un agent : envoyer un fichier à l'utilisateur (depuis une URL ou depuis son
 * ordinateur sandboxé), retrouver l'URL d'une pièce jointe, et copier une pièce jointe dans le sandbox.
 * Les fichiers produits sont collectés pour être joints à la réponse.
 */
export function createArtifactTools(p: { userEmail: string; agentId: string; channelId?: string | null }) {
    const produced: AttachmentInfo[] = [];
    const sandbox = isE2BConfigured();

    const register = (info: AttachmentInfo) => {
        produced.push(info);
        return JSON.stringify({ ok: true, attachmentId: info.id, name: info.name, kind: info.kind, note: "The file is now attached to your reply." });
    };
    const limitReached = () =>
        produced.length >= MAX_AGENT_FILES_PER_RUN
            ? JSON.stringify({ error: `You can send at most ${MAX_AGENT_FILES_PER_RUN} files per reply.` })
            : null;

    const attachFromUrl = tool({
        name: "attach_file_from_url",
        description:
            "Download a file from a public https URL (e.g. an image or video returned by a generation tool, a document link) " +
            "and attach it to your reply so the user receives it in the chat. Give a clear file name with its extension.",
        parameters: z.object({
            url: z.string().describe("Direct https URL of the file."),
            name: z.string().nullable().describe("File name with extension, e.g. 'poster.png'."),
        }),
        execute: async ({ url, name }) => {
            const blocked = limitReached();
            if (blocked) return blocked;
            try {
                return register(await storeAgentFileFromUrl({ userEmail: p.userEmail, agentId: p.agentId, url, name }));
            } catch (error) {
                console.error("attach_file_from_url failed", error);
                return errorResult(error);
            }
        },
    });

    const attachmentUrl = tool({
        name: "get_attachment_url",
        description:
            "Get a temporary (1 hour) https URL for a file in the conversation, by its attachmentId. " +
            "Use it when another tool needs the file's URL (e.g. to edit or animate an image the user sent).",
        parameters: z.object({ attachmentId: z.string() }),
        execute: async ({ attachmentId }) => {
            const row = await getReadyAttachment(p.userEmail, attachmentId);
            if (!row) return JSON.stringify({ error: "File not found." });
            return JSON.stringify({ name: row.name, mime: row.mime, url: await signedUrlFor(row, 3600) });
        },
    });

    // Créer un fichier (Word, Excel, Markdown…) et le joindre à la réponse. Aucune autorisation : il n'est pas rangé en mémoire.
    const createFile = tool({
        name: "create_file",
        description:
            `Create a file (${WRITABLE_EXTENSIONS.map((e) => "." + e).join(", ")}) and attach it to your reply so the user receives it in the chat. ` +
            "It is NOT stored in the shared memory: to keep it there, call store_in_memory afterwards with the returned attachmentId. " +
            "For .docx, write the content in simple Markdown (# headings, - lists, **bold**, | tables |) in `text`. " +
            "For .xlsx, pass `sheets` (first row = headers; a cell starting with = is a formula) and leave `text` null. " +
            "For every other type, pass the full content in `text` and leave `sheets` null.",
        parameters: z.object({
            fileName: z.string().describe("File name with its extension, e.g. 'Compte rendu.docx'."),
            text: z.string().nullable().describe("Content for .md/.txt/.csv/.json/.html/.docx; null for .xlsx."),
            sheets: z.array(z.object({ name: z.string(), rows: z.array(z.array(z.string())) })).nullable()
                .describe("Worksheets for .xlsx; null otherwise."),
        }),
        execute: async ({ fileName, text, sheets }) => {
            const blocked = limitReached();
            if (blocked) return blocked;
            try {
                const file = await buildFile({ fileName, text, sheets });
                return register(await storeAgentFile({ userEmail: p.userEmail, agentId: p.agentId, ...file }));
            } catch (error) {
                console.error("create_file failed", error);
                return errorResult(error);
            }
        },
    });

    const tools: any[] = [attachFromUrl, attachmentUrl, createFile];

    if (sandbox) {
        tools.push(
            tool({
                name: "save_attachment_to_sandbox",
                description:
                    "Copy a file from the conversation (by attachmentId) into your own sandboxed computer so you can open or process it there. " +
                    `Saved under ${SANDBOX_UPLOAD_DIR}/ unless you give a path.`,
                parameters: z.object({
                    attachmentId: z.string(),
                    path: z.string().nullable().describe("Absolute destination path in the sandbox, optional."),
                }),
                execute: async ({ attachmentId, path }) => {
                    try {
                        const row = await getReadyAttachment(p.userEmail, attachmentId);
                        if (!row) return JSON.stringify({ error: "File not found." });
                        const target = path?.startsWith("/") ? path : `${SANDBOX_UPLOAD_DIR}/${sanitizeFileName(row.name)}`;
                        const desktop = await getOrCreateDesktopSandbox(p.agentId, p.userEmail, p.channelId);
                        const bytes = await readAttachmentBytes(row);
                        await desktop.files.write(target, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
                        return JSON.stringify({ ok: true, savedTo: target });
                    } catch (error) {
                        console.error("save_attachment_to_sandbox failed", error);
                        return errorResult(error);
                    }
                },
            }),
            tool({
                name: "attach_file_from_sandbox",
                description: "Send a file that exists in your sandboxed computer (absolute path) to the user, attached to your reply.",
                parameters: z.object({ path: z.string().describe("Absolute path of the file in the sandbox.") }),
                execute: async ({ path }) => {
                    const blocked = limitReached();
                    if (blocked) return blocked;
                    try {
                        if (!path.startsWith("/")) return JSON.stringify({ error: "Use an absolute path." });
                        const desktop = await getOrCreateDesktopSandbox(p.agentId, p.userEmail, p.channelId);
                        const bytes = await desktop.files.read(path, { format: "bytes" });
                        const name = sanitizeFileName(path.split("/").pop() ?? "file");
                        return register(await storeAgentFile({ userEmail: p.userEmail, agentId: p.agentId, name, mime: mimeFromName(name), bytes }));
                    } catch (error) {
                        console.error("attach_file_from_sandbox failed", error);
                        return errorResult(error);
                    }
                },
            })
        );
    }

    return { tools, sandbox, attachments: () => [...produced] };
}
