import { AgentConfig, AgentPlans, AgentWorkflows, db, RoutineExecutions, Routines } from '@/db';
import { applyApprovalRules } from '@/lib/agent-chat/approval-policy';
import { summarizeApprovalActions } from '@/lib/agent-chat/approval';
import { excludedChatTools } from '@/lib/agent-chat/connections';
import { filterAllowedSlugs, parseToolAllowlist, restrictToolsToAllowlist } from '@/lib/agent-chat/tool-allowlist';
import { appendChannelAgentMessage } from '@/lib/channels';
import { executePlanStep, type PlanStepResult } from '@/lib/openai/plan-executor';
import { mergeWebSearchInfo, type WebSearchInfo } from '@/lib/exa';
import type { PlanStep } from '@/lib/openai/agent-response-schema';
import type { AttachmentInfo } from '@/lib/attachment-types';
import { appendAgentChatHistoryMessage } from '@/lib/agent-chat-history';
import { getActiveConnectedAccounts, getOrCreateAgentSession } from '@/lib/composio/service';
import { agentResponseSchema, routineSchema } from '@/lib/openai/agent-response-schema';
import { executeRoutine, runRoutineAgent } from '@/lib/openai/openai-agent';
import { getNextRunAt, isRoutineScheduledAt } from '@/lib/routines/schedule';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { NonRetriableError } from 'inngest';
import { inngest } from './client';

const LOOK_AHEAD_MS = 60 * 60 * 1_000;

type RoutineRunEvent = {
  executionId: string;
  routineId: string;
  scheduledFor: string;
  trigger?: 'scheduled' | 'manual';
};

type VmDesktopRunEvent = {
  runId: string;
  agentId: string;
  userEmail: string;
  task: string;
  timezone?: string;
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Routine execution failed';
}

function getExecutionId(routineId: string, scheduledFor: Date) {
  return `${routineId}:${scheduledFor.getTime()}`;
}

function createRoutineChatResponse(
  message: string,
  intent: 'conversation' | 'immediate_action' | 'routine' = 'routine',
  attachments: AttachmentInfo[] = [],
  webSearch: WebSearchInfo | null = null
) {
  return agentResponseSchema.parse({
    type: 'message',
    intent,
    message,
    questions: [],
    suggestedTools: [],
    routine: null,
    confirmation: null,
    attachments,
    webSearch,
  });
}

/**
 * Poste le message d'une routine : dans le channel pour une routine de groupe (signé par l'agent qui l'exécute),
 * sinon dans la conversation privée de l'agent.
 */
async function postRoutineMessage(
  routine: { agentId: string; userEmail: string; channelId: string | null },
  m: { content: string; timezone: string | null; status: 'completed' | 'failed'; error: string | null }
) {
  const response = createRoutineChatResponse(m.content);

  if (routine.channelId) {
    const [agent] = await db.select({ name: AgentConfig.name, agentImage: AgentConfig.agentImage })
      .from(AgentConfig).where(eq(AgentConfig.agentId, routine.agentId)).limit(1);
    if (agent) {
      const posted = await appendChannelAgentMessage({
        channelId: routine.channelId,
        userEmail: routine.userEmail,
        agent: { agentId: routine.agentId, name: agent.name, agentImage: agent.agentImage },
        content: m.content,
        response,
      });
      if (posted) return;
    }
  }

  await appendAgentChatHistoryMessage({
    agentId: routine.agentId,
    userEmail: routine.userEmail,
    content: m.content,
    timezone: m.timezone,
    response,
    toolCards: [],
    status: m.status,
    error: m.error,
  });
}

function getVmDesktopRunEventData(event: unknown): VmDesktopRunEvent | null {
  if (!event || typeof event !== 'object') return null;

  const data = 'data' in event ? event.data : null;
  if (!data || typeof data !== 'object') return null;

  const runId = 'runId' in data ? data.runId : null;
  const agentId = 'agentId' in data ? data.agentId : null;
  const userEmail = 'userEmail' in data ? data.userEmail : null;
  const task = 'task' in data ? data.task : null;
  const timezone = 'timezone' in data ? data.timezone : undefined;

  if (
    typeof runId !== 'string' ||
    typeof agentId !== 'string' ||
    typeof userEmail !== 'string' ||
    typeof task !== 'string'
  ) {
    return null;
  }

  return {
    runId,
    agentId,
    userEmail,
    task,
    timezone: typeof timezone === 'string' && timezone ? timezone : 'UTC',
  };
}

function getRunEventData(event: unknown): RoutineRunEvent | null {
  if (!event || typeof event !== 'object') return null;

  const data = 'data' in event ? event.data : null;
  if (!data || typeof data !== 'object') return null;

  const executionId = 'executionId' in data ? data.executionId : null;
  const routineId = 'routineId' in data ? data.routineId : null;
  const scheduledFor = 'scheduledFor' in data ? data.scheduledFor : null;

  if (
    typeof executionId !== 'string' ||
    typeof routineId !== 'string' ||
    typeof scheduledFor !== 'string'
  ) {
    return null;
  }

  const trigger = 'trigger' in data ? data.trigger : undefined;

  return {
    executionId,
    routineId,
    scheduledFor,
    trigger: trigger === 'manual' ? 'manual' : 'scheduled',
  };
}

/**
 * Runs at the top of every hour and only queues occurrences in the following
 * 60-minute window. The database unique constraint is the durable duplicate
 * guard; the deterministic Inngest event ID adds queue-level deduplication.
 */
export const scheduleRoutineExecutions = inngest.createFunction(
  {
    id: 'schedule-routine-executions',
    name: 'Schedule Upcoming Routine Executions',
    retries: 3,
  },
  { cron: '0 * * * *' },
  async ({ event, step }) => {
    // Using the cron event timestamp keeps the window stable across retries.
    const windowStart = new Date(event.ts ?? Date.now());
    const windowEnd = new Date(windowStart.getTime() + LOOK_AHEAD_MS);

    const executions = await step.run('find-and-reserve-upcoming-runs', async () => {
      const routines = await db
        .select()
        .from(Routines)
        .where(eq(Routines.isActive, true));
      const queued: RoutineRunEvent[] = [];

      for (const routine of routines) {
        const parsed = routineSchema.safeParse({
          name: routine.name,
          goal: routine.goal,
          instructions: routine.instructions,
          schedule: routine.schedule,
          tools: routine.tools,
        });

        if (!parsed.success) {
          console.error('Skipping routine with an invalid schedule', {
            routineId: routine.id,
            issues: parsed.error.issues,
          });
          continue;
        }

        let scheduledFor: Date | null;
        try {
          scheduledFor = getNextRunAt(
            parsed.data.schedule,
            new Date(windowStart.getTime() - 1)
          );
        } catch (error) {
          console.error('Skipping routine with an invalid timezone', {
            routineId: routine.id,
            error,
          });
          continue;
        }

        if (!scheduledFor || scheduledFor.getTime() >= windowEnd.getTime()) {
          continue;
        }

        const executionId = getExecutionId(routine.id, scheduledFor);
        await db
          .insert(RoutineExecutions)
          .values({
            id: executionId,
            routineId: routine.id,
            scheduledFor,
            status: 'queued',
          })
          .onConflictDoNothing({
            target: [RoutineExecutions.routineId, RoutineExecutions.scheduledFor],
          });

        // nextRunAt is for display/querying only; scheduling correctness comes
        // from recalculating the JSON schedule on every scan.
        if (routine.nextRunAt?.getTime() !== scheduledFor.getTime()) {
          await db
            .update(Routines)
            .set({ nextRunAt: scheduledFor })
            .where(eq(Routines.id, routine.id));
        }

        queued.push({
          executionId,
          routineId: routine.id,
          scheduledFor: scheduledFor.toISOString(),
        });
      }

      return queued;
    });

    if (executions.length > 0) {
      await step.sendEvent(
        'enqueue-routine-executions',
        executions.map((data) => ({
          id: `routine-run-${data.executionId}`,
          name: 'routine/run',
          data,
        }))
      );
    }

    return {
      queued: executions.length,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
    };
  }
);

/** Execute one previously reserved routine occurrence. */
export const executeRoutineExecution = inngest.createFunction(
  {
    id: 'execute-ai-agent-routine',
    name: 'Execute AI Agent Routine',
    retries: 3,
    concurrency: {
      limit: 1,
      key: 'event.data.executionId',
    },
    // Arrêt manuel : coupe l'exécution entre deux étapes (y compris pendant l'attente d'une validation).
    cancelOn: [{ event: 'routine/cancel', match: 'data.executionId' }],
    onFailure: async ({ event, error, step }) => {
      const runEvent = getRunEventData(event.data.event);
      if (!runEvent) return;

      await step.run('record-terminal-failure', async () => {
        const scheduledFor = new Date(runEvent.scheduledFor);
        const [routine] = await db
          .select({
            agentId: Routines.agentId,
            channelId: Routines.channelId,
            userEmail: Routines.userEmail,
            name: Routines.name,
            schedule: Routines.schedule,
            nextRunAt: Routines.nextRunAt,
          })
          .from(Routines)
          .where(eq(Routines.id, runEvent.routineId))
          .limit(1);

        await db
          .update(RoutineExecutions)
          .set({
            status: 'failed',
            error: errorMessage(error),
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(RoutineExecutions.id, runEvent.executionId),
              inArray(RoutineExecutions.status, ['queued', 'running'])
            )
          );

        if (!routine || Number.isNaN(scheduledFor.getTime())) return;

        const parsedSchedule = routineSchema.shape.schedule.safeParse(routine.schedule);
        const timezone = parsedSchedule.success ? parsedSchedule.data.timezone : null;
        const failureMessage = [
          `Routine "${routine.name}" failed.`,
          '',
          errorMessage(error),
        ].join('\n');

        await postRoutineMessage(routine, {
          content: failureMessage,
          timezone,
          status: 'failed',
          error: errorMessage(error),
        });

        if (!parsedSchedule.success) return;

        const nextRunAt = parsedSchedule.data.frequency === 'once'
          ? null
          : getNextRunAt(parsedSchedule.data, scheduledFor);

        if (routine.nextRunAt?.getTime() === scheduledFor.getTime()) {
          await db
            .update(Routines)
            .set({ nextRunAt, isActive: nextRunAt !== null })
            .where(eq(Routines.id, runEvent.routineId));
        }
      });
    },
  },
  { event: 'routine/run' },
  async ({ event, step }) => {
    const runEvent = getRunEventData(event);
    if (!runEvent) {
      throw new NonRetriableError('Invalid routine execution event');
    }

    const scheduledFor = new Date(runEvent.scheduledFor);
    if (Number.isNaN(scheduledFor.getTime())) {
      throw new NonRetriableError('Invalid routine scheduled time');
    }

    if (scheduledFor.getTime() > Date.now()) {
      await step.sleepUntil('wait-for-exact-scheduled-time', scheduledFor);
    }

    const loaded = await step.run('load-and-validate-routine', async () => {
      const [execution] = await db
        .select()
        .from(RoutineExecutions)
        .where(
          and(
            eq(RoutineExecutions.id, runEvent.executionId),
            eq(RoutineExecutions.routineId, runEvent.routineId),
            eq(RoutineExecutions.scheduledFor, scheduledFor)
          )
        )
        .limit(1);

      if (!execution) {
        throw new NonRetriableError('Routine execution was not reserved');
      }
      if (execution.status !== 'queued') {
        return { runnable: false as const, status: execution.status };
      }

      const [routine] = await db
        .select()
        .from(Routines)
        .where(eq(Routines.id, runEvent.routineId))
        .limit(1);

      if (!routine || !routine.isActive) {
        await db
          .update(RoutineExecutions)
          .set({
            status: 'skipped',
            error: 'Routine is inactive or no longer exists',
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(RoutineExecutions.id, runEvent.executionId));
        return { runnable: false as const, status: 'skipped' };
      }

      const draft = routineSchema.parse({
        name: routine.name,
        goal: routine.goal,
        instructions: routine.instructions,
        schedule: routine.schedule,
        tools: routine.tools,
        manualApproval: routine.manualApproval,
      });

      if (
        runEvent.trigger !== 'manual' &&
        !isRoutineScheduledAt(draft.schedule, scheduledFor)
      ) {
        await db
          .update(RoutineExecutions)
          .set({
            status: 'skipped',
            error: 'The routine schedule changed before this execution started',
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(RoutineExecutions.id, runEvent.executionId));
        return { runnable: false as const, status: 'skipped' };
      }

      const [agent] = await db
        .select()
        .from(AgentConfig)
        .where(
          and(
            eq(AgentConfig.agentId, routine.agentId),
            eq(AgentConfig.userEmail, routine.userEmail)
          )
        )
        .limit(1);
      if (!agent) throw new Error('Routine agent no longer exists');

      return { runnable: true as const, routine, agent, draft };
    });

    if (!loaded.runnable) return { status: loaded.status };

    const claimed = await step.run('mark-execution-running', async () => {
      const [execution] = await db
        .update(RoutineExecutions)
        .set({
          status: 'running',
          attempts: sql`${RoutineExecutions.attempts} + 1`,
          startedAt: new Date(),
          updatedAt: new Date(),
          error: null,
        })
        .where(
          and(
            eq(RoutineExecutions.id, runEvent.executionId),
            eq(RoutineExecutions.status, 'queued')
          )
        )
        .returning({ id: RoutineExecutions.id });

      return Boolean(execution);
    });

    if (!claimed) return { status: 'duplicate' };

    const toolSlugs = loaded.draft.tools.map((tool) => tool.slug);
    await step.run('verify-required-tool-connections', async () => {
      const connected = await getActiveConnectedAccounts(
        loaded.routine.userEmail,
        toolSlugs
      );
      const disconnected = toolSlugs.filter(
        (slug) => !connected[slug.toLowerCase()]?.length
      );

      if (disconnected.length > 0) {
        throw new Error(`Required tools are disconnected: ${disconnected.join(', ')}`);
      }

      return { connected: toolSlugs };
    });

    // Outils de la routine, avec les validations : niveau 3 toujours, niveau 2 si l'utilisateur l'a demandé.
    const buildRoutineTools = async (grants: string[]) => {
      if (toolSlugs.length === 0) return [];
      const composioSession = await getOrCreateAgentSession(loaded.agent, loaded.routine.userEmail, toolSlugs);
      return applyApprovalRules(await composioSession.tools(), new Set(grants), {
        mode: 'routine',
        manualApproval: loaded.draft.manualApproval,
      });
    };

    // PAUSE : l'état de l'exécution est conservé en base ; l'utilisateur valide dans le panneau de droite.
    const pauseForApproval = async (
      paused: Extract<Awaited<ReturnType<typeof runRoutineAgent>>, { kind: 'paused' }>,
      round: number,
      grants: string[]
    ) => {
      const workflowId = `${runEvent.executionId}:${round}`;
      const actions = summarizeApprovalActions(paused.actions);
      const state = {
        kind: 'routine_execution',
        snapshot: paused.state,
        actions,
        grants,
        timezone: loaded.draft.schedule.timezone,
        executionId: runEvent.executionId,
        routineId: loaded.routine.id,
        routineName: loaded.routine.name,
        channelId: loaded.routine.channelId,
      };

      await db
        .insert(AgentWorkflows)
        .values({
          id: workflowId,
          agentId: loaded.routine.agentId,
          userEmail: loaded.routine.userEmail,
          status: 'pending_approval',
          state,
        })
        .onConflictDoUpdate({
          target: AgentWorkflows.id,
          set: { status: 'pending_approval', decision: null, state, updatedAt: new Date() },
        });
      await db
        .update(RoutineExecutions)
        .set({ status: 'awaiting_approval', updatedAt: new Date() })
        .where(eq(RoutineExecutions.id, runEvent.executionId));

      const message = [
        `Routine "${loaded.routine.name}" attend votre validation.`,
        '',
        ...actions.map((a) => `- ${a.label ?? a.tool}`),
        '',
        "Validez ou refusez ces actions dans le panneau de droite.",
      ].join('\n');
      await postRoutineMessage(loaded.routine, {
        content: message,
        timezone: loaded.draft.schedule.timezone,
        status: 'completed',
        error: null,
      });

      return { kind: 'paused' as const, workflowId };
    };

    let grants: string[] = [];
    let round = 0;

    // Arrêt manuel pendant que l'agent travaille : l'API passe l'exécution en « cancelled », on coupe alors l'agent.
    const withCancellation = async <T,>(work: (signal: AbortSignal) => Promise<T>) => {
      const controller = new AbortController();
      const timer = setInterval(async () => {
        try {
          const [row] = await db.select({ status: RoutineExecutions.status }).from(RoutineExecutions)
            .where(eq(RoutineExecutions.id, runEvent.executionId)).limit(1);
          if (row?.status === 'cancelled') controller.abort();
        } catch {
          // un échec de lecture ne doit pas interrompre la routine
        }
      }, 2000);
      try {
        return await work(controller.signal);
      } catch (error) {
        if (controller.signal.aborted) return { kind: 'cancelled' as const };
        throw error;
      } finally {
        clearInterval(timer);
      }
    };

    let outcome: { kind: 'done'; result: Awaited<ReturnType<typeof executeRoutine>> } | { kind: 'paused'; workflowId: string } | { kind: 'cancelled' } =
      await step.run('execute-agent-tool-workflow', () => withCancellation(async (signal) => {
        const run = await runRoutineAgent({
          signal,
          name: loaded.agent.name,
          routineInstructions: loaded.draft.instructions,
          tools: await buildRoutineTools(grants),
          timezone: loaded.draft.schedule.timezone,
          vmDesktopContext: { agentId: loaded.routine.agentId, userEmail: loaded.routine.userEmail, channelId: loaded.routine.channelId },
          userEmail: loaded.routine.userEmail,
        });
        return run.kind === 'paused' ? pauseForApproval(run, round, grants) : run;
      }));

    while (outcome.kind === 'paused') {
      const workflowId = outcome.workflowId;
      const currentRound = round;

      // Attend la décision de l'utilisateur (jusqu'à 24 h) sans consommer de ressources.
      const decision = await step.waitForEvent(`wait-approval-${currentRound}`, {
        event: 'routine/approval.decided',
        timeout: '24h',
        if: `async.data.workflowId == "${workflowId}"`,
      });

      if (!decision || !decision.data.approved) {
        await step.run(`approval-not-granted-${currentRound}`, async () => {
          await db
            .update(RoutineExecutions)
            .set({ status: 'running', updatedAt: new Date() })
            .where(eq(RoutineExecutions.id, runEvent.executionId));
          if (!decision) {
            await db
              .update(AgentWorkflows)
              .set({ status: 'expired', updatedAt: new Date() })
              .where(and(eq(AgentWorkflows.id, workflowId), eq(AgentWorkflows.status, 'pending_approval')));
          }
        });
        throw new NonRetriableError(
          decision
            ? 'Vous avez refusé une action de cette routine : elle a été arrêtée.'
            : "Aucune validation reçue sous 24 h : la routine a été arrêtée."
        );
      }

      grants = Array.isArray(decision.data.grants) ? decision.data.grants : grants;
      round = currentRound + 1;

      outcome = await step.run(`resume-routine-${currentRound}`, () => withCancellation(async (signal) => {
        await db
          .update(RoutineExecutions)
          .set({ status: 'running', updatedAt: new Date() })
          .where(eq(RoutineExecutions.id, runEvent.executionId));
        const [workflow] = await db.select().from(AgentWorkflows).where(eq(AgentWorkflows.id, workflowId)).limit(1);
        const snapshot = (workflow?.state as { snapshot?: string } | null)?.snapshot;
        if (!snapshot) throw new NonRetriableError('The paused routine state is missing');

        const run = await runRoutineAgent({
          name: loaded.agent.name,
          routineInstructions: loaded.draft.instructions,
          tools: await buildRoutineTools(grants),
          timezone: loaded.draft.schedule.timezone,
          vmDesktopContext: { agentId: loaded.routine.agentId, userEmail: loaded.routine.userEmail, channelId: loaded.routine.channelId },
          userEmail: loaded.routine.userEmail,
          resume: snapshot,
          signal,
        });
        const finished = run.kind === 'paused' ? await pauseForApproval(run, round, grants) : run;
        if (run.kind === 'done') {
          await db
            .update(AgentWorkflows)
            .set({ status: 'completed', updatedAt: new Date() })
            .where(eq(AgentWorkflows.id, workflowId));
        }
        return finished;
      }));
    }

    if (outcome.kind === 'cancelled') return { status: 'cancelled' };

    const result = outcome.result;
    if (result.status === 'failed') {
      // The agent completed normally but reported that a required tool action
      // failed. Retrying the whole workflow could repeat earlier side effects.
      throw new NonRetriableError(result.error ?? result.summary);
    }

    const completion = await step.run('record-completed-execution', async () => {
      const schedule = loaded.draft.schedule;
      const nextRunAt = schedule.frequency === 'once'
        ? null
        : getNextRunAt(schedule, scheduledFor);

      await db.transaction(async (tx) => {
        await tx
          .update(RoutineExecutions)
          .set({
            status: 'completed',
            result,
            error: null,
            completedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(RoutineExecutions.id, runEvent.executionId),
              eq(RoutineExecutions.status, 'running')
            )
          );

        await tx
          .update(Routines)
          .set({
            nextRunAt,
            isActive: nextRunAt !== null,
          })
          .where(
            and(
              eq(Routines.id, runEvent.routineId),
              eq(Routines.nextRunAt, scheduledFor)
            )
          );
      });

      return {
        status: 'completed',
        result,
        nextRunAt: nextRunAt?.toISOString() ?? null,
      };
    });

    await step.run('append-result-to-chat-history', async () => {
      const message = [
        `Routine "${loaded.routine.name}" completed.`,
        '',
        result.summary,
      ].join('\n');

      await postRoutineMessage(loaded.routine, {
        content: message,
        timezone: loaded.draft.schedule.timezone,
        status: 'completed',
        error: null,
      });
    });

    return completion;
  }
);

/** Execute an ad hoc VM desktop task in the background and append the summary to chat history. */
export const executeVmDesktopTask = inngest.createFunction(
  {
    id: 'execute-ai-agent-vm-desktop-task',
    name: 'Execute AI Agent VM Desktop Task',
    retries: 1,
    concurrency: {
      limit: 1,
      key: 'event.data.agentId',
    },
  },
  { event: 'agent/vm-desktop.run' },
  async ({ event, step }) => {
    const runEvent = getVmDesktopRunEventData(event);
    if (!runEvent) {
      throw new NonRetriableError('Invalid VM desktop run event');
    }

    const [agent] = await step.run('load-agent', async () => {
      return db
        .select()
        .from(AgentConfig)
        .where(
          and(
            eq(AgentConfig.agentId, runEvent.agentId),
            eq(AgentConfig.userEmail, runEvent.userEmail)
          )
        )
        .limit(1);
    });

    if (!agent) {
      throw new NonRetriableError('Agent not found');
    }

    const result = await step.run('execute-vm-desktop-task', async () => {
      return executeRoutine(
        agent.name,
        [
          'Use the persistent VM desktop and Chrome browser to complete this one-time task.',
          'If a login, MFA, captcha, paywall, or missing credential blocks progress, stop and report that the user must open the VM desktop and sign in there.',
          '',
          runEvent.task,
        ].join('\n'),
        [],
        runEvent.timezone ?? 'UTC',
        {
          agentId: runEvent.agentId,
          userEmail: runEvent.userEmail,
        },
        runEvent.userEmail
      );
    });

    await step.run('append-vm-result-to-chat-history', async () => {
      const message = [
        result.status === 'completed'
          ? 'VM desktop task completed.'
          : 'VM desktop task needs attention.',
        '',
        result.summary,
        result.error ? `\n${result.error}` : '',
      ].join('\n').trim();

      await appendAgentChatHistoryMessage({
        agentId: runEvent.agentId,
        userEmail: runEvent.userEmail,
        content: message,
        timezone: runEvent.timezone,
        response: createRoutineChatResponse(message, 'immediate_action'),
        toolCards: [],
        status: result.status,
        error: result.error,
      });
    });

    return result;
  }
);


/**
 * Exécute en arrière-plan un plan approuvé par l'utilisateur : une étape Inngest
 * par étape du plan, avec checkpoint en base après chacune (progression visible
 * dans l'interface). Une étape en échec arrête le plan : on ne continue jamais
 * aveuglément après un échec. Le résultat est posté dans la conversation d'origine.
 */
export const executeAgentPlan = inngest.createFunction(
  {
    id: 'execute-agent-plan',
    name: 'Execute Agent Plan',
    // Les étapes peuvent avoir des effets de bord : au plus une reprise, et jamais sur un échec rapporté par l'agent.
    retries: 1,
    concurrency: { limit: 2, key: 'event.data.userEmail' },
  },
  { event: 'agent/plan.run' },
  async ({ event, step }) => {
    const planId = typeof event.data?.planId === 'string' ? event.data.planId : null;
    if (!planId) throw new NonRetriableError('Invalid plan run event');

    const loaded = await step.run('load-and-start-plan', async () => {
      const [plan] = await db.select().from(AgentPlans).where(eq(AgentPlans.id, planId)).limit(1);
      if (!plan) throw new NonRetriableError('Plan not found');
      if (plan.status !== 'queued') return { runnable: false as const, status: plan.status };

      const [agent] = await db
        .select()
        .from(AgentConfig)
        .where(and(eq(AgentConfig.agentId, plan.agentId), eq(AgentConfig.userEmail, plan.userEmail)))
        .limit(1);
      if (!agent) throw new NonRetriableError('Plan agent no longer exists');

      await db
        .update(AgentPlans)
        .set({ status: 'running', startedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(AgentPlans.id, planId), eq(AgentPlans.status, 'queued')));

      return {
        runnable: true as const,
        plan: {
          title: plan.title,
          goal: plan.goal,
          steps: plan.steps as PlanStep[],
          userEmail: plan.userEmail,
          agentId: plan.agentId,
          channelId: plan.channelId,
          timezone: plan.timezone ?? 'UTC',
        },
        agent: {
          agentId: agent.agentId,
          name: agent.name,
          agentImage: agent.agentImage,
          composioSessionId: agent.composioSessionId,
          tools: agent.tools,
          toolAllowlist: agent.toolAllowlist,
        },
      };
    });

    if (!loaded.runnable) return { status: loaded.status };
    const { plan, agent } = loaded;

    const results: PlanStepResult[] = [];
    let failure: string | null = null;
    let cancelled = false;

    for (let index = 0; index < plan.steps.length; index++) {
      const result = await step.run(`step-${index + 1}`, async (): Promise<PlanStepResult | null> => {
        // L'utilisateur a pu annuler pendant l'exécution.
        const [current] = await db.select({ status: AgentPlans.status }).from(AgentPlans).where(eq(AgentPlans.id, planId)).limit(1);
        if (current?.status !== 'running') return null;

        const planStep = plan.steps[index];
        const allowlist = parseToolAllowlist(agent.toolAllowlist);
        const requested = filterAllowedSlugs(planStep.toolSlugs, allowlist);

        let tools: any[] = [];
        if (requested.length > 0) {
          const connected = await getActiveConnectedAccounts(plan.userEmail, requested);
          const missing = requested.filter((slug) => !connected[slug.toLowerCase()]?.length);
          if (missing.length > 0) {
            return {
              index,
              title: planStep.title,
              status: 'failed',
              summary: '',
              error: `Connect these tools first, then run the plan again: ${missing.join(', ')}.`,
              webSearch: null,
              attachments: [],
            };
          }
          const composioSession = await getOrCreateAgentSession(agent, plan.userEmail, requested);
          tools = restrictToolsToAllowlist(
            (await composioSession.tools()).filter((t: { name?: string }) => !excludedChatTools.has(t.name ?? '')),
            requested
          );
        }

        let outcome: PlanStepResult;
        try {
          outcome = await executePlanStep({
            agentName: agent.name,
            agentId: agent.agentId,
            plan,
            stepIndex: index,
            previousResults: results,
            tools,
            timezone: plan.timezone,
            userEmail: plan.userEmail,
          });
        } catch (error) {
          outcome = { index, title: planStep.title, status: 'failed', summary: '', error: errorMessage(error), webSearch: null, attachments: [] };
        }

        // Checkpoint : la carte de progression lit ces résultats.
        await db
          .update(AgentPlans)
          .set({ stepResults: [...results, outcome], updatedAt: new Date() })
          .where(eq(AgentPlans.id, planId));
        return outcome;
      });

      if (!result) {
        cancelled = true;
        break;
      }
      results.push(result);
      if (result.status === 'failed') {
        failure = `Step ${index + 1} "${result.title}" failed: ${result.error ?? 'unknown error'}`;
        break;
      }
    }

    const finalStatus = cancelled ? 'cancelled' : failure ? 'failed' : 'completed';
    const deliverable = results[results.length - 1]?.summary ?? '';

    await step.run('record-plan-outcome', async () => {
      await db
        .update(AgentPlans)
        .set({
          status: finalStatus,
          summary: finalStatus === 'completed' ? deliverable : null,
          error: failure,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(AgentPlans.id, planId), eq(AgentPlans.status, 'running')));
    });

    if (finalStatus !== 'cancelled') {
      await step.run('post-plan-result', async () => {
        const message =
          finalStatus === 'completed'
            ? `**${plan.title}** is done.\n\n${deliverable}`
            : `**${plan.title}** stopped.\n\n${failure}\n\n${
                results.length > 1 ? `Completed before the failure: ${results.slice(0, -1).map((r) => r.title).join(', ')}.` : ''
              }`.trim();
        const files = results.flatMap((r) => r.attachments ?? []);
        // Les sources de toutes les recherches web faites pendant le plan accompagnent le résultat.
        const response = createRoutineChatResponse(message, 'immediate_action', files, mergeWebSearchInfo(results.map((r) => r.webSearch)));

        if (plan.channelId) {
          const posted = await appendChannelAgentMessage({
            channelId: plan.channelId,
            userEmail: plan.userEmail,
            agent,
            content: message,
            response,
            attachments: files,
          });
          if (posted) return;
        }
        await appendAgentChatHistoryMessage({
          agentId: plan.agentId,
          userEmail: plan.userEmail,
          content: message,
          timezone: plan.timezone,
          response,
          toolCards: [],
          status: finalStatus === 'completed' ? 'completed' : 'failed',
          error: failure,
        });
      });
    }

    return { status: finalStatus, steps: results.length };
  }
);
