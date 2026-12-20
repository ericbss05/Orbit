import { AgentWorkflows, db, RoutineExecutions, Routines } from "@/db";
import { inngest } from "@/lib/inngest/client";
import { routineSchema } from "@/lib/openai/agent-response-schema";
import { getNextRunAt } from "@/lib/routines/schedule";
import { and, desc, eq, inArray, like } from "drizzle-orm";

export const ROUTINE_CANCELLED_MESSAGE = "Arrêtée par l'utilisateur.";

/**
 * Arrête l'exécution en cours d'une routine (lancée à la main ou planifiée), qu'elle tourne ou attende une validation.
 * L'exécution passe en « cancelled » ; la boucle Inngest s'en aperçoit (poll + évènement) et coupe l'agent.
 * Les actions déjà effectuées (mail envoyé, ligne ajoutée…) ne sont pas annulées.
 */
export async function stopRoutineExecution({ agentId, routineId, userEmail }: { agentId: string; routineId: string; userEmail: string }) {
  const [routine] = await db
    .select()
    .from(Routines)
    .where(and(eq(Routines.id, routineId), eq(Routines.agentId, agentId), eq(Routines.userEmail, userEmail)))
    .limit(1);
  if (!routine) return { error: "Routine not found", status: 404 } as const;

  const active = (await db
    .select()
    .from(RoutineExecutions)
    .where(and(eq(RoutineExecutions.routineId, routineId), inArray(RoutineExecutions.status, ["queued", "running", "awaiting_approval"])))
    .orderBy(desc(RoutineExecutions.queuedAt))
    .limit(10))
    // Une exécution planifiée dans le futur n'a pas commencé : ce n'est pas ce qu'on arrête.
    .filter((e) => e.status !== "queued" || e.scheduledFor.getTime() <= Date.now());
  if (active.length === 0) return { error: "Cette routine n'est pas en cours d'exécution.", status: 409 } as const;

  const now = new Date();
  for (const execution of active) {
    await db
      .update(RoutineExecutions)
      .set({ status: "cancelled", error: ROUTINE_CANCELLED_MESSAGE, completedAt: now, updatedAt: now })
      .where(and(eq(RoutineExecutions.id, execution.id), inArray(RoutineExecutions.status, ["queued", "running", "awaiting_approval"])));

    // Une validation encore en attente n'a plus d'objet.
    await db
      .update(AgentWorkflows)
      .set({ status: "cancelled", updatedAt: now })
      .where(and(like(AgentWorkflows.id, `${execution.id}:%`), eq(AgentWorkflows.status, "pending_approval")));

    // Une exécution planifiée qui s'arrête libère la suivante (sinon la routine resterait bloquée sur cette échéance).
    if (routine.nextRunAt?.getTime() === execution.scheduledFor.getTime()) {
      const schedule = routineSchema.shape.schedule.safeParse(routine.schedule);
      if (schedule.success) {
        const nextRunAt = schedule.data.frequency === "once" ? null : getNextRunAt(schedule.data, execution.scheduledFor);
        await db.update(Routines).set({ nextRunAt, isActive: nextRunAt !== null }).where(eq(Routines.id, routineId));
      }
    }

    await inngest.send({ name: "routine/cancel", data: { executionId: execution.id } });
  }

  return { stopped: active.map((e) => e.id) } as const;
}
