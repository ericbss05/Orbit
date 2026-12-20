import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { approvePlan, cancelPlan, getPlanForUser } from "@/lib/plans";

async function email() {
    return (await getServerSession(authOptions))?.user?.email ?? null;
}

/** GET ?planId= → état et progression du plan (la carte l'interroge pendant l'exécution). */
export async function GET(req: NextRequest) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const planId = req.nextUrl.searchParams.get("planId");
    if (!planId) return NextResponse.json({ error: "Missing planId" }, { status: 400 });

    const plan = await getPlanForUser(planId, userEmail);
    if (!plan) return NextResponse.json({ error: "Plan not found" }, { status: 404 });

    return NextResponse.json({
        status: plan.status,
        steps: plan.steps,
        stepResults: plan.stepResults,
        summary: plan.summary,
        error: plan.error,
        channelId: plan.channelId,
    });
}

/**
 * POST { planId, action: "approve" | "cancel", plan? }
 * `plan` est la version éventuellement modifiée par l'utilisateur. Seul "approve" démarre l'exécution.
 */
export async function POST(req: NextRequest) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const payload = await req.json().catch(() => null);
    if (typeof payload?.planId !== "string" || !payload.planId) {
        return NextResponse.json({ error: "Missing planId" }, { status: 400 });
    }

    if (payload.action === "cancel") {
        const cancelled = await cancelPlan(userEmail, payload.planId);
        return cancelled
            ? NextResponse.json({ status: "cancelled" })
            : NextResponse.json({ error: "This plan can no longer be cancelled." }, { status: 409 });
    }

    if (payload.action === "approve") {
        const result = await approvePlan(userEmail, payload.planId, payload.plan);
        return result.status === 200
            ? NextResponse.json({ status: "queued" })
            : NextResponse.json({ error: (result as { error: string }).error }, { status: result.status });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}
