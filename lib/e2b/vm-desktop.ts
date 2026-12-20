import { Sandbox } from "@e2b/desktop"
import { and, count, eq } from "drizzle-orm"
import { AgentConfig, ChannelAgents, Channels, db } from "@/db"
import { SHARED_COMPUTER_MIN_AGENTS } from "@/lib/e2b/shared-computer"

export const VM_INACTIVITY_TIMEOUT_MS = 2 * 60 * 1000

const sandboxOptions = {
  timeoutMs: VM_INACTIVITY_TIMEOUT_MS,
  lifecycle: {
    onTimeout: "pause" as const,
    autoResume: true,
  },
  resolution: [1280, 800] as [number, number],
  metadata: {
    app: "grok-bot-agent-clone",
    feature: "agent-vm-desktop",
  },
}

export function isE2BConfigured() {
  return Boolean(process.env.E2B_API_KEY)
}

export async function createDesktopSandbox(agentId: string, userEmail: string) {
  return Sandbox.create({
    ...sandboxOptions,
    metadata: {
      ...sandboxOptions.metadata,
      agentId,
      userEmail,
    },
  })
}

export async function connectDesktopSandbox(sandboxId: string) {
  return Sandbox.connect(sandboxId, sandboxOptions)
}

/** Un channel de 2 agents ou plus partage un ordinateur commun ; sinon chacun garde le sien. */

export type ComputerOwner = { kind: "agent"; agentId: string } | { kind: "channel"; channelId: string }

export async function resolveComputerOwner(agentId: string, userEmail: string, channelId?: string | null): Promise<ComputerOwner> {
  if (channelId) {
    const [channel] = await db.select({ id: Channels.id }).from(Channels)
      .where(and(eq(Channels.id, channelId), eq(Channels.userEmail, userEmail))).limit(1)
    if (channel) {
      const [{ value }] = await db.select({ value: count() }).from(ChannelAgents).where(eq(ChannelAgents.channelId, channelId))
      if (value >= SHARED_COMPUTER_MIN_AGENTS) return { kind: "channel", channelId }
    }
  }
  return { kind: "agent", agentId }
}

export async function readComputer(owner: ComputerOwner, userEmail: string) {
  if (owner.kind === "channel") {
    const [row] = await db.select().from(Channels)
      .where(and(eq(Channels.userEmail, userEmail), eq(Channels.id, owner.channelId))).limit(1)
    return row ?? null
  }
  const [row] = await db.select().from(AgentConfig)
    .where(and(eq(AgentConfig.userEmail, userEmail), eq(AgentConfig.agentId, owner.agentId))).limit(1)
  return row ?? null
}

export type ComputerState = {
  e2bSandboxId?: string | null
  e2bSandboxStatus?: string | null
  e2bLastActiveAt?: Date | null
  e2bPausedAt?: Date | null
}

export async function writeComputer(owner: ComputerOwner, userEmail: string, values: ComputerState) {
  if (owner.kind === "channel") {
    const [row] = await db.update(Channels).set(values)
      .where(and(eq(Channels.userEmail, userEmail), eq(Channels.id, owner.channelId))).returning()
    return row
  }
  const [row] = await db.update(AgentConfig).set(values)
    .where(and(eq(AgentConfig.userEmail, userEmail), eq(AgentConfig.agentId, owner.agentId))).returning()
  return row
}

/** Ordinateur de l'agent, ou celui du groupe quand la conversation se passe dans un channel de plusieurs agents. */
export async function getOrCreateDesktopSandbox(agentId: string, userEmail: string, channelId?: string | null) {
  const owner = await resolveComputerOwner(agentId, userEmail, channelId)
  const row = await readComputer(owner, userEmail)

  if (!row) {
    throw new Error(owner.kind === "channel" ? "Channel not found" : "Agent not found")
  }

  let desktop: Sandbox
  try {
    desktop = row.e2bSandboxId
      ? await connectDesktopSandbox(row.e2bSandboxId)
      : await createDesktopSandbox(owner.kind === "channel" ? `channel:${owner.channelId}` : agentId, userEmail)
  } catch (error) {
    await writeComputer(owner, userEmail, { e2bSandboxStatus: row.e2bSandboxId ? "paused" : "inactive" })
    throw error
  }

  await writeComputer(owner, userEmail, {
    e2bSandboxId: desktop.sandboxId,
    e2bSandboxStatus: "active",
    e2bLastActiveAt: new Date(),
    e2bPausedAt: null,
  })

  return desktop
}

/** Détruit l'ordinateur d'un groupe supprimé (au mieux : une erreur n'empêche pas la suppression). */
export async function killDesktopSandbox(sandboxId: string) {
  try {
    await Sandbox.kill(sandboxId)
  } catch (error) {
    console.error("Unable to kill desktop sandbox", error)
  }
}

export async function pauseDesktopSandbox(sandboxId: string) {
  return Sandbox.betaPause(sandboxId)
}

export async function getDesktopSandboxInfo(sandboxId: string) {
  return Sandbox.getInfo(sandboxId)
}

export async function getDesktopStreamUrl(desktop: Sandbox) {
  try {
    await desktop.stream.stop()
  } catch {
    // It is fine if there was no previous stream in this resumed process.
  }

  await desktop.stream.start({ requireAuth: true })
  const authKey = desktop.stream.getAuthKey()

  return desktop.stream.getUrl({
    authKey,
    autoConnect: true,
    resize: "scale",
  })
}
