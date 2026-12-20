"use client"

import axios from "axios"
import { Brain, FileText, History, Loader2, Pencil, Save, SlidersHorizontal, Wrench, X } from "lucide-react"
import Link from "next/link"
import { useContext, useState } from "react"

import { DocumentsPanel } from "@/components/custom/DocumentsPanel"
import { cn } from "@/lib/utils"
import { AgentOrb } from "@/components/custom/AgentOrb"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { AgentConfigContext } from "@/context/AgentConfigContext"
import { AgentSettingsTab } from "./AgentSettingsTab"
import { MemoryTab } from "./MemoryTab"
import { RoutineExecutionHistoryTab } from "./RoutineExecutionHistoryTab"
import { SettingsTab } from "./SettingsTab"
import { ToolsTab } from "./ToolsTab"

const sections = [
  { value: "general", label: "Général", icon: SlidersHorizontal },
  { value: "tools", label: "Outils", icon: Wrench },
  { value: "documents", label: "Documents", icon: FileText },
  { value: "memory", label: "Mémoire", icon: Brain },
  { value: "routine-history", label: "Historique", icon: History },
] as const

type SectionValue = (typeof sections)[number]["value"]

interface AgentConfigDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Dans un groupe : les agents entre lesquels on peut basculer (le provider fournit l'agent affiché). */
  groupAgents?: { agentId: string; name: string; agentImage?: string | null }[]
  onSelectAgent?: (agentId: string) => void
}

/**
 * Réglages de l'agent dans la conversation : instructions, activité, outils (et leurs permissions), mémoire,
 * historique des routines. Le nom et l'avatar se modifient sur la page « Modifier votre agent ».
 */
export function AgentConfigDialog({ open, onOpenChange, groupAgents, onSelectAgent }: AgentConfigDialogProps) {
  const { agentConfig, setAgentConfig } = useContext(AgentConfigContext)
  const inGroup = Boolean(groupAgents)
  // Les routines d'un groupe sont indépendantes de celles des agents : pas d'historique de routines ici.
  const visibleSections = inGroup ? sections.filter((s) => s.value !== "routine-history") : sections
  const [activeSection, setActiveSection] = useState<SectionValue>("general")
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      await axios.put("/api/agent", agentConfig)
      toast.add({ title: "Réglages enregistrés", description: "La configuration de l'agent est à jour.", type: "success" })
    } catch (error) {
      console.error("Failed to save agent configuration", error)
      toast.add({ title: "Enregistrement impossible", description: "Réessayez dans un instant.", type: "error" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-h-[90vh] gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-2xl">
        <DialogTitle className="sr-only">Réglages de l&apos;agent</DialogTitle>
        <DialogDescription className="sr-only">Instructions, outils, mémoire et historique de cet agent.</DialogDescription>

        <div className="flex items-center gap-4 border-b px-6 py-5">
          <AgentOrb agent={agentConfig ?? {}} size={48} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold tracking-tight">{agentConfig?.name ?? "Agent"}</p>
            <Link
              href={agentConfig?.agentId ? `/workspace/${encodeURIComponent(agentConfig.agentId)}/edit` : "#"}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              <Pencil className="size-3.5" /> Modifier le nom et l&apos;avatar
            </Link>
          </div>
          <Button onClick={save} disabled={saving} className="rounded-xl">
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            Enregistrer
          </Button>
          <Button aria-label="Fermer" onClick={() => onOpenChange(false)} size="icon" variant="ghost" className="rounded-full">
            <X className="size-4" />
          </Button>
        </div>

        {groupAgents && groupAgents.length > 1 && (
          <div role="tablist" aria-label="Agents du groupe" className="flex gap-1.5 overflow-x-auto border-b px-6 py-3">
            {groupAgents.map((a) => (
              <button
                key={a.agentId}
                type="button"
                role="tab"
                aria-selected={a.agentId === agentConfig?.agentId}
                onClick={() => onSelectAgent?.(a.agentId)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
                  a.agentId === agentConfig?.agentId ? "border-foreground/40 bg-muted font-medium" : "text-muted-foreground hover:bg-muted"
                )}
              >
                <AgentOrb agent={a} size={18} />
                {a.name}
              </button>
            ))}
          </div>
        )}

        <Tabs value={activeSection} onValueChange={(v) => setActiveSection(v as SectionValue)} className="flex min-h-0 flex-1 flex-col gap-0">
          <TabsList className={cn("mx-6 mt-4 grid w-auto", visibleSections.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
            {visibleSections.map((tab) => (
              <TabsTrigger key={tab.value} value={tab.value} className="gap-1.5">
                <tab.icon className="size-3.5" />
                <span className="hidden sm:inline">{tab.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="max-h-[calc(90vh-190px)] overflow-y-auto px-6 pb-6 pt-4">
            <TabsContent value="general" className="mt-0 space-y-8 focus-visible:outline-none">
              <SettingsTab />
              <AgentSettingsTab />
            </TabsContent>
            <TabsContent value="tools" className="mt-0 focus-visible:outline-none">
              <ToolsTab />
            </TabsContent>
            <TabsContent value="documents" className="mt-0 focus-visible:outline-none">
              {agentConfig?.agentId && <DocumentsPanel scope={{ kind: "agent", id: agentConfig.agentId }} />}
            </TabsContent>
            <TabsContent value="memory" className="mt-0 focus-visible:outline-none">
              <MemoryTab />
            </TabsContent>
            <TabsContent value="routine-history" className="mt-0 focus-visible:outline-none">
              <RoutineExecutionHistoryTab />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
