import { randomUUID } from "crypto";
import { Agent, run } from "@openai/agents";
import { and, cosineDistance, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { AgentMemories, db } from "@/db";
import { getTokenUsage, recordTokens, tokensUsedBy } from "@/lib/limits";
import { embedTexts, isMemoryConfigured } from "./embeddings";

/** Similarité cosinus minimale pour qu'un souvenir soit jugé pertinent. */
const RECALL_MIN_SIMILARITY = 0.3;
/** Au-delà, un nouveau fait est considéré comme une mise à jour d'un souvenir existant. */
const DUPLICATE_SIMILARITY = 0.9;
const RECALL_LIMIT = 6;
const MAX_MEMORIES_PER_AGENT = 300;
const MAX_FACT_CHARS = 300;

export type Memory = { id: string; content: string; source: string; createdAt: Date; updatedAt: Date; similarity?: number };

const similarityOf = (vector: number[]) => sql<number>`1 - (${cosineDistance(AgentMemories.embedding, vector)})`;

/**
 * Souvenirs de l'agent les plus proches d'une requête. Retourne [] en cas d'erreur : la mémoire
 * ne doit jamais empêcher l'agent de répondre.
 */
export async function recallMemories(p: { agentId: string; userEmail: string; query: string; limit?: number }) {
    const query = p.query.trim();
    if (!isMemoryConfigured() || query.length < 3) return [];

    try {
        const { vectors, tokens } = await embedTexts([query]);
        void recordTokens(p.userEmail, tokens);
        const similarity = similarityOf(vectors[0]);

        const rows = await db
            .select({ id: AgentMemories.id, content: AgentMemories.content, source: AgentMemories.source,
                createdAt: AgentMemories.createdAt, updatedAt: AgentMemories.updatedAt, similarity })
            .from(AgentMemories)
            .where(and(eq(AgentMemories.agentId, p.agentId), eq(AgentMemories.userEmail, p.userEmail)))
            .orderBy(desc(similarity))
            .limit(p.limit ?? RECALL_LIMIT);

        const relevant = rows.filter((r) => Number(r.similarity) >= RECALL_MIN_SIMILARITY);
        if (relevant.length > 0) {
            await db.update(AgentMemories)
                .set({ lastRecalledAt: new Date(), recallCount: sql`${AgentMemories.recallCount} + 1` })
                .where(inArray(AgentMemories.id, relevant.map((r) => r.id)));
        }
        return relevant.map((r) => ({ ...r, similarity: Number(r.similarity) })) as Memory[];
    } catch (error) {
        console.error("Memory recall failed", error);
        return [];
    }
}

/**
 * Enregistre des faits. Un fait quasi identique à un souvenir existant le met à jour (le plus récent gagne)
 * au lieu de créer un doublon. Garde au plus MAX_MEMORIES_PER_AGENT souvenirs (les moins utilisés partent d'abord).
 */
export async function saveMemories(p: { agentId: string; userEmail: string; facts: string[]; source?: "auto" | "user" }) {
    const facts = [...new Set(p.facts.map((f) => f.trim().replace(/\s+/g, " ").slice(0, MAX_FACT_CHARS)).filter((f) => f.length >= 3))];
    if (!isMemoryConfigured() || facts.length === 0) return 0;

    const { vectors, tokens } = await embedTexts(facts);
    await recordTokens(p.userEmail, tokens);

    let saved = 0;
    for (let i = 0; i < facts.length; i++) {
        const similarity = similarityOf(vectors[i]);
        const [nearest] = await db
            .select({ id: AgentMemories.id, similarity })
            .from(AgentMemories)
            .where(and(eq(AgentMemories.agentId, p.agentId), eq(AgentMemories.userEmail, p.userEmail)))
            .orderBy(desc(similarity))
            .limit(1);

        if (nearest && Number(nearest.similarity) >= DUPLICATE_SIMILARITY) {
            await db.update(AgentMemories)
                .set({ content: facts[i], embedding: vectors[i], updatedAt: new Date() })
                .where(eq(AgentMemories.id, nearest.id));
        } else {
            await db.insert(AgentMemories).values({
                id: randomUUID(), agentId: p.agentId, userEmail: p.userEmail, content: facts[i],
                embedding: vectors[i], source: p.source ?? "auto",
            });
        }
        saved++;
    }

    await db.execute(sql`
        delete from ${AgentMemories} where ${AgentMemories.id} in (
            select id from ${AgentMemories}
            where ${AgentMemories.agentId} = ${p.agentId} and ${AgentMemories.userEmail} = ${p.userEmail}
            order by coalesce(${AgentMemories.lastRecalledAt}, ${AgentMemories.updatedAt}) desc
            offset ${MAX_MEMORIES_PER_AGENT}
        )`);
    return saved;
}

export async function listMemories(agentId: string, userEmail: string): Promise<Memory[]> {
    return db
        .select({ id: AgentMemories.id, content: AgentMemories.content, source: AgentMemories.source,
            createdAt: AgentMemories.createdAt, updatedAt: AgentMemories.updatedAt })
        .from(AgentMemories)
        .where(and(eq(AgentMemories.agentId, agentId), eq(AgentMemories.userEmail, userEmail)))
        .orderBy(desc(AgentMemories.updatedAt))
        .limit(MAX_MEMORIES_PER_AGENT);
}

export async function deleteMemory(agentId: string, userEmail: string, id?: string) {
    const scope = and(eq(AgentMemories.agentId, agentId), eq(AgentMemories.userEmail, userEmail));
    const deleted = await db.delete(AgentMemories)
        .where(id ? and(scope, eq(AgentMemories.id, id)) : scope)
        .returning({ id: AgentMemories.id });
    return deleted.length;
}

/* -------------------------------------------------------------------------- */
/*                         Extraction après chaque échange                    */
/* -------------------------------------------------------------------------- */

const extractionSchema = z.object({ facts: z.array(z.string()).max(5) });

const EXTRACTION_INSTRUCTIONS = `You maintain the long-term memory of an AI assistant about its user.
From the exchange below, extract ONLY durable facts worth remembering in future conversations:
- stable personal or professional information the user shared (name, role, company, location, language, family context),
- lasting preferences and working habits (tone, formats, tools, schedules),
- ongoing projects, goals and decisions,
- anything the user explicitly asks you to remember.
Rules:
- Each fact is ONE short, self-contained sentence in the user's language, written in the third person ("The user prefers…").
- Do NOT store: one-off requests or tasks, questions, small talk, the assistant's own output, or information that is only relevant to this conversation.
- NEVER store secrets or sensitive data: passwords, API keys, tokens, card or bank numbers, ID numbers, health or political details — even if asked.
- Skip facts already covered by the known memories listed below. If a known memory is now outdated, output the corrected fact.
- If nothing is worth remembering, return an empty list. Most exchanges should return an empty list.`;

/** Extrait et enregistre les faits durables d'un échange. À exécuter en arrière-plan : ne lève jamais. */
export async function learnFromExchange(p: {
    agentId: string; userEmail: string; userMessage: string; assistantMessage: string; knownMemories: string[];
}) {
    try {
        const userMessage = p.userMessage.trim();
        if (!isMemoryConfigured() || userMessage.length < 12) return;
        if ((await getTokenUsage(p.userEmail)).blocked) return;

        const extractor = new Agent({
            name: "Memory extractor",
            model: process.env.OPENAI_MEMORY_MODEL || process.env.OPENAI_MODEL || "gpt-5.4-mini",
            instructions: EXTRACTION_INSTRUCTIONS,
            outputType: extractionSchema,
        });
        const result = await run(extractor, [
            `Known memories:\n${p.knownMemories.map((m) => `- ${m}`).join("\n") || "(none)"}`,
            `User message:\n${userMessage.slice(0, 2000)}`,
            `Assistant reply:\n${p.assistantMessage.trim().slice(0, 1000) || "(none)"}`,
        ].join("\n\n"), { maxTurns: 2 });
        await recordTokens(p.userEmail, tokensUsedBy(result));

        const parsed = extractionSchema.safeParse(result.finalOutput);
        if (parsed.success && parsed.data.facts.length > 0) {
            await saveMemories({ agentId: p.agentId, userEmail: p.userEmail, facts: parsed.data.facts });
        }
    } catch (error) {
        console.error("Memory extraction failed", error);
    }
}

/** Texte injecté dans les instructions de l'agent. */
export function formatMemoriesForPrompt(memories: string[]) {
    if (memories.length === 0) return "";
    return [
        "LONG-TERM MEMORY (facts remembered from past conversations with this user; may be outdated, the user's latest message always wins):",
        ...memories.map((m) => `- ${m}`),
        "Use them naturally when relevant. Do not mention the memory system unless asked.",
    ].join("\n");
}
