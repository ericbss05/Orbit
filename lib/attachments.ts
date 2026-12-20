import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Attachments, db } from "@/db";
import {
    MAX_ATTACHMENTS_PER_MESSAGE, MAX_FILE_BYTES, MAX_USER_STORAGE_BYTES, isInlineSafe, kindFromMime, mimeFromName,
    sanitizeFileName, type AttachmentInfo,
} from "@/lib/attachment-types";
import { MAX_TRANSCRIBE_BYTES, transcribeAudio } from "@/lib/transcription";
import { createDownloadUrl, createUploadUrl, deleteObject, getObjectBytes, headObjectSize, putObject } from "@/lib/storage/r2";

type Row = typeof Attachments.$inferSelect;

export const toInfo = (row: Pick<Row, "id" | "name" | "mime" | "size" | "kind">): AttachmentInfo => ({
    id: row.id,
    name: row.name,
    mime: row.mime,
    size: row.size,
    kind: row.kind as AttachmentInfo["kind"],
});

const storageKey = (id: string, name: string) => `attachments/${id}/${name.replace(/[^\w.\-]+/g, "_")}`;

export async function userStorageBytes(userEmail: string) {
    const [row] = await db.select({ total: sql<number>`coalesce(sum(${Attachments.size}), 0)::bigint` })
        .from(Attachments).where(eq(Attachments.userEmail, userEmail));
    return Number(row?.total ?? 0);
}

/* -------------------------------------------------------------------------- */
/*                         Envoi par l'utilisateur (R2)                       */
/* -------------------------------------------------------------------------- */

/** Réserve un fichier et renvoie l'URL présignée où le navigateur doit l'envoyer (PUT). */
export async function createUploadSlot(userEmail: string, input: { name: unknown; mime: unknown; size: unknown }) {
    const name = sanitizeFileName(typeof input.name === "string" ? input.name : "");
    const size = Number(input.size);
    if (!Number.isInteger(size) || size <= 0) return { status: 400, error: "Invalid file size." } as const;
    if (size > MAX_FILE_BYTES) return { status: 413, error: `Files are limited to ${MAX_FILE_BYTES / 1024 / 1024} MB.` } as const;
    if ((await userStorageBytes(userEmail)) + size > MAX_USER_STORAGE_BYTES) {
        return { status: 413, error: "Your file storage quota is full." } as const;
    }

    const declared = typeof input.mime === "string" && input.mime ? input.mime.toLowerCase().slice(0, 200) : "";
    const mime = declared && declared !== "application/octet-stream" ? declared : mimeFromName(name);

    const id = crypto.randomUUID();
    const key = storageKey(id, name);
    const [row] = await db.insert(Attachments).values({
        id, userEmail, source: "user", key, name, mime, size, kind: kindFromMime(mime), status: "pending",
    }).returning();

    return { status: 200, attachment: toInfo(row), uploadUrl: await createUploadUrl(key, mime), contentType: mime } as const;
}

/** Vérifie que le fichier est bien arrivé dans R2 (et pas plus gros que déclaré), puis le valide. */
export async function confirmUpload(userEmail: string, id: string) {
    const [row] = await db.select().from(Attachments)
        .where(and(eq(Attachments.id, id), eq(Attachments.userEmail, userEmail), eq(Attachments.source, "user"))).limit(1);
    if (!row) return { status: 404, error: "File not found." } as const;
    if (row.status === "ready") return { status: 200, attachment: toInfo(row) } as const;

    const actual = await headObjectSize(row.key);
    if (actual === null) return { status: 409, error: "The upload did not reach storage. Please try again." } as const;
    if (actual > MAX_FILE_BYTES || actual > row.size) {
        await deleteObject(row.key).catch(() => undefined);
        await db.delete(Attachments).where(eq(Attachments.id, id));
        return { status: 413, error: "The uploaded file is larger than declared." } as const;
    }

    const [ready] = await db.update(Attachments).set({ status: "ready", size: actual }).where(eq(Attachments.id, id)).returning();
    return { status: 200, attachment: toInfo(ready) } as const;
}

/**
 * Envoi de secours : le fichier passe par le serveur (au lieu du PUT direct navigateur → R2,
 * bloqué par exemple par une règle CORS). Même contrôles de taille que l'envoi direct.
 */
export async function relayUpload(userEmail: string, id: string, bytes: Uint8Array) {
    const [row] = await db.select().from(Attachments)
        .where(and(eq(Attachments.id, id), eq(Attachments.userEmail, userEmail), eq(Attachments.source, "user"), eq(Attachments.status, "pending"))).limit(1);
    if (!row) return { status: 404, error: "File not found." } as const;
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES || bytes.byteLength > row.size) {
        return { status: 413, error: "The file does not match its declared size." } as const;
    }
    await putObject(row.key, bytes, row.mime);
    return { status: 200 } as const;
}

export async function getReadyAttachment(userEmail: string, id: string) {
    const [row] = await db.select().from(Attachments)
        .where(and(eq(Attachments.id, id), eq(Attachments.userEmail, userEmail), eq(Attachments.status, "ready"))).limit(1);
    return row ?? null;
}

export async function signedUrlFor(row: Row, expiresIn = 600) {
    return createDownloadUrl(row.key, { contentType: row.mime, filename: row.name, inline: isInlineSafe(row.mime) }, expiresIn);
}

/** Garde seulement les pièces jointes prêtes et appartenant à l'utilisateur (ids inconnus ignorés). */
export async function resolveAttachmentIds(userEmail: string, raw: unknown): Promise<AttachmentInfo[]> {
    if (!Array.isArray(raw)) return [];
    const ids = [...new Set(raw.map((a) => (typeof a === "string" ? a : (a as { id?: unknown })?.id)).filter((id): id is string => typeof id === "string"))]
        .slice(0, MAX_ATTACHMENTS_PER_MESSAGE);
    if (ids.length === 0) return [];
    const rows = await db.select().from(Attachments)
        .where(and(inArray(Attachments.id, ids), eq(Attachments.userEmail, userEmail), eq(Attachments.status, "ready")));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id)).filter((r): r is Row => Boolean(r)).map(toInfo);
}

/* -------------------------------------------------------------------------- */
/*                         Fichiers produits par l'agent                      */
/* -------------------------------------------------------------------------- */

export async function storeAgentFile(p: { userEmail: string; agentId: string; name: string; mime: string; bytes: Uint8Array }): Promise<AttachmentInfo> {
    if (p.bytes.byteLength === 0) throw new Error("The file is empty.");
    if (p.bytes.byteLength > MAX_FILE_BYTES) throw new Error(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
    if ((await userStorageBytes(p.userEmail)) + p.bytes.byteLength > MAX_USER_STORAGE_BYTES) throw new Error("The user's file storage quota is full.");

    const name = sanitizeFileName(p.name);
    const mime = p.mime && p.mime !== "application/octet-stream" ? p.mime.toLowerCase() : mimeFromName(name);
    const id = crypto.randomUUID();
    const key = storageKey(id, name);

    await putObject(key, p.bytes, mime);
    const [row] = await db.insert(Attachments).values({
        id, userEmail: p.userEmail, agentId: p.agentId, source: "agent", key, name, mime,
        size: p.bytes.byteLength, kind: kindFromMime(mime), status: "ready",
    }).returning();
    return toInfo(row);
}

function isPrivateAddress(address: string) {
    if (address.includes(":")) {
        const a = address.toLowerCase();
        return a === "::1" || a === "::" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80") || a.startsWith("::ffff:127.") || a.startsWith("::ffff:10.") || a.startsWith("::ffff:192.168.") || a.startsWith("::ffff:169.254.");
    }
    const [a, b] = address.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

async function assertPublicHttps(rawUrl: string) {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        throw new Error("Invalid URL.");
    }
    if (url.protocol !== "https:") throw new Error("Only https URLs can be attached.");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
        throw new Error("This address is not allowed.");
    }
    return url;
}

/**
 * Télécharge un fichier distant (ex. image ou vidéo générée par un outil) et le stocke dans R2.
 * Protégé contre le SSRF : https uniquement, adresses privées refusées (revalidées à chaque redirection),
 * taille et durée bornées.
 */
export async function storeAgentFileFromUrl(p: { userEmail: string; agentId: string; url: string; name?: string | null }): Promise<AttachmentInfo> {
    let current = await assertPublicHttps(p.url);
    let response: Response | null = null;

    for (let hop = 0; hop < 4; hop++) {
        response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
        const location = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && location) {
            current = await assertPublicHttps(new URL(location, current).toString());
            continue;
        }
        break;
    }
    if (!response || !response.ok || !response.body) throw new Error(`Download failed (${response?.status ?? "no response"}).`);

    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > MAX_FILE_BYTES) throw new Error(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);

    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = response.body.getReader();
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_FILE_BYTES) {
            await reader.cancel();
            throw new Error(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }

    const fromUrl = decodeURIComponent(current.pathname.split("/").pop() ?? "");
    const name = sanitizeFileName(p.name || fromUrl, "file");
    const headerMime = (response.headers.get("content-type") ?? "").split(";")[0].trim();
    return storeAgentFile({ userEmail: p.userEmail, agentId: p.agentId, name, mime: headerMime || mimeFromName(name), bytes });
}

export const readAttachmentBytes = (row: Row) => getObjectBytes(row.key);

/* -------------------------------------------------------------------------- */
/*                       Pièces jointes → entrée du modèle                    */
/* -------------------------------------------------------------------------- */

const ACTIVE_USER_MESSAGES = 2; // seuls les 2 derniers messages avec fichiers sont envoyés « en entier » au modèle
const MAX_INLINE_TEXT_BYTES = 200 * 1024;
const MAX_INLINE_TEXT_CHARS = 20_000;
const TEXT_EXT = /\.(txt|md|csv|tsv|json|xml|ya?ml|html?|log|js|ts|tsx|jsx|py|rb|go|rs|java|c|cpp|h|sql|sh|css|ini|toml)$/i;

async function transcribe(row: Row): Promise<string | null> {
    if (row.transcript) return row.transcript;
    if (row.size > MAX_TRANSCRIBE_BYTES || !process.env.OPENAI_API_KEY) return null;
    try {
        const text = await transcribeAudio(await getObjectBytes(row.key), row.mime, row.name);
        if (text) await db.update(Attachments).set({ transcript: text }).where(eq(Attachments.id, row.id));
        return text || null;
    } catch (error) {
        console.error("Attachment transcription failed", error);
        return null;
    }
}

async function describeForModel(row: Row, active: boolean): Promise<{ note: string; parts: any[] }> {
    const header = `[Attached ${row.kind}: "${row.name}" (${row.mime}, ${Math.round(row.size / 1024)} KB, attachmentId: ${row.id})]`;
    if (!active) return { note: `${header} (earlier in the conversation, content not re-sent)`, parts: [] };

    if (row.kind === "image") {
        return { note: header, parts: [{ type: "input_image", image: await signedUrlFor(row, 3600), detail: "auto" }] };
    }
    if (row.mime === "application/pdf") {
        return { note: header, parts: [{ type: "input_file", file: { url: await signedUrlFor(row, 3600) }, filename: row.name }] };
    }
    if (row.kind === "audio" || row.kind === "video") {
        const transcript = await transcribe(row);
        return {
            note: transcript
                ? `${header}\nTranscript of the ${row.kind}'s audio:\n"""\n${transcript.slice(0, MAX_INLINE_TEXT_CHARS)}\n"""`
                : `${header}\n(The ${row.kind} content could not be analyzed${row.kind === "video" ? "; only its audio track can be transcribed" : ""}.)`,
            parts: [],
        };
    }
    if ((row.mime.startsWith("text/") || TEXT_EXT.test(row.name) || /json|xml|csv/.test(row.mime)) && row.size <= MAX_INLINE_TEXT_BYTES) {
        try {
            const text = new TextDecoder().decode(await getObjectBytes(row.key)).slice(0, MAX_INLINE_TEXT_CHARS);
            return { note: `${header}\nFile content:\n"""\n${text}\n"""`, parts: [] };
        } catch {
            // retombe sur la note simple
        }
    }
    return { note: `${header}\n(Binary or large file: its content is not shown. Use save_attachment_to_sandbox to work on it in your computer.)`, parts: [] };
}

/**
 * Valide les pièces jointes des messages utilisateur (propriété, état) et prépare, pour le modèle,
 * du texte et des parties image/PDF sur les derniers messages concernés. Les messages d'origine
 * (ceux qui sont sauvegardés) ne sont pas modifiés : seul `modelParts` est ajouté aux copies.
 */
export async function prepareModelMessages<T extends { role?: string; content?: string; attachments?: unknown }>(messages: T[], userEmail: string) {
    const withFiles = messages
        .map((m, index) => ({ m, index }))
        .filter(({ m }) => m?.role === "user" && Array.isArray(m.attachments) && m.attachments.length > 0);
    if (withFiles.length === 0) return messages;

    const activeIndexes = new Set(withFiles.slice(-ACTIVE_USER_MESSAGES).map((x) => x.index));
    const out = [...messages] as (T & { modelParts?: any[] })[];

    for (const { m, index } of withFiles) {
        const infos = await resolveAttachmentIds(userEmail, m.attachments);
        if (infos.length === 0) continue;
        const rows = await db.select().from(Attachments).where(inArray(Attachments.id, infos.map((i) => i.id)));

        const described = await Promise.all(infos.map((i) => rows.find((r) => r.id === i.id)!).map((row) => describeForModel(row, activeIndexes.has(index))));
        const text = [m.content ?? "", ...described.map((d) => d.note)].filter(Boolean).join("\n\n");
        out[index] = {
            ...m,
            attachments: infos,
            modelParts: [{ type: "input_text", text }, ...described.flatMap((d) => d.parts)],
        };
    }
    return out;
}
