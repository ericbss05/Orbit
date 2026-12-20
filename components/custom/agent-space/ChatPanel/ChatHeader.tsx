import { AgentOrb } from "@/components/custom/AgentOrb"
import { useContext } from "react"
import { FileText, Hash, SlidersHorizontal } from "lucide-react"
import { useState } from "react"
import { DocumentsPanel } from "@/components/custom/DocumentsPanel"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { ChannelInfo } from "."
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { AgentConfigContext } from "@/context/AgentConfigContext"

export function ChatHeader({ onToggleConfig, channel, pendingApprovals = 0 }: { onToggleConfig: () => void; channel?: ChannelInfo; pendingApprovals?: number }) {
  const { agentConfig } = useContext(AgentConfigContext) ?? {}
  const [docsOpen, setDocsOpen] = useState(false)

  if (channel) {
    return (
      <header className="flex h-[64px] shrink-0 items-center justify-between px-5 sm:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
            <Hash className="size-4" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold leading-5">{channel.name}</h1>
            <p className="truncate text-xs text-muted-foreground">
              {channel.agents.map((a) => (a.agentId === channel.mainAgentId && channel.agents.length > 1 ? `${a.name} (main)` : a.name)).join(", ")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button aria-label="Documents du channel" title="Documents du channel" className="size-9 rounded-full" onClick={() => setDocsOpen(true)} size="icon" variant="ghost">
            <FileText className="size-4" />
          </Button>
          <Button
            aria-label={pendingApprovals > 0 ? `Espace du groupe (${pendingApprovals} action(s) à valider)` : "Espace du groupe"}
            title="Ordinateur et routines"
            className="relative size-9 rounded-full"
            onClick={onToggleConfig}
            size="icon"
            variant="ghost"
          >
            <SlidersHorizontal className="size-4" />
            {pendingApprovals > 0 && <span className="absolute right-0.5 top-0.5 size-2.5 rounded-full bg-amber-500 ring-2 ring-background" />}
          </Button>
        </div>
        <Dialog open={docsOpen} onOpenChange={setDocsOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogTitle>Documents de #{channel.name}</DialogTitle>
            <DialogDescription className="sr-only">Documents donnés en contexte aux agents de ce channel.</DialogDescription>
            <div className="max-h-[70vh] overflow-y-auto">
              <DocumentsPanel scope={{ kind: "channel", id: channel.id }} />
              {channel.projectId && (
                <p className="mt-4 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
                  Ce channel fait partie d&apos;un projet : les agents y voient aussi les documents et les instructions du projet.
                </p>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </header>
    )
  }

  return (
    <header className="flex h-[64px] shrink-0 items-center justify-between px-5 sm:px-7">
      <div className="flex min-w-0 items-center gap-3">
        {agentConfig?.agentImage ? (
          <AgentOrb agent={agentConfig} size={36} />
        ) : (
          <Skeleton className="size-9 rounded-full" />
        )}

        <div className="min-w-0">
          {agentConfig?.name ? (
            <h1 className="truncate text-[15px] font-semibold leading-5">{agentConfig.name}</h1>
          ) : (
            <Skeleton className="h-4 w-32" />
          )}

          {agentConfig ? (
            <p className="truncate text-xs text-muted-foreground">{agentConfig.description}</p>
          ) : (
            <Skeleton className="mt-1 h-3 w-44" />
          )}
        </div>
      </div>

      <Button
        aria-label={pendingApprovals > 0 ? `Réglages de l'agent (${pendingApprovals} action(s) à valider)` : "Réglages de l'agent"}
        className="relative size-9 rounded-full"
        onClick={onToggleConfig}
        size="icon"
        variant="ghost"
      >
        <SlidersHorizontal className="size-4" />
        {pendingApprovals > 0 && (
          <span className="absolute right-0.5 top-0.5 size-2.5 rounded-full bg-amber-500 ring-2 ring-background" />
        )}
      </Button>
    </header>
  )
}