import type { ChatEvent } from "@/lib/chat-events";

/** Erreur au format attendu par getErrorDescription (error.response.data.error). */
export class ChatRequestError extends Error {
    response: { status: number; data: { error?: string } };
    constructor(status: number, data: { error?: string }) {
        super(data?.error ?? `Request failed (${status})`);
        this.response = { status, data };
    }
}

/**
 * POST qui lit la réponse en flux NDJSON : appelle `onEvent` pour chaque événement
 * en direct (recherches web…) et retourne le corps du résultat final.
 */
export async function postChatStream<T = any>(
    url: string,
    body: unknown,
    onEvent: (event: ChatEvent) => void,
    signal?: AbortSignal
): Promise<T> {
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify(body),
        signal,
    });

    // Erreurs avant le flux (401, validation…) : JSON classique.
    if (!res.headers.get("content-type")?.includes("application/x-ndjson") || !res.body) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new ChatRequestError(res.status, data);
        return data as T;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let result: { status: number; body: any } | null = null;

    const handleLine = (line: string) => {
        if (!line.trim()) return;
        let parsed: any;
        try {
            parsed = JSON.parse(line);
        } catch {
            return;
        }
        if (parsed.type === "result") result = { status: parsed.status, body: parsed.body };
        else onEvent(parsed as ChatEvent);
    };

    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handleLine);
    }
    handleLine(buffer);

    const final = result as { status: number; body: any } | null;
    if (!final) throw new ChatRequestError(502, { error: "The connection was interrupted before the agent answered." });
    if (final.status !== 200) throw new ChatRequestError(final.status, final.body);
    return final.body as T;
}
