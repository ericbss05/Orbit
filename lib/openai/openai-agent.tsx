import { currentAbortSignal } from "@/lib/chat-stream";
import { Agent, RunState, assistant, run, user } from "@openai/agents";
import { z } from "zod";
import { createDesktopComputerTool } from "@/lib/e2b/agent-computer";
import {
    getTokenUsage,
    recordTokens,
    tokenLimitMessage,
    tokensUsedBy,
    checkAndConsumeRoutineLimit,
} from "@/lib/limits";
import {
    AgentResponse,
    RoutineDraft,
    agentResponseSchema,
    modelResponseSchema,
} from "./agent-response-schema";
import { getClarificationAnswer } from "./clarification-context";
import {
    buildAgentInstructions,
    buildRoutineInstructions,
    serializeClarificationAnswer,
    serializeResponseForHistory,
} from "./prompts";

const MAX_AGENT_TURNS = 10;
const MAX_COMPUTER_AGENT_TURNS = 50;

const maxTurnsFallback = agentResponseSchema.parse({
    type: "message",
    intent: "conversation",
    message:
        "I couldn't complete that request because the tool workflow did not finish. No further tool calls were attempted. Please try again, or rephrase the request with the exact app and action you want me to use.",
    questions: [],
    suggestedTools: [],
    routine: null,
    confirmation: null,
});

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function isComputerModelAccessError(message: string) {
    return /model [`'"]?[\w.-]+[`'"]?.*(does not exist|do not have access)|404.*model/i.test(
        message
    );
}

function createDesktopRunFailureResponse(detail: string) {
    const message = isComputerModelAccessError(detail)
        ? [
            "The VM desktop tool is connected, but this OpenAI project does not have access to the computer-use model required to drive it.",
            "",
            `Error: ${detail}`,
            "",
            "Set `OPENAI_COMPUTER_MODEL` to a computer-use capable model your project can access. Until that model is available, the agent cannot autonomously operate the E2B desktop.",
        ].join("\n")
        : [
            "I tried to use the VM desktop, but the desktop-enabled agent run failed before it could finish.",
            "",
            `Error: ${detail}`,
            "",
            "If the VM is showing login, captcha, MFA, or a browser consent screen, open the VM desktop, complete that step, then ask me to continue.",
        ].join("\n");

    return agentResponseSchema.parse({
        ...maxTurnsFallback,
        intent: "immediate_action",
        message,
    });
}

export type Message = {
    role: "user" | "agent" | "assistant";
    content: string;
    response?: AgentResponse;
    /** Parties image / PDF / texte préparées pour le modèle (cf. prepareModelMessages). */
    modelParts?: any[];
};

const routineExecutionSchema = z.object({
    status: z.enum(["completed", "failed"]),
    summary: z.string(),
    error: z.string().nullable().default(null),
});

type VmDesktopContext = {
    agentId: string;
    userEmail: string;
    channelId?: string | null;
};

function toolsetNeedsComputerModel(tools: any[]) {
    return tools.some((tool) => tool?.type === "computer");
}

function getModelForTools(tools: any[]) {
    if (toolsetNeedsComputerModel(tools)) {
        return process.env.OPENAI_COMPUTER_MODEL || "gpt-5.6-luna";
    }

    return process.env.OPENAI_MODEL || "gpt-5.4-mini";
}

export const createAgent = (
    name: string,
    instructions: string,
    tools: any[] = [],
    outputType: typeof modelResponseSchema | "text" = modelResponseSchema
) => {
    return new Agent({
        name,
        instructions,
        tools: [...tools],
        model: getModelForTools(tools),
        outputType,
    });
};

export const executeAgentChat = async (
    name: string,
    instructions: string,
    messages: Message[],
    tools: any[] = [],
    availableTools: Array<{
        slug: string;
        name: string;
        description: string;
    }> = [],
    connectedToolSlugs: string[] = [],
    timezone = "UTC",
    planningOnly = false,
    editingRoutine: RoutineDraft | null = null,
    vmDesktopContext: VmDesktopContext | null = null,
    userEmail: string,
    capabilities: { webSearch?: boolean; planning?: boolean; artifacts?: boolean; sandboxFiles?: boolean; memories?: string[]; knowledge?: string; sharedComputer?: boolean } = {}
) => {
    /*
     * ---------------------------------------------------------
     * TOKEN LIMITS (5 hours + weekly)
     * ---------------------------------------------------------
     *
     * Checked before creating/running the OpenAI agent, so a blocked
     * request never reaches OpenAI. Actual usage is recorded after the run.
     */
    const tokenUsage = await getTokenUsage(userEmail);

    if (tokenUsage.blocked) {
        return {
            response: agentResponseSchema.parse({
                type: "message",
                intent: "conversation",
                message: tokenLimitMessage(tokenUsage, timezone),
                questions: [],
                suggestedTools: [],
                routine: null,
                confirmation: null,
            }),
            pendingApproval: null,
        };
    }

    /*
     * ---------------------------------------------------------
     * COMPUTER USE
     * ---------------------------------------------------------
     */

    const desktopTool =
        !planningOnly && vmDesktopContext
            ? createDesktopComputerTool(vmDesktopContext)
            : null;

    const runtimeTools = desktopTool
        ? [...tools, desktopTool]
        : tools;

    /*
     * ---------------------------------------------------------
     * AGENT INSTRUCTIONS
     * ---------------------------------------------------------
     */

    const formattedInstructions = buildAgentInstructions(
        name,
        instructions,
        availableTools,
        connectedToolSlugs,
        timezone,
        planningOnly,
        editingRoutine,
        Boolean(desktopTool),
        {
            // Préparer une routine : la recherche web (lecture seule) reste permise pour vérifier les sources.
            webSearch: capabilities.webSearch,
            planning: capabilities.planning && !planningOnly && !desktopTool,
            artifacts: capabilities.artifacts && !planningOnly,
            sandboxFiles: capabilities.sandboxFiles && !planningOnly,
            memories: capabilities.memories,
            knowledge: capabilities.knowledge,
            sharedComputer: capabilities.sharedComputer,
        }
    );

    const agent = createAgent(
        name,
        formattedInstructions,
        // En préparation de routine, l'appelant ne fournit déjà que des outils en lecture seule.
        runtimeTools,
        desktopTool ? "text" : modelResponseSchema
    );

    /*
     * ---------------------------------------------------------
     * CONVERSATION HISTORY
     * ---------------------------------------------------------
     */

    const history = messages.map((msg, index) => {
        const clarification =
            msg.role === "user"
                ? getClarificationAnswer(messages, index)
                : null;

        const content = msg.response
            ? serializeResponseForHistory(msg.response)
            : clarification
                ? serializeClarificationAnswer(clarification)
                : msg.content;

        if (msg.role === "assistant" || msg.role === "agent") return assistant(content);
        return msg.modelParts?.length && !clarification && !msg.response
            ? user(msg.modelParts)
            : user(content);
    });

    /*
     * ---------------------------------------------------------
     * RUN AGENT
     * ---------------------------------------------------------
     */

    let result;

    try {
        result = await run(agent, history, {
            signal: currentAbortSignal(),
            maxTurns: desktopTool
                ? MAX_COMPUTER_AGENT_TURNS
                : MAX_AGENT_TURNS,

            errorHandlers: {
                maxTurns: ({ error, runData }) => {
                    console.error(
                        "Agent tool workflow exceeded the turn limit",
                        {
                            agent: name,
                            maxTurns: desktopTool
                                ? MAX_COMPUTER_AGENT_TURNS
                                : MAX_AGENT_TURNS,
                            vmDesktopEnabled: Boolean(desktopTool),
                            generatedItems: runData.newItems.length,
                            error: error.message,
                        }
                    );

                    return {
                        finalOutput: desktopTool
                            ? agentResponseSchema.parse({
                                ...maxTurnsFallback,
                                intent: "immediate_action",
                                message:
                                    "I opened the VM desktop path, but the browser workflow took too many steps and I had to stop. If the VM is on a login, captcha, MFA, or consent screen, please open the VM desktop, complete that step, then ask me to continue.",
                            })
                            : maxTurnsFallback,
                    };
                },
            },
        });
    } catch (error: unknown) {
        // Arrêt demandé par l'utilisateur : on ne fabrique pas de réponse de secours, rien n'est enregistré.
        if (currentAbortSignal()?.aborted) throw error;
        console.error("OpenAI agent run failed", {
            agent: name,
            error,
        });

        const detail = errorMessage(error);

        return {
            response: desktopTool
                ? createDesktopRunFailureResponse(detail)
                : maxTurnsFallback,
            pendingApproval: null,
        };
    }

    await recordTokens(userEmail, tokensUsedBy(result));

    /*
     * ---------------------------------------------------------
     * PROCESS RESULT
     * ---------------------------------------------------------
     */

    try {
        /*
         * Human approval / interruption
         */
        if (
            result?.interruptions &&
            result.interruptions.length > 0
        ) {
            return {
                response: null,
                pendingApproval: {
                    state: result.state?.toString() ?? "",
                    actions: result.interruptions.map(
                        (interruption) => ({
                            tool:
                                interruption.name ??
                                "External action",
                            arguments:
                                interruption.arguments ??
                                "{}",
                        })
                    ),
                },
            };
        }

        const finalOutput =
            result?.finalOutput ?? maxTurnsFallback;

        /*
         * Computer Use returns text
         */
        if (
            desktopTool &&
            typeof finalOutput === "string"
        ) {
            return {
                response: agentResponseSchema.parse({
                    type: "message",
                    intent: "immediate_action",
                    message: finalOutput,
                    questions: [],
                    suggestedTools: [],
                    routine: null,
                    confirmation: null,
                }),
                pendingApproval: null,
            };
        }

        /*
         * Standard structured output
         */
        const parsed =
            agentResponseSchema.safeParse(finalOutput);

        if (!parsed.success) {
            console.error(
                "Agent returned invalid finalOutput",
                {
                    agent: name,
                    finalOutput,
                }
            );

            return {
                response: maxTurnsFallback,
                pendingApproval: null,
            };
        }

        return {
            response: parsed.data,
            pendingApproval: null,
        };
    } catch (error) {
        console.error(
            "Failed to process agent run result",
            {
                agent: name,
                error,
                result,
            }
        );

        return {
            response: maxTurnsFallback,
            pendingApproval: null,
        };
    }
};

type RoutineExecutionResult = z.infer<typeof routineExecutionSchema>;

/** Une exécution de routine se termine, ou se met en PAUSE en attendant la validation d'actions. */
export type RoutineRunOutcome =
    | { kind: "done"; result: RoutineExecutionResult }
    | { kind: "paused"; state: string; actions: Array<{ tool: string; arguments: string }> };

/**
 * Exécute (ou reprend) une routine. Si un outil exige une validation (`needsApproval`), l'exécution s'arrête
 * proprement et renvoie son état sérialisé : l'appelant le conserve, puis le rejoue avec `resume` une fois la
 * décision de l'utilisateur connue (les interruptions sont alors toutes approuvées).
 */
export const runRoutineAgent = async (p: {
    name: string;
    routineInstructions: string;
    tools: any[];
    timezone: string;
    vmDesktopContext?: VmDesktopContext | null;
    userEmail: string;
    /** État sérialisé d'une exécution en pause : on la reprend au lieu d'en démarrer une. */
    resume?: string | null;
    /** Arrêt manuel : coupe l'agent en cours d'exécution. */
    signal?: AbortSignal;
}): Promise<RoutineRunOutcome> => {
    const { name, routineInstructions, tools, timezone, userEmail } = p;
    const vmDesktopContext = p.vmDesktopContext ?? null;

    /*
     * Limite quotidienne : une exécution consomme une routine, une seule fois (pas à la reprise).
     * Les limites de tokens s'appliquent aussi.
     */
    if (!p.resume) {
        const routineLimit = await checkAndConsumeRoutineLimit(userEmail);

        if (!routineLimit.allowed) {
            throw new Error(
                `You've reached your daily limit of ${routineLimit.limit} routines. Please try again tomorrow.`
            );
        }
    }

    const routineTokens = await getTokenUsage(userEmail);
    if (routineTokens.blocked) {
        throw new Error(tokenLimitMessage(routineTokens));
    }

    const desktopTool = vmDesktopContext
        ? createDesktopComputerTool(vmDesktopContext)
        : null;

    const runtimeTools = desktopTool
        ? [...tools, desktopTool]
        : tools;

    const agent = new Agent({
        name,
        model: getModelForTools(runtimeTools),
        tools: runtimeTools,
        outputType: routineExecutionSchema,
        instructions: buildRoutineInstructions(
            name,
            routineInstructions,
            timezone,
            Boolean(desktopTool)
        ),
    });

    let input: string | RunState<any, any> = "Run the approved routine now.";
    let tokensBefore = 0;

    if (p.resume) {
        const state = await RunState.fromString(agent, p.resume);
        state.getInterruptions().forEach((interruption) => state.approve(interruption));
        // L'état repris embarque l'usage déjà compté : on ne compte que le delta.
        tokensBefore = tokensUsedBy({ state });
        input = state;
    }

    const routineResult = await run(agent, input as any, {
        maxTurns: desktopTool ? 30 : 12,
        ...(p.signal ? { signal: p.signal } : {}),
    });

    await recordTokens(userEmail, tokensUsedBy(routineResult) - tokensBefore);

    if (routineResult?.interruptions && routineResult.interruptions.length > 0) {
        return {
            kind: "paused",
            state: routineResult.state.toString(),
            actions: routineResult.interruptions.map((interruption) => ({
                tool: interruption.name ?? "External action",
                arguments: interruption.arguments ?? "{}",
            })),
        };
    }

    if (!routineResult?.finalOutput) {
        throw new Error(
            "The routine execution did not return a result"
        );
    }

    return { kind: "done", result: routineExecutionSchema.parse(routineResult.finalOutput) };
};

/** Exécution sans validation possible (tâches VM) : une pause n'a pas de sens ici. */
export const executeRoutine = async (
    name: string,
    routineInstructions: string,
    tools: any[],
    timezone: string,
    vmDesktopContext: VmDesktopContext | null = null,
    userEmail: string
) => {
    const outcome = await runRoutineAgent({ name, routineInstructions, tools, timezone, vmDesktopContext, userEmail });
    if (outcome.kind === "paused") {
        throw new Error("This run needs a manual approval, which is not supported here.");
    }
    return outcome.result;
};
