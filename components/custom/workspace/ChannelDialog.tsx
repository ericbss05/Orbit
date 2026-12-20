"use client"

import { CheckIcon, StarIcon } from "lucide-react"
import { useState } from "react"
import axios from "axios"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"

export type ChannelListItem = {
  id: string
  name: string
  mainAgentId?: string | null
  agents: { agentId: string; name: string; agentImage?: string | null }[]
}

export type AgentOption = { agentId: string; name: string; parentAgentId?: string | null }

/**
 * Création / édition d'un channel. Le premier agent coché est l'agent principal
 * par défaut ; l'étoile permet d'en désigner un autre.
 */
export function ChannelDialog({
  open,
  channel,
  agents,
  defaultAgentIds = [],
  projectId,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  channel: ChannelListItem | null
  agents: AgentOption[]
  defaultAgentIds?: string[]
  /** Channel créé dans un projet : `agents` doit alors ne contenir que les agents du projet. */
  projectId?: string
  onOpenChange: (open: boolean) => void
  onSaved: (channelId: string) => void
}) {
  const [name, setName] = useState(channel?.name ?? "")
  const [selected, setSelected] = useState<string[]>(
    channel ? channel.agents.map((a) => a.agentId) : defaultAgentIds
  )
  const [mainId, setMainId] = useState<string | null>(channel?.mainAgentId ?? null)
  const [saving, setSaving] = useState(false)

  const effectiveMain = selected.includes(mainId ?? "") ? mainId : (selected[0] ?? null)

  const toggle = (agentId: string) =>
    setSelected((current) =>
      current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId]
    )

  const submit = async () => {
    setSaving(true)
    try {
      const body = { name, agentIds: selected, mainAgentId: effectiveMain, ...(projectId && !channel ? { projectId } : {}) }
      const { data } = channel
        ? await axios.patch<{ channel: { id: string } }>(`/api/channels/${encodeURIComponent(channel.id)}`, body)
        : await axios.post<{ channel: { id: string } }>("/api/channels", body)
      onOpenChange(false)
      onSaved(data.channel.id)
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error
      toast.add({ type: "error", title: "Unable to save channel", description: message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{channel ? "Edit channel" : "New channel"}</DialogTitle>
          <DialogDescription>
            Pick one or several agents (the same agent can be in many channels). The main agent ★ answers
            when nobody is addressed, unless another agent is clearly better suited.
          </DialogDescription>
        </DialogHeader>

        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Channel name"
          maxLength={80}
          autoFocus
        />

        <div className="max-h-64 space-y-1 overflow-y-auto">
          {agents.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">Create an agent first.</p>
          )}
          {agents.map((agent) => {
            const isSelected = selected.includes(agent.agentId)
            const isMain = isSelected && effectiveMain === agent.agentId
            return (
              <div
                key={agent.agentId}
                className={cn(
                  "flex items-center gap-1 rounded-lg border pr-1 transition-colors",
                  isSelected && "border-foreground/40 bg-muted"
                )}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggle(agent.agentId)}
                  className="flex min-w-0 flex-1 items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  <span className="truncate">
                    {agent.name}
                    {agent.parentAgentId && (
                      <span className="ml-2 rounded-full bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        sub-agent
                      </span>
                    )}
                  </span>
                  {isSelected && <CheckIcon className="size-4 shrink-0" />}
                </button>
                {isSelected && selected.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Make ${agent.name} the main agent`}
                    title="Main agent"
                    onClick={() => setMainId(agent.agentId)}
                    className="flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-background"
                  >
                    <StarIcon className={cn("size-4", isMain ? "fill-current" : "text-muted-foreground")} />
                  </button>
                )}
              </div>
            )
          })}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving || !name.trim() || selected.length === 0}>
            {channel ? "Save" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
