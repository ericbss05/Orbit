import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, varchar, vector } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name"),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  credits: integer('credits').default(5)
});

export const AgentConfig = pgTable('agentConfig', {
  id: serial('id').primaryKey(),
  agentId: varchar('agentId').notNull().unique(),
  name: varchar('name').notNull(),
  description: text('description'),
  agentImage: text('agentImage'),
  tools: jsonb('tools'),
  // Outils (slugs du catalogue) que cet agent a le droit d'utiliser. Null = tous les outils connectés.
  toolAllowlist: jsonb('toolAllowlist'),
  // Renseigné pour un sous-agent : l'agent qui l'a créé via une équipe. Un sous-agent
  // n'est pas un agent à part entière (pas de channel par défaut, rangé sous son parent).
  parentAgentId: varchar('parentAgentId'),
  composioSessionId: varchar('composioSessionId'),
  e2bSandboxId: varchar('e2bSandboxId'),
  e2bSandboxStatus: varchar('e2bSandboxStatus', { length: 32 }).default('inactive'),
  e2bLastActiveAt: timestamp("e2b_last_active_at", { withTimezone: true }),
  e2bPausedAt: timestamp("e2b_paused_at", { withTimezone: true }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  userEmail: text('userEmail').notNull().references(() => users.email)
})

export const Tools = pgTable('tools', {
  id: serial('id').primaryKey(),
  name: varchar('name').notNull(),
  slug: varchar('slug').notNull(),
  description: text("description").notNull(),
  icon: text("icon").notNull(),
  category: varchar("category", { length: 100 }).default("General"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

// Routines store the user's recurring instructions for an agent. The `schedule`
// and `tools` columns are JSON so the UI can evolve schedule settings and tool
// selections without requiring a migration for every small shape change.
export const Routines = pgTable("routines", {
  id: varchar("id").primaryKey(),
  agentId: varchar("agent_id")
    .notNull()
    .references(() => AgentConfig.agentId),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email),
  messageId: varchar("message_id").unique(),
  // Routine d'un groupe (channel) : indépendante des routines personnelles de l'agent. `agentId` est alors l'agent
  // qui l'exécute au nom du groupe, avec l'ordinateur commun.
  channelId: varchar("channel_id").references(() => Channels.id, { onDelete: "cascade" }),

  name: varchar("name").notNull(),
  goal: text("goal").notNull(),
  instructions: text("instructions").notNull(),
  schedule: jsonb("schedule").notNull(),
  tools: jsonb("tools").notNull(),

  // Valider à la main les actions de niveau 2 (outils classés) pendant l'exécution ; le niveau 3 l'est toujours.
  manualApproval: boolean("manual_approval").default(false).notNull(),

  isActive: boolean("is_active").default(true).notNull(),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// Each scheduled run gets its own execution row. The unique index prevents the
// same routine from being queued twice for the same scheduled timestamp.
export const RoutineExecutions = pgTable("routine_executions", {
  id: varchar("id").primaryKey(),
  routineId: varchar("routine_id")
    .notNull()
    .references(() => Routines.id, { onDelete: "cascade" }),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  status: varchar("status", { length: 32 }).default("queued").notNull(),
  result: jsonb("result"),
  error: text("error"),
  attempts: integer("attempts").default(0).notNull(),
  queuedAt: timestamp("queued_at", { withTimezone: true }).defaultNow().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("routine_executions_routine_scheduled_unique").on(
    table.routineId,
    table.scheduledFor
  ),
  index("routine_executions_status_scheduled_idx").on(
    table.status,
    table.scheduledFor
  ),
]);

// The chat history table keeps the latest conversation state per agent and user.
// It is optimized for quickly resuming the workspace rather than storing an
// append-only transcript of every message.
export const AgentChatHistory = pgTable("agent_chat_history", {
  id: varchar("id").primaryKey(),
  agentId: varchar("agent_id")
    .notNull()
    .references(() => AgentConfig.agentId, { onDelete: "cascade" }),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  timezone: varchar("timezone", { length: 128 }),
  editingRoutineId: varchar("editing_routine_id"),
  latestUserMessage: text("latest_user_message"),
  agentMessage: text("agent_message"),
  requestMessages: jsonb("request_messages").notNull(),
  response: jsonb("response"),
  toolCards: jsonb("tool_cards"),
  status: varchar("status", { length: 32 }).default("completed").notNull(),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("agent_chat_history_agent_user_unique").on(
    table.agentId,
    table.userEmail
  ),
  index("agent_chat_history_agent_updated_idx").on(
    table.agentId,
    table.updatedAt
  ),
  index("agent_chat_history_user_updated_idx").on(
    table.userEmail,
    table.updatedAt
  ),
]);

// Workflow state tracks long-running connected-tool flows, including Composio
// connection requests that may need the user to finish OAuth in the browser.
export const AgentWorkflows = pgTable("agent_workflows", {
  id: varchar("id").primaryKey(),
  agentId: varchar("agent_id")
    .notNull()
    .references(() => AgentConfig.agentId),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email),
  status: varchar("status", { length: 32 }).notNull(),
  state: jsonb("state").notNull(),
  connectionRequestId: varchar("connection_request_id"),
  decision: varchar("decision", { length: 16 }), // "approved" | "rejected" | null
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});


// Un projet réunit une description, des instructions, des documents, des agents et ses propres channels.
export const Projects = pgTable("projects", {
  id: varchar("id").primaryKey(),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  name: varchar("name").notNull(),
  description: text("description"),
  // Instructions communes à tous les agents, dans les channels du projet.
  instructions: text("instructions"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("projects_user_idx").on(table.userEmail),
]);

// Agents invités dans un projet : ils ne voient ses documents que dans les channels du projet.
export const ProjectAgents = pgTable("project_agents", {
  projectId: varchar("project_id")
    .notNull()
    .references(() => Projects.id, { onDelete: "cascade" }),
  agentId: varchar("agent_id")
    .notNull()
    .references(() => AgentConfig.agentId, { onDelete: "cascade" }),
  addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.projectId, table.agentId] }),
]);

// Channels are conversation spaces, independent from agents. A channel can
// host one or several agents, and the same agent can live in many channels
// (many-to-many through `channel_agents`).
export const Channels = pgTable("channels", {
  id: varchar("id").primaryKey(),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  name: varchar("name").notNull(),
  description: text("description"),
  // Agent principal : répond quand personne n'est désigné ni plus qualifié.
  // Null = premier agent du channel.
  mainAgentId: varchar("main_agent_id"),
  // Channel appartenant à un projet : ses agents sont ceux du projet, et les documents du projet y sont visibles.
  projectId: varchar("project_id").references(() => Projects.id, { onDelete: "cascade" }),
  // Ordinateur sandboxé commun du groupe (utilisé quand le channel réunit au moins 2 agents).
  e2bSandboxId: varchar("e2b_sandbox_id"),
  e2bSandboxStatus: varchar("e2b_sandbox_status", { length: 32 }).default("inactive"),
  e2bLastActiveAt: timestamp("e2b_last_active_at", { withTimezone: true }),
  e2bPausedAt: timestamp("e2b_paused_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("channels_user_idx").on(table.userEmail),
  index("channels_project_idx").on(table.projectId),
]);

export const ChannelAgents = pgTable("channel_agents", {
  channelId: varchar("channel_id")
    .notNull()
    .references(() => Channels.id, { onDelete: "cascade" }),
  agentId: varchar("agent_id")
    .notNull()
    .references(() => AgentConfig.agentId, { onDelete: "cascade" }),
  // Order of arrival: the first member is the default responder.
  position: integer("position").default(0).notNull(),
  addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.channelId, table.agentId] }),
  index("channel_agents_agent_idx").on(table.agentId),
]);

// Latest transcript of a channel (same storage model as agent_chat_history).
// Agent messages carry the `agentId` that produced them.
export const ChannelChatHistory = pgTable("channel_chat_history", {
  id: varchar("id").primaryKey(),
  channelId: varchar("channel_id")
    .notNull()
    .references(() => Channels.id, { onDelete: "cascade" }),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  timezone: varchar("timezone", { length: 128 }),
  messages: jsonb("messages").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("channel_chat_history_channel_unique").on(table.channelId),
]);


// Plans d'exécution en arrière-plan (demandes complexes). Créés « pending_approval »
// par l'agent, lancés via Inngest uniquement après approbation de l'utilisateur.
export const AgentPlans = pgTable("agent_plans", {
  id: varchar("id").primaryKey(),
  agentId: varchar("agent_id")
    .notNull()
    .references(() => AgentConfig.agentId, { onDelete: "cascade" }),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  // Channel d'origine : le résultat y est posté. Null = chat direct avec l'agent.
  channelId: varchar("channel_id"),
  timezone: varchar("timezone", { length: 128 }),
  title: text("title").notNull(),
  goal: text("goal").notNull(),
  steps: jsonb("steps").notNull(),
  // pending_approval | queued | running | completed | failed | cancelled
  status: varchar("status", { length: 32 }).default("pending_approval").notNull(),
  stepResults: jsonb("step_results").default([]).notNull(),
  summary: text("summary"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  index("agent_plans_user_status_idx").on(table.userEmail, table.status),
  index("agent_plans_agent_idx").on(table.agentId),
]);

// Compteurs d'usage quotidiens (UTC) par utilisateur : requêtes, routines, recherches web, plans.
// Incrémentés de façon atomique en base, donc fiables en serverless et multi-instances.
export const UsageCounters = pgTable("usage_counters", {
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  day: varchar("day", { length: 10 }).notNull(), // YYYY-MM-DD (UTC)
  requests: integer("requests").default(0).notNull(),
  routines: integer("routines").default(0).notNull(),
  searches: integer("searches").default(0).notNull(),
  plans: integer("plans").default(0).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.userEmail, table.day] }),
]);

// Mémoire à long terme d'un agent : faits durables sur l'utilisateur, retrouvés par similarité sémantique
// (pgvector, distance cosinus). Dimension 1536 = text-embedding-3-small.
export const AgentMemories = pgTable("agent_memories", {
  id: varchar("id").primaryKey(),
  agentId: varchar("agent_id")
    .notNull()
    .references(() => AgentConfig.agentId, { onDelete: "cascade" }),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  content: text("content").notNull(),
  embedding: vector("embedding", { dimensions: 1536 }).notNull(),
  source: varchar("source", { length: 10 }).default("auto").notNull(), // "auto" (extrait) | "user" (ajouté à la main)
  recallCount: integer("recall_count").default(0).notNull(),
  lastRecalledAt: timestamp("last_recalled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("agent_memories_agent_user_idx").on(table.agentId, table.userEmail),
  index("agent_memories_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
]);

// Dernière ouverture d'une conversation (agent ou channel) : sert au point bleu « message non lu ».
export const ConversationReads = pgTable("conversation_reads", {
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 10 }).notNull(), // "agent" | "channel"
  targetId: varchar("target_id").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.userEmail, table.kind, table.targetId] }),
]);

// Consommation de tokens par fenêtre : « session » (5 h) et « week » (7 jours). La fenêtre démarre à la
// première utilisation après l'expiration de la précédente ; le compteur repart de zéro quand elle expire.
export const TokenWindows = pgTable("token_windows", {
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 10 }).notNull(), // "session" | "week"
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  tokens: bigint("tokens", { mode: "number" }).default(0).notNull(),
}, (table) => [
  primaryKey({ columns: [table.userEmail, table.kind] }),
]);

// Fichiers échangés dans les conversations (stockés dans Cloudflare R2). Une ligne par fichier :
// envoyé par l'utilisateur (source "user") ou produit par un agent (source "agent").
export const Attachments = pgTable("attachments", {
  id: varchar("id").primaryKey(),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  // Agent qui a produit le fichier (source "agent").
  agentId: varchar("agent_id"),
  source: varchar("source", { length: 16 }).notNull(), // user | agent
  key: text("key").notNull(), // clé de l'objet dans le bucket R2
  name: text("name").notNull(),
  mime: varchar("mime", { length: 255 }).notNull(),
  size: integer("size").notNull(),
  kind: varchar("kind", { length: 16 }).notNull(), // image | audio | video | document | other
  status: varchar("status", { length: 16 }).default("pending").notNull(), // pending | ready
  // Transcription (audio/vidéo), calculée une fois à la demande puis réutilisée.
  transcript: text("transcript"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("attachments_user_idx").on(table.userEmail, table.createdAt),
  uniqueIndex("attachments_key_unique").on(table.key),
]);

// Documents donnés en contexte à l'IA. Portée : « agent » (cet agent seulement, partout), « channel » (ce channel
// seulement) ou « project » (les channels du projet). `scopeId` désigne l'agent, le channel ou le projet.
export const ContextDocuments = pgTable("context_documents", {
  id: varchar("id").primaryKey(),
  userEmail: text("user_email")
    .notNull()
    .references(() => users.email, { onDelete: "cascade" }),
  scopeKind: varchar("scope_kind", { length: 10 }).notNull(), // agent | channel | project
  scopeId: varchar("scope_id").notNull(),
  name: text("name").notNull(),
  mime: varchar("mime", { length: 255 }).notNull(),
  size: integer("size").notNull(),
  // Fichier d'origine dans Cloudflare R2 (téléchargement, suppression).
  key: text("key").notNull(),
  // Texte extrait (lecture intégrale à la demande de l'agent). Les passages indexés vivent dans Pinecone.
  content: text("content").notNull(),
  // Nombre de passages indexés dans Pinecone (ids « documentId:0 » … « documentId:n-1 »).
  chunkCount: integer("chunk_count").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("context_documents_scope_idx").on(table.scopeKind, table.scopeId),
]);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
