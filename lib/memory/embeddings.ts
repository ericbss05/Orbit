/** Embeddings OpenAI (text-embedding-3-small, 1536 dimensions : doit correspondre à la colonne pgvector). */
export const EMBEDDING_DIMENSIONS = 1536;

export function isMemoryConfigured() {
    return Boolean(process.env.OPENAI_API_KEY);
}

export async function embedTexts(texts: string[]): Promise<{ vectors: number[][]; tokens: number }> {
    if (!process.env.OPENAI_API_KEY) throw new Error("Memory is not configured.");
    if (texts.length === 0) return { vectors: [], tokens: 0 };

    const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
            model: "text-embedding-3-small",
            input: texts.map((t) => t.slice(0, 6000)),
            dimensions: EMBEDDING_DIMENSIONS,
        }),
        signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Embedding request failed (${res.status})`);

    const json = (await res.json()) as { data: { index: number; embedding: number[] }[]; usage?: { total_tokens?: number } };
    const vectors = [...json.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
    if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
        throw new Error("Unexpected embedding response");
    }
    return { vectors, tokens: json.usage?.total_tokens ?? 0 };
}
