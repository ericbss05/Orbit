import { and, eq, sql } from "drizzle-orm";
import { ConversationReads, db } from "@/db";

export type ConversationKind = "agent" | "channel";

type LastRow = { id: string; last: string | null };

/** Date du dernier message d'un agent (ou d'un channel) dans chaque conversation de l'utilisateur. */
async function lastAgentMessages(userEmail: string) {
    // Les messages sont dans un tableau jsonb ; on ne lit que la date max, pas les messages.
    const agents = await db.execute(sql`
        select h.agent_id as id, max((m->>'time')::timestamptz)::text as last
        from agent_chat_history h
        cross join lateral jsonb_array_elements(
            case when jsonb_typeof(h.request_messages) = 'array' then h.request_messages else '[]'::jsonb end
        ) m
        where h.user_email = ${userEmail}
          and m->>'role' in ('agent', 'assistant')
          and m->>'time' ~ '^\\d{4}-\\d{2}-\\d{2}T'
        group by h.agent_id`);
    const channels = await db.execute(sql`
        select h.channel_id as id, max((m->>'time')::timestamptz)::text as last
        from channel_chat_history h
        cross join lateral jsonb_array_elements(
            case when jsonb_typeof(h.messages) = 'array' then h.messages else '[]'::jsonb end
        ) m
        where h.user_email = ${userEmail}
          and m->>'role' in ('agent', 'assistant')
          and m->>'time' ~ '^\\d{4}-\\d{2}-\\d{2}T'
        group by h.channel_id`);

    return {
        agent: agents as unknown as LastRow[],
        channel: channels as unknown as LastRow[],
    };
}

/**
 * Conversations qui contiennent un message d'agent plus récent que leur dernière ouverture.
 * La toute première fois, l'existant est marqué comme lu (sinon tout s'afficherait en non lu).
 */
export async function getUnread(userEmail: string): Promise<string[]> {
    const [last, reads] = await Promise.all([
        lastAgentMessages(userEmail),
        db.select().from(ConversationReads).where(eq(ConversationReads.userEmail, userEmail)),
    ]);

    const all = [
        ...last.agent.map((r) => ({ kind: "agent" as const, ...r })),
        ...last.channel.map((r) => ({ kind: "channel" as const, ...r })),
    ];

    if (reads.length === 0) {
        if (all.length > 0) {
            await db.insert(ConversationReads)
                .values(all.map((r) => ({ userEmail, kind: r.kind, targetId: r.id, readAt: new Date() })))
                .onConflictDoNothing();
        }
        return [];
    }

    const readAt = new Map(reads.map((r) => [`${r.kind}:${r.targetId}`, r.readAt.getTime()]));
    return all
        .filter((r) => r.last && new Date(r.last).getTime() > (readAt.get(`${r.kind}:${r.id}`) ?? 0))
        .map((r) => `${r.kind}:${r.id}`);
}

export async function markRead(userEmail: string, kind: ConversationKind, targetId: string) {
    await db.insert(ConversationReads)
        .values({ userEmail, kind, targetId, readAt: new Date() })
        .onConflictDoUpdate({
            target: [ConversationReads.userEmail, ConversationReads.kind, ConversationReads.targetId],
            set: { readAt: new Date() },
        });
}
