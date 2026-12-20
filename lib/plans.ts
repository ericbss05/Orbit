import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { AgentConfig, AgentPlans, db, Tools } from "@/db";
import { parseToolAllowlist } from "@/lib/agent-chat/tool-allowlist";
import { inngest } from "@/lib/inngest/client";
import { isWebSearchConfigured } from "@/lib/exa";
import { checkAndConsumePlanLimit, getPlanUsage } from "@/lib/limits";
import type { AgentPlan } from "@/lib/openai/agent-response-schema";

export const MAX_PLAN_STEPS = 8;
const MAX_TOOLS_PER_STEP = 5;

const editedPlanSchema = z.object({
    title: z.string().trim().min(1).max(120),
    goal: z.string().trim().min(1).max(2000),
    steps: z.array(z.object({
        title: z.string().trim().min(1).max(120),
        instructions: z.string().trim().min(1).max(4000),
        toolSlugs: z.array(z.string()).max(50),
        usesWebSearch: z.boolean(),
    })).min(1).max(MAX_PLAN_STEPS),
});

type Fail = { status: number; error: string };

function normalizePlan(raw: unknown, catalogSlugs: string[], allowlist: string[] | null, canSearch: boolean): { plan: AgentPlan } | Fail {
    const parsed = editedPlanSchema.safeParse(raw);
    if (!parsed.success) return { status: 400, error: "Invalid plan: check the title, goal and steps (max 8)." };

    const canonical = new Map(catalogSlugs.map((s) => [s.toLowerCase(), s]));
    const allowed = allowlist ? new Set(allowlist.map((s) => s.toLowerCase())) : null;

    const unknown = parsed.data.steps.flatMap((s) => s.toolSlugs).find((s) => !canonical.has(s.toLowerCase()));
    if (unknown) return { status: 400, error: `Unknown tool: ${unknown}` };

    return {
        plan: {
            title: parsed.data.title,
            goal: parsed.data.goal,
            planId: null,
            steps: parsed.data.steps.map((step) => ({
                ...step,
                usesWebSearch: step.usesWebSearch && canSearch,
                // Moindre privilège : une étape n'obtient jamais un outil que l'agent n'a pas le droit d'utiliser.
                toolSlugs: [...new Set(step.toolSlugs.map((s) => canonical.get(s.toLowerCase())!))]
                    .filter((s) => !allowed || allowed.has(s.toLowerCase()))
                    .slice(0, MAX_TOOLS_PER_STEP),
            })),
        },
    };
}

/** Enregistre le plan proposé par le modèle, en attente d'approbation. Null si inexploitable. */
export async function persistPlanProposal(p: {
    plan: AgentPlan;
    catalogSlugs: string[];
    toolAllowlist: unknown;
    agentId: string;
    userEmail: string;
    timezone: string;
    channelId?: string | null;
}): Promise<AgentPlan | null> {
    const normalized = normalizePlan(
        { ...p.plan, steps: p.plan.steps.slice(0, MAX_PLAN_STEPS) },
        p.catalogSlugs.filter(Boolean),
        parseToolAllowlist(p.toolAllowlist),
        isWebSearchConfigured()
    );
    if ("error" in normalized) {
        // Un outil inconnu ne doit pas faire perdre tout le plan : on le retire et on réessaie.
        const known = new Set(p.catalogSlugs.map((s) => s.toLowerCase()));
        const retry = normalizePlan(
            { ...p.plan, steps: p.plan.steps.slice(0, MAX_PLAN_STEPS).map((s) => ({ ...s, toolSlugs: s.toolSlugs.filter((t) => known.has(t.toLowerCase())) })) },
            p.catalogSlugs,
            parseToolAllowlist(p.toolAllowlist),
            isWebSearchConfigured()
        );
        if ("error" in retry) return null;
        return savePending(retry.plan, p);
    }
    return savePending(normalized.plan, p);
}

async function savePending(plan: AgentPlan, p: { agentId: string; userEmail: string; timezone: string; channelId?: string | null }) {
    // Une nouvelle proposition remplace les précédentes encore en attente.
    await db.update(AgentPlans).set({ status: "cancelled", updatedAt: new Date() }).where(and(
        eq(AgentPlans.agentId, p.agentId),
        eq(AgentPlans.userEmail, p.userEmail),
        eq(AgentPlans.status, "pending_approval"),
    ));

    const id = crypto.randomUUID();
    await db.insert(AgentPlans).values({
        id,
        agentId: p.agentId,
        userEmail: p.userEmail,
        channelId: p.channelId ?? null,
        timezone: p.timezone,
        title: plan.title,
        goal: plan.goal,
        steps: plan.steps,
    });
    return { ...plan, planId: id };
}

export async function getPlanForUser(planId: string, userEmail: string) {
    const [plan] = await db.select().from(AgentPlans)
        .where(and(eq(AgentPlans.id, planId), eq(AgentPlans.userEmail, userEmail))).limit(1);
    return plan ?? null;
}

/** Approbation : valide la version éventuellement éditée, puis met le plan en file Inngest. */
export async function approvePlan(userEmail: string, planId: string, edited: unknown) {
    const plan = await getPlanForUser(planId, userEmail);
    if (!plan) return { status: 404, error: "Plan not found." } as Fail;
    if (plan.status !== "pending_approval") return { status: 409, error: "This plan is no longer pending." } as Fail;

    const [agent] = await db.select({ toolAllowlist: AgentConfig.toolAllowlist, parentAgentId: AgentConfig.parentAgentId })
        .from(AgentConfig).where(and(eq(AgentConfig.agentId, plan.agentId), eq(AgentConfig.userEmail, userEmail))).limit(1);
    if (!agent) return { status: 404, error: "Agent not found." } as Fail;

    const usage = await getPlanUsage(userEmail);
    if (usage.remaining <= 0) {
        return { status: 429, error: `Daily plan limit reached (${usage.limit}). Try again tomorrow.` } as Fail;
    }

    const catalog = await db.select({ slug: Tools.slug }).from(Tools).where(eq(Tools.isActive, true));
    const normalized = normalizePlan(
        edited ?? { title: plan.title, goal: plan.goal, steps: plan.steps },
        catalog.map((t) => t.slug),
        parseToolAllowlist(agent.toolAllowlist),
        isWebSearchConfigured()
    );
    if ("error" in normalized) return normalized;

    // Verrou atomique : un plan ne démarre qu'une fois.
    const [claimed] = await db.update(AgentPlans)
        .set({ status: "queued", title: normalized.plan.title, goal: normalized.plan.goal, steps: normalized.plan.steps, updatedAt: new Date() })
        .where(and(eq(AgentPlans.id, planId), eq(AgentPlans.userEmail, userEmail), eq(AgentPlans.status, "pending_approval")))
        .returning({ id: AgentPlans.id });
    if (!claimed) return { status: 409, error: "This plan is no longer pending." } as Fail;

    try {
        await inngest.send({
            id: `agent-plan-${planId}`,
            name: "agent/plan.run",
            data: { planId, agentId: plan.agentId, userEmail },
        });
    } catch (error) {
        console.error("Unable to queue the plan", error);
        await db.update(AgentPlans).set({ status: "pending_approval", updatedAt: new Date() }).where(eq(AgentPlans.id, planId));
        return { status: 502, error: "Unable to start the plan. Nothing was run, please try again." } as Fail;
    }

    await checkAndConsumePlanLimit(userEmail);
    return { status: 200 } as const;
}

/** Annule un plan en attente, en file ou en cours (l'exécution s'arrête avant l'étape suivante). */
export async function cancelPlan(userEmail: string, planId: string) {
    const [cancelled] = await db.update(AgentPlans)
        .set({ status: "cancelled", completedAt: new Date(), updatedAt: new Date() })
        .where(and(
            eq(AgentPlans.id, planId),
            eq(AgentPlans.userEmail, userEmail),
            inArray(AgentPlans.status, ["pending_approval", "queued", "running"]),
        ))
        .returning({ id: AgentPlans.id });
    return Boolean(cancelled);
}
