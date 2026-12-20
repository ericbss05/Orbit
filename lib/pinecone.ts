import { Pinecone } from "@pinecone-database/pinecone";
import { EMBEDDING_DIMENSIONS } from "@/lib/memory/embeddings";

/**
 * Index vectoriel des documents (Pinecone). Un namespace par portée (« agent:ID », « channel:ID », « project:ID ») :
 * une requête ne peut donc jamais sortir de la portée demandée. L'index doit être en cosinus, dimension 1536.
 */
export const isPineconeConfigured = () => Boolean(process.env.PINECONE_API_KEY && process.env.PINECONE_INDEX);

let client: Pinecone | null = null;
const index = () => {
    client ??= new Pinecone({ apiKey: process.env.PINECONE_API_KEY! });
    return client.index(process.env.PINECONE_INDEX!);
};
const space = (namespace: string) => index().namespace(namespace);

export type ChunkMatch = { id: string; score: number; documentId: string; name: string; text: string };

export const chunkId = (documentId: string, position: number) => `${documentId}:${position}`;

export async function upsertChunks(namespace: string, records: { id: string; values: number[]; metadata: { documentId: string; name: string; text: string } }[]) {
    for (const r of records) {
        if (r.values.length !== EMBEDDING_DIMENSIONS) throw new Error("Unexpected embedding size");
    }
    for (let i = 0; i < records.length; i += 100) {
        await space(namespace).upsert({ records: records.slice(i, i + 100) });
    }
}

export async function queryChunks(namespace: string, vector: number[], topK: number): Promise<ChunkMatch[]> {
    const res = await space(namespace).query({ vector, topK, includeMetadata: true });
    return (res.matches ?? []).map((m) => ({
        id: m.id,
        score: m.score ?? 0,
        documentId: String(m.metadata?.documentId ?? ""),
        name: String(m.metadata?.name ?? ""),
        text: String(m.metadata?.text ?? ""),
    }));
}

export async function deleteChunks(namespace: string, ids: string[]) {
    for (let i = 0; i < ids.length; i += 1000) await space(namespace).deleteMany({ ids: ids.slice(i, i + 1000) });
}

export async function deleteNamespace(namespace: string) {
    await space(namespace).deleteAll();
}
