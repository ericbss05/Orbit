import { and, eq, sql } from "drizzle-orm";
import { db, TokenWindows, UsageCounters } from "@/db";

const DAILY_ROUTINE_LIMIT = 10;
const DAILY_SEARCH_LIMIT = 20; // recherches web (Exa) par jour
const DAILY_PLAN_LIMIT = 10; // plans complexes lancés par jour

type Counter = "routines" | "searches" | "plans";

const LIMITS: Record<Counter, number> = {
    routines: DAILY_ROUTINE_LIMIT,
    searches: DAILY_SEARCH_LIMIT,
    plans: DAILY_PLAN_LIMIT,
};

export type LimitResult = {
    allowed: boolean;
    used: number;
    limit: number;
    remaining: number;
};

// Le jour est calculé en UTC, comme avant.
function getTodayKey() {
    return new Date().toISOString().slice(0, 10);
}

function toResult(counter: Counter, used: number, allowed: boolean): LimitResult {
    const limit = LIMITS[counter];
    return { allowed, used, limit, remaining: Math.max(0, limit - used) };
}

async function readUsage(userId: string, counter: Counter): Promise<LimitResult> {
    const [row] = await db
        .select({ used: UsageCounters[counter] })
        .from(UsageCounters)
        .where(and(eq(UsageCounters.userEmail, userId), eq(UsageCounters.day, getTodayKey())))
        .limit(1);
    const used = row?.used ?? 0;
    return toResult(counter, used, used < LIMITS[counter]);
}

/**
 * Incrémente le compteur seulement s'il est sous la limite, en une seule requête
 * SQL atomique : deux requêtes simultanées ne peuvent pas dépasser le quota.
 */
async function consume(userId: string, counter: Counter): Promise<LimitResult> {
    const column = UsageCounters[counter];
    const limit = LIMITS[counter];

    const [row] = await db
        .insert(UsageCounters)
        .values({ userEmail: userId, day: getTodayKey(), [counter]: 1 })
        .onConflictDoUpdate({
            target: [UsageCounters.userEmail, UsageCounters.day],
            set: { [counter]: sql`${column} + 1`, updatedAt: new Date() },
            setWhere: sql`${column} < ${limit}`,
        })
        .returning({ used: column });

    // Aucune ligne retournée : la limite était déjà atteinte.
    if (!row) return readUsage(userId, counter).then((r) => ({ ...r, allowed: false }));
    return toResult(counter, row.used, true);
}

export const checkAndConsumeRoutineLimit = (userId: string) => consume(userId, "routines");
export const checkAndConsumeSearchLimit = (userId: string) => consume(userId, "searches");
export const checkAndConsumePlanLimit = (userId: string) => consume(userId, "plans");

export const getRoutineUsage = (userId: string) => readUsage(userId, "routines");
export const getSearchUsage = (userId: string) => readUsage(userId, "searches");
export const getPlanUsage = (userId: string) => readUsage(userId, "plans");

/* -------------------------------------------------------------------------- */
/*                     Limites en tokens (5 h et hebdomadaire)                */
/* -------------------------------------------------------------------------- */

export type TokenKind = "session" | "week";

const envNumber = (name: string, fallback: number) => {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
};

const TOKEN_WINDOWS: Record<TokenKind, { ms: number; limit: () => number }> = {
    session: { ms: 5 * 60 * 60 * 1000, limit: () => envNumber("TOKEN_LIMIT_5H", 400_000) },
    week: { ms: 7 * 24 * 60 * 60 * 1000, limit: () => envNumber("TOKEN_LIMIT_WEEK", 2_500_000) },
};

export type TokenWindowUsage = {
    used: number;
    limit: number;
    remaining: number;
    /** Fin de la fenêtre en cours, ou null si aucune fenêtre n'est ouverte (rien consommé). */
    resetsAt: string | null;
};

export type TokenUsage = {
    session: TokenWindowUsage;
    week: TokenWindowUsage;
    /** Première fenêtre épuisée, le cas échéant. */
    blocked: TokenKind | null;
};

/**
 * Consommation courante. Une fenêtre expirée compte pour zéro : elle sera rouverte
 * par la prochaine consommation.
 */
export async function getTokenUsage(userId: string): Promise<TokenUsage> {
    const rows = await db.select().from(TokenWindows).where(eq(TokenWindows.userEmail, userId));
    const now = Date.now();

    const read = (kind: TokenKind): TokenWindowUsage => {
        const { ms, limit } = TOKEN_WINDOWS[kind];
        const row = rows.find((r) => r.kind === kind);
        const end = row ? row.windowStart.getTime() + ms : 0;
        const active = Boolean(row) && end > now;
        const used = active ? Number(row!.tokens) : 0;
        return { used, limit: limit(), remaining: Math.max(0, limit() - used), resetsAt: active ? new Date(end).toISOString() : null };
    };

    const session = read("session");
    const week = read("week");
    const blocked = session.remaining <= 0 ? "session" : week.remaining <= 0 ? "week" : null;
    return { session, week, blocked };
}

/** Message affiché quand une limite en tokens est atteinte. */
export function tokenLimitMessage(usage: TokenUsage, timezone = "UTC") {
    const kind = usage.blocked;
    if (!kind) return "";
    const resetsAt = usage[kind].resetsAt;
    let when = "";
    if (resetsAt) {
        try {
            when = new Intl.DateTimeFormat("fr-FR", {
                timeZone: timezone, weekday: "long", hour: "2-digit", minute: "2-digit",
            }).format(new Date(resetsAt));
        } catch {
            when = new Date(resetsAt).toUTCString();
        }
    }
    const label = kind === "session" ? "des 5 heures" : "hebdomadaire";
    return `Vous avez atteint votre limite d'utilisation ${label}.${when ? ` Elle sera réinitialisée ${when}.` : ""}`;
}

/**
 * Ajoute des tokens aux deux fenêtres, en une requête atomique par fenêtre. Si la fenêtre a expiré,
 * elle est rouverte maintenant avec ces tokens. Ne lève jamais : une erreur de comptage ne doit pas
 * casser une réponse déjà produite.
 */
export async function recordTokens(userId: string, tokens: number) {
    const amount = Math.max(0, Math.round(tokens || 0));
    if (amount === 0) return;
    const now = new Date();

    await Promise.all((Object.keys(TOKEN_WINDOWS) as TokenKind[]).map(async (kind) => {
        const secs = TOKEN_WINDOWS[kind].ms / 1000;
        const nowSql = sql`${now.toISOString()}::timestamptz`;
        const expired = sql`${TokenWindows.windowStart} + make_interval(secs => ${secs}::double precision) <= ${nowSql}`;
        try {
            await db.insert(TokenWindows)
                .values({ userEmail: userId, kind, windowStart: now, tokens: amount })
                .onConflictDoUpdate({
                    target: [TokenWindows.userEmail, TokenWindows.kind],
                    set: {
                        tokens: sql`case when ${expired} then ${amount}::bigint else ${TokenWindows.tokens} + ${amount}::bigint end`,
                        windowStart: sql`case when ${expired} then ${nowSql} else ${TokenWindows.windowStart} end`,
                    },
                });
        } catch (error) {
            console.error(`Unable to record token usage (${kind})`, error);
        }
    }));
}

/** Tokens consommés par une exécution de l'Agents SDK (entrée + sortie, tous appels confondus). */
export function tokensUsedBy(result: unknown): number {
    const total = (result as { state?: { usage?: { totalTokens?: number } } } | null)?.state?.usage?.totalTokens;
    return typeof total === "number" && Number.isFinite(total) ? total : 0;
}
