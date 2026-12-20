"use client"

import { Check, Loader2, Shuffle, Star, Trash2, Users, X } from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import axios from "axios"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { AgentOrb } from "@/components/custom/AgentOrb"
import { AVATAR_COLORS, buildAvatarUrl } from "@/lib/avatar"
import type { TeamProposal } from "@/lib/openai/agent-response-schema"
import { cn } from "@/lib/utils"

type CatalogTool = { slug: string; name: string; isConnected: boolean }
type Status = "loading" | "pending" | "creating" | "created" | "cancelled"

/**
 * Proposition d'équipe faite par un agent. Tout est modifiable ici ; rien
 * n'existe tant que l'utilisateur n'a pas cliqué sur « Create team ».
 */
export function TeamProposalCard({ proposal, agentId }: { proposal: TeamProposal; agentId: string }) {
  const [team, setTeam] = useState(proposal)
  const [status, setStatus] = useState<Status>("loading")
  const [channelId, setChannelId] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<CatalogTool[]>([])
  const workflowId = proposal.workflowId

  useEffect(() => {
    if (!workflowId) return setStatus("cancelled")
    let cancelled = false
    axios
      .get("/api/agent/workflows", { params: { workflowId } })
      .then(({ data }) => {
        if (cancelled) return
        if (data.status === "completed") {
          setChannelId(data.result?.channelId ?? null)
          setStatus("created")
        } else {
          setStatus(data.status === "pending_approval" ? "pending" : "cancelled")
        }
      })
      .catch(() => !cancelled && setStatus("cancelled"))
    return () => {
      cancelled = true
    }
  }, [workflowId])

  useEffect(() => {
    if (status !== "pending" || !agentId) return
    axios
      .get<{ tools: CatalogTool[] }>("/api/tools/status", { params: { agentId } })
      .then(({ data }) => setCatalog(data.tools))
      .catch(() => setCatalog([]))
  }, [status, agentId])

  const updateAgent = (index: number, patch: Partial<TeamProposal["agents"][number]>) =>
    setTeam((t) => ({ ...t, agents: t.agents.map((a, i) => (i === index ? { ...a, ...patch } : a)) }))

  const removeAgent = (index: number) =>
    setTeam((t) => ({
      ...t,
      agents: t.agents.filter((_, i) => i !== index),
      mainAgentIndex:
        t.mainAgentIndex === index ? 0 : t.mainAgentIndex > index ? t.mainAgentIndex - 1 : t.mainAgentIndex,
    }))

  const toggleTool = (index: number, slug: string) => {
    const current = team.agents[index].toolSlugs
    updateAgent(index, {
      toolSlugs: current.includes(slug) ? current.filter((s) => s !== slug) : [...current, slug],
    })
  }

  const approve = async () => {
    if (!workflowId) return
    setStatus("creating")
    try {
      const { data } = await axios.post<{ channelId: string }>("/api/agent/team", { workflowId, team })
      setChannelId(data.channelId)
      setStatus("created")
      window.dispatchEvent(new Event("channels-changed"))
    } catch (error) {
      setStatus("pending")
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error
      toast.add({ type: "error", title: "Unable to create the team", description: message })
    }
  }

  const cancel = async () => {
    if (!workflowId) return
    try {
      await axios.post("/api/agent/workflows", { workflowId, approved: false })
    } catch {
      // Déjà décidée ailleurs : on affiche quand même l'état annulé.
    }
    setStatus("cancelled")
  }

  if (status === "loading") return null
  const editable = status === "pending" || status === "creating"
  const busy = status === "creating"

  return (
    <section className={cn("space-y-3 rounded-2xl border bg-card px-4 py-3.5", !editable && "opacity-90")}>
      <div className="flex items-center gap-2">
        <Users className="size-4 shrink-0 text-muted-foreground" />
        {editable ? (
          <Input
            aria-label="Channel name"
            value={team.channelName}
            maxLength={80}
            disabled={busy}
            onChange={(e) => setTeam((t) => ({ ...t, channelName: e.target.value }))}
            className="h-8 font-medium"
          />
        ) : (
          <p className="text-sm font-medium">#{team.channelName}</p>
        )}
      </div>

      <ul className="space-y-3">
        {team.agents.map((agent, index) => {
          const isMain = index === team.mainAgentIndex
          return (
            <li key={index} className="space-y-2 rounded-xl border bg-background p-3">
              <div className="flex items-center gap-2">
                <AgentOrb agent={{ name: agent.name, agentImage: buildAvatarUrl(agent.avatarSeed, agent.avatarColor) }} size={36} />
                {editable ? (
                  <>
                    <Input
                      aria-label="Agent name"
                      value={agent.name}
                      maxLength={60}
                      disabled={busy}
                      onChange={(e) => updateAgent(index, { name: e.target.value })}
                      className="h-8"
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 shrink-0"
                      aria-label="New logo"
                      title="New logo"
                      disabled={busy}
                      onClick={() =>
                        updateAgent(index, {
                          avatarSeed: crypto.randomUUID().slice(0, 8),
                          avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
                        })
                      }
                    >
                      <Shuffle className="size-3.5" />
                    </Button>
                    {team.agents.length > 1 && (
                      <>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8 shrink-0"
                          aria-label={`Make ${agent.name} the main agent`}
                          title="Main agent"
                          disabled={busy}
                          onClick={() => setTeam((t) => ({ ...t, mainAgentIndex: index }))}
                        >
                          <Star className={cn("size-3.5", isMain && "fill-current")} />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8 shrink-0"
                          aria-label={`Remove ${agent.name}`}
                          disabled={busy}
                          onClick={() => removeAgent(index)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </>
                    )}
                  </>
                ) : (
                  <p className="text-sm font-medium">
                    {agent.name}
                    {isMain && team.agents.length > 1 && <span className="ml-1 text-muted-foreground">★ main</span>}
                  </p>
                )}
              </div>

              {editable ? (
                <Textarea
                  aria-label={`System prompt of ${agent.name}`}
                  value={agent.description}
                  maxLength={6000}
                  disabled={busy}
                  onChange={(e) => updateAgent(index, { description: e.target.value })}
                  className="min-h-28 resize-y bg-background text-xs leading-5"
                />
              ) : (
                <p className="line-clamp-3 text-xs leading-5 text-muted-foreground">{agent.description}</p>
              )}

              {agent.toolsReason && (
                <p className="text-[11px] leading-4 text-muted-foreground">Tools: {agent.toolsReason}</p>
              )}

              <div className="flex flex-wrap gap-1.5">
                {editable ? (
                  <>
                    {(catalog.length > 0
                      ? catalog
                      : agent.toolSlugs.map((slug) => ({ slug, name: slug, isConnected: false }))
                    ).map((tool) => {
                      const on = agent.toolSlugs.includes(tool.slug)
                      return (
                        <button
                          key={tool.slug}
                          type="button"
                          aria-pressed={on}
                          disabled={busy}
                          onClick={() => toggleTool(index, tool.slug)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
                            on ? "border-foreground/40 bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
                          )}
                        >
                          {on && <Check className="size-3" />}
                          {tool.name}
                          {on && !tool.isConnected && catalog.length > 0 && (
                            <span title="Not connected yet" className="text-amber-600">
                              •
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </>
                ) : agent.toolSlugs.length > 0 ? (
                  agent.toolSlugs.map((slug) => (
                    <span key={slug} className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground">
                      {slug}
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-muted-foreground">No tools</span>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {editable && (
        <p className="text-[11px] leading-4 text-muted-foreground">
          Nothing is created until you approve. A • marks a tool that is not connected yet: connect it from the
          Marketplace. You can edit everything later in each agent&apos;s settings.
        </p>
      )}

      <div className="flex items-center justify-end gap-2">
        {status === "created" ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Check className="size-3.5" /> Created
            </span>
            {channelId && (
              <Button size="sm" nativeButton={false} className="rounded-full px-4" render={<Link href={`/workspace/channels/${encodeURIComponent(channelId)}`} />}>
                Open channel
              </Button>
            )}
          </>
        ) : status === "cancelled" ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <X className="size-3.5" /> Cancelled
          </span>
        ) : (
          <>
            <Button disabled={busy} onClick={cancel} size="sm" variant="ghost" className="text-muted-foreground">
              Cancel
            </Button>
            <Button
              disabled={busy || team.agents.length === 0 || !team.channelName.trim() || team.agents.some((a) => !a.name.trim())}
              onClick={approve}
              size="sm"
              className="rounded-full px-4"
            >
              {busy && <Loader2 className="animate-spin" />}
              Create team
            </Button>
          </>
        )}
      </div>
    </section>
  )
}
