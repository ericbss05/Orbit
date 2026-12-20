/**
 * Transcription audio → texte via l'API OpenAI. Partagée par la dictée vocale du composer
 * et par la lecture des pièces jointes audio/vidéo.
 */
export const MAX_TRANSCRIBE_BYTES = 25 * 1024 * 1024; // limite de l'API

export async function transcribeAudio(bytes: Uint8Array, mime: string, filename: string): Promise<string> {
    if (!process.env.OPENAI_API_KEY) throw new Error("Transcription is not configured.");

    const form = new FormData();
    form.append("file", new Blob([bytes as BlobPart], { type: mime }), filename);
    form.append("model", process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe");

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: form,
        signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`Transcription failed (${res.status})`);
    return (((await res.json()) as { text?: string }).text ?? "").trim();
}
