// Types et helpers partagés client/serveur (aucun import serveur ici).
export type AttachmentKind = "image" | "audio" | "video" | "document" | "other";

export type AttachmentInfo = {
    id: string;
    name: string;
    mime: string;
    size: number;
    kind: AttachmentKind;
};

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 Mo par fichier
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;
export const MAX_USER_STORAGE_BYTES = 2 * 1024 * 1024 * 1024; // 2 Go par utilisateur

export function kindFromMime(mime: string): AttachmentKind {
    const m = mime.toLowerCase();
    if (m.startsWith("image/")) return "image";
    if (m.startsWith("audio/")) return "audio";
    if (m.startsWith("video/")) return "video";
    if (m === "application/pdf" || m.startsWith("text/") || /word|excel|sheet|powerpoint|presentation|opendocument|json|xml|csv|rtf|markdown/.test(m)) {
        return "document";
    }
    return "other";
}

/** Peut-on l'afficher directement dans le navigateur ? (SVG exclu : il peut contenir des scripts.) */
export function isInlineSafe(mime: string) {
    const m = mime.toLowerCase();
    if (m === "image/svg+xml") return false;
    return m.startsWith("image/") || m.startsWith("audio/") || m.startsWith("video/") || m === "application/pdf";
}

export function formatBytes(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const EXTENSION_MIME: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska",
    mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac",
    pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json",
    zip: "application/zip", doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function mimeFromName(name: string, fallback = "application/octet-stream") {
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    return EXTENSION_MIME[ext] ?? fallback;
}

/** Nom de fichier sûr (pas de chemin, longueur bornée). */
export function sanitizeFileName(name: string, fallback = "file") {
    const base = name.split(/[\\/]/).pop() ?? "";
    // eslint-disable-next-line no-control-regex
    const cleaned = base.replace(/[\x00-\x1f<>:"|?*]/g, "").trim().slice(0, 120);
    return cleaned || fallback;
}
