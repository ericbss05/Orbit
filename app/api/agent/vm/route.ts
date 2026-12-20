import { getServerSession } from "next-auth"
import { NextRequest, NextResponse } from "next/server"
import { authOptions } from "../../auth/[...nextauth]/route"
import {
  connectDesktopSandbox,
  createDesktopSandbox,
  getDesktopSandboxInfo,
  getDesktopStreamUrl,
  isE2BConfigured,
  pauseDesktopSandbox,
  readComputer,
  writeComputer,
  type ComputerOwner,
  type ComputerState,
} from "@/lib/e2b/vm-desktop"

type VmAction = "activate" | "pause" | "status"

/**
 * Cible de la requête : l'ordinateur d'un agent (`agentId`) ou l'ordinateur commun d'un groupe (`channelId`).
 * `readComputer` filtre par propriétaire : une cible qui n'est pas à l'utilisateur renvoie null.
 */
async function resolveTarget(input: { agentId?: unknown; channelId?: unknown }, userEmail: string) {
  const owner: ComputerOwner | null =
    typeof input.channelId === "string" && input.channelId
      ? { kind: "channel", channelId: input.channelId }
      : typeof input.agentId === "string" && input.agentId
        ? { kind: "agent", agentId: input.agentId }
        : null
  if (!owner) return null
  const row = await readComputer(owner, userEmail)
  return row ? { owner, row } : null
}

function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
}

function missingApiKey() {
  return NextResponse.json(
    {
      error: "E2B API key is not configured",
      configured: false,
      env: "E2B_API_KEY",
    },
    { status: 503 }
  )
}

type Row = NonNullable<Awaited<ReturnType<typeof readComputer>>>

// Le payload garde le nom `agentConfig` pour l'ordinateur d'un agent (le client y relit l'état) ; un groupe renvoie `channel`.
const withRow = (owner: ComputerOwner, row: Row | undefined) =>
  row ? (owner.kind === "channel" ? { channel: row } : { agentConfig: row }) : {}

async function status(owner: ComputerOwner, row: Row, userEmail: string) {
  if (!isE2BConfigured()) {
    return NextResponse.json({ configured: false, sandboxId: row.e2bSandboxId, status: "unconfigured", env: "E2B_API_KEY" })
  }

  if (!row.e2bSandboxId) {
    return NextResponse.json({ configured: true, sandboxId: null, status: "inactive" })
  }

  try {
    const info = await getDesktopSandboxInfo(row.e2bSandboxId)
    const state = info.state === "running" ? "active" : info.state

    if (state !== row.e2bSandboxStatus) {
      await writeComputer(owner, userEmail, {
        e2bSandboxStatus: state,
        e2bPausedAt: state === "paused" ? new Date() : row.e2bPausedAt,
      })
    }

    return NextResponse.json({
      configured: true,
      sandboxId: row.e2bSandboxId,
      status: state,
      endAt: info.endAt,
      lastActiveAt: row.e2bLastActiveAt,
      pausedAt: state === "paused" ? row.e2bPausedAt : null,
    })
  } catch (error) {
    await writeComputer(owner, userEmail, { e2bSandboxStatus: "inactive" })

    return NextResponse.json({
      configured: true,
      sandboxId: row.e2bSandboxId,
      status: "inactive",
      error: error instanceof Error ? error.message : "Unable to read VM status",
    })
  }
}

export async function GET(req: NextRequest) {
  const userEmail = (await getServerSession(authOptions))?.user?.email
  if (!userEmail) return unauthorized()

  const { searchParams } = new URL(req.url)
  const target = await resolveTarget({ agentId: searchParams.get("agentId"), channelId: searchParams.get("channelId") }, userEmail)
  if (!target) return NextResponse.json({ error: "agentId or channelId is required (and must be yours)" }, { status: 404 })

  return status(target.owner, target.row, userEmail)
}

export async function POST(req: NextRequest) {
  const userEmail = (await getServerSession(authOptions))?.user?.email
  if (!userEmail) return unauthorized()

  const body = await req.json()
  const action = body.action as VmAction | undefined

  if (!action || !["activate", "pause", "status"].includes(action)) {
    return NextResponse.json({ error: "Invalid VM action" }, { status: 400 })
  }

  const target = await resolveTarget(body, userEmail)
  if (!target) return NextResponse.json({ error: "agentId or channelId is required (and must be yours)" }, { status: 404 })
  const { owner, row } = target

  if (!isE2BConfigured()) return missingApiKey()

  if (action === "status") return status(owner, row, userEmail)

  if (action === "pause") {
    if (!row.e2bSandboxId) {
      return NextResponse.json({ configured: true, sandboxId: null, status: "inactive" })
    }

    await pauseDesktopSandbox(row.e2bSandboxId)
    const pausedAt = new Date()
    const updated = await writeComputer(owner, userEmail, { e2bSandboxStatus: "paused", e2bPausedAt: pausedAt })

    return NextResponse.json({
      configured: true,
      sandboxId: row.e2bSandboxId,
      status: "paused",
      pausedAt,
      ...withRow(owner, updated),
    })
  }

  let desktop

  try {
    desktop = row.e2bSandboxId
      ? await connectDesktopSandbox(row.e2bSandboxId)
      : await createDesktopSandbox(owner.kind === "channel" ? `channel:${owner.channelId}` : owner.agentId, userEmail)
  } catch (error) {
    await writeComputer(owner, userEmail, { e2bSandboxStatus: row.e2bSandboxId ? "paused" : "inactive" })

    return NextResponse.json(
      {
        configured: true,
        sandboxId: row.e2bSandboxId,
        status: row.e2bSandboxId ? "paused" : "inactive",
        error: error instanceof Error ? error.message : "Unable to reconnect to the saved VM desktop.",
      },
      { status: 502 }
    )
  }

  const streamUrl = await getDesktopStreamUrl(desktop)
  const values: ComputerState = {
    e2bSandboxId: desktop.sandboxId,
    e2bSandboxStatus: "active",
    e2bLastActiveAt: new Date(),
    e2bPausedAt: null,
  }
  const updated = await writeComputer(owner, userEmail, values)

  return NextResponse.json({
    configured: true,
    sandboxId: desktop.sandboxId,
    status: "active",
    streamUrl,
    lastActiveAt: values.e2bLastActiveAt,
    ...withRow(owner, updated),
  })
}
