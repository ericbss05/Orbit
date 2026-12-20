
import { z } from "zod";

export const toolSuggestionSchema = z.object({
  slug: z.string(),
  reason: z.string(),
  description: z.string(),
  name: z.string(),
  icon: z.string(),
  isConnected: z.boolean(),
  isEnabled: z.boolean()
})

export const routineSchema = z.object({
  name: z.string(),
  goal: z.string(),

  // Generated for this routine only.
  instructions: z.string(),

  schedule: z.object({
    startDate: z.string(), // YYYY-MM-DD
    time: z.string(),      // HH:mm
    timezone: z.string(),  // America/New_York
    frequency: z.enum(["once", "daily", "weekly", "monthly"]),
    weekDays: z.array(
      z.enum(["MO", "TU", "WE", "TH", "FR", "SA", "SU"]),
    ),
  }),

  tools: z.array(toolSuggestionSchema),

  // Actions (slugs Composio) que la routine prévoit d'utiliser, pour proposer la validation manuelle du niveau 2.
  expectedActions: z.array(z.string()).default([]),
  // Choix de l'utilisateur : valider à la main les actions de niveau 2 pendant l'exécution.
  manualApproval: z.boolean().default(false),
});

// Équipe proposée par un agent : rien n'est créé tant que l'utilisateur n'a pas
// approuvé la carte. `description` est le prompt système du sous-agent.
export const teamAgentSchema = z.object({
  name: z.string(),
  description: z.string(),
  avatarSeed: z.string(),
  avatarColor: z.string(),
  // Pourquoi ces outils (et pas les autres) pour ce rôle.
  toolsReason: z.string(),
  toolSlugs: z.array(z.string()),
});

export const teamProposalSchema = z.object({
  channelName: z.string(),
  mainAgentIndex: z.number(),
  agents: z.array(teamAgentSchema),
  // Renseigné par le serveur ; toujours null côté modèle.
  workflowId: z.string().nullable().default(null),
});

// Recherche web effectuée pendant la réponse : renseignée par le serveur uniquement
// (le modèle ne voit pas ce champ, cf. modelResponseSchema).
export const webSearchInfoSchema = z.object({
  queries: z.array(z.string()),
  sources: z.array(z.object({
    title: z.string(),
    url: z.string(),
    domain: z.string(),
    snippet: z.string(),
    publishedDate: z.string().nullable(),
  })),
  quota: z.object({ used: z.number(), limit: z.number() }),
  quotaReached: z.boolean(),
});

// Plan d'exécution en arrière-plan pour une demande complexe. Rien ne démarre
// avant l'approbation de l'utilisateur.
export const planStepSchema = z.object({
  title: z.string(),
  instructions: z.string(),
  toolSlugs: z.array(z.string()),
  usesWebSearch: z.boolean(),
});

export const planSchema = z.object({
  title: z.string(),
  goal: z.string(),
  steps: z.array(planStepSchema),
  // Renseigné par le serveur ; toujours null côté modèle.
  planId: z.string().nullable().default(null),
});

// Fichiers envoyés par l'agent avec sa réponse (images, vidéos, documents…) : renseignés par le serveur.
export const attachmentInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  kind: z.enum(["image", "audio", "video", "document", "other"]),
});

export const agentResponseSchema = z.object({
  type: z.enum(["message", "tool_connection", "clarification", "confirmation", "routine"]),
  intent: z.enum(["conversation", "immediate_action", "routine"]),
  message: z.string(),
  questions: z.array(z.object({
    id: z.string(),
    question: z.string(),
    options: z.array(z.object({
      label: z.string(),
      value: z.string(),
      description: z.string(),
    })).default([]),
  })),
  suggestedTools: z.array(toolSuggestionSchema).default([]),
  routine: routineSchema.nullable(),
  confirmation: z.object({
    workflowId: z.string(),
    title: z.string(),
    description: z.string(),
    actions: z.array(z.object({
      tool: z.string(),
      summary: z.string(),
      // Niveau d'autorisation (1 libre, 2 autorisation, 3 strict) et libellé lisible ; null = outil non classé.
      level: z.number().nullable().default(null),
      label: z.string().nullable().default(null),
    })),
    // « connection » : l'exécution est en pause jusqu'à la connexion des outils de connectTools.
    kind: z.enum(["approval", "connection"]).default("approval"),
    connectTools: z.array(toolSuggestionSchema).default([]),
    // Vrai si toutes les actions sont de niveau 2 : « toujours oui pour cette mission » est proposé.
    canAlwaysApprove: z.boolean().default(false),
  }).nullable().default(null),
  teamProposal: teamProposalSchema.nullable().default(null),
  plan: planSchema.nullable().default(null),
  webSearch: webSearchInfoSchema.nullable().default(null),
  attachments: z.array(attachmentInfoSchema).default([]),
});

/** Schéma de sortie exposé au modèle : sans les champs remplis par le serveur. */
export const modelResponseSchema = agentResponseSchema.omit({ webSearch: true, attachments: true });

export type AgentPlan = z.infer<typeof planSchema>;
export type PlanStep = z.infer<typeof planStepSchema>;
export type WebSearchInfoData = z.infer<typeof webSearchInfoSchema>;
export type TeamProposal = z.infer<typeof teamProposalSchema>;
export type AgentResponse = z.infer<typeof agentResponseSchema>;
export type RoutineDraft = z.infer<typeof routineSchema>;
export type ToolSuggestion = z.infer<typeof toolSuggestionSchema>;
