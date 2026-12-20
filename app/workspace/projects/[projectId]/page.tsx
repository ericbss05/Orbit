"use client"

import axios from "axios"
import {
  ArrowUpIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, HashIcon, Loader2,
  MoreHorizontalIcon, StarIcon, Trash2Icon, AlignLeftIcon,
} from "lucide-react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"

import { AgentOrb } from "@/components/custom/AgentOrb"
import { DocumentsPanel } from "@/components/custom/DocumentsPanel"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { agentTint } from "@/lib/agent-tint"
import { cn } from "@/lib/utils"

type Agent = { agentId: string; name: string; description?: string | null; agentImage?: string | null; parentAgentId?: string | null }
type Project = { id: string; name: string; description: string | null; instructions: string | null; agents: Agent[] }
type ProjectChannel = {
  id: string
  name: string
  agents: { agentId: string; name: string; agentImage?: string | null }[]
  lastMessage: string | null
  lastMessageTime: string | null
  createdAt: string
}
type Panel = "instructions" | "documents" | "details" | null

const errorOf = (error: unknown) => (error as { response?: { data?: { error?: string } } }).response?.data?.error
const shortDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(value))

/** Page d'un projet : une session démarre avec 1 agent ou un groupe ; les channels du projet sont listés dessous. */
export default function ProjectPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const router = useRouter()
  const [project, setProject] = useState<Project | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [allAgents, setAllAgents] = useState<Agent[]>([])
  const [channels, setChannels] = useState<ProjectChannel[]>([])
  const [panel, setPanel] = useState<Panel>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [documentCount, setDocumentCount] = useState<number | null>(null)

  // Composer : message + sélection d'agents (le premier choisi est l'agent principal, l'étoile en désigne un autre).
  const [message, setMessage] = useState("")
  const [selected, setSelected] = useState<string[]>([])
  const [mainId, setMainId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [sending, setSending] = useState(false)

  const loadChannels = useCallback(async () => {
    const { data } = await axios.get<{ channels: ProjectChannel[] }>("/api/channels", { params: { projectId } })
    setChannels(data.channels)
  }, [projectId])

  const loadDocumentCount = useCallback(async () => {
    try {
      const { data } = await axios.get<{ documents: unknown[] }>("/api/documents", { params: { scopeKind: "project", scopeId: projectId } })
      setDocumentCount(data.documents.length)
    } catch {
      setDocumentCount(null)
    }
  }, [projectId])

  const load = useCallback(async () => {
    try {
      const [projectRes, agentsRes] = await Promise.all([
        axios.get<{ project: Project }>(`/api/projects/${encodeURIComponent(projectId)}`),
        axios.get<Agent[]>("/api/agent"),
      ])
      setProject(projectRes.data.project)
      setAllAgents(agentsRes.data)
      await Promise.all([loadChannels(), loadDocumentCount()])
    } catch {
      setNotFound(true)
    }
  }, [projectId, loadChannels, loadDocumentCount])

  useEffect(() => { void load() }, [load])

  const effectiveMain = selected.includes(mainId ?? "") ? mainId : (selected[0] ?? null)

  const toggle = (agentId: string) =>
    setSelected((current) => (current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId]))

  const canSend = message.trim().length > 0 && selected.length > 0 && !sending

  const send = async () => {
    if (!project || !canSend) return
    setSending(true)
    try {
      const text = message.trim()
      const { data } = await axios.post<{ channel: { id: string } }>("/api/channels", {
        name: text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text,
        agentIds: selected,
        mainAgentId: effectiveMain,
        projectId: project.id,
      })
      window.dispatchEvent(new Event("channels-changed"))
      router.push(`/workspace/channels/${data.channel.id}?q=${encodeURIComponent(text)}`)
    } catch (error) {
      toast.add({ type: "error", title: "Impossible de démarrer la session", description: errorOf(error) })
      setSending(false)
    }
  }

  const saveProject = async (updates: Partial<Pick<Project, "name" | "description" | "instructions">>) => {
    try {
      const { data } = await axios.patch<{ project: Project }>(`/api/projects/${encodeURIComponent(projectId)}`, updates)
      setProject(data.project)
      return true
    } catch (error) {
      toast.add({ type: "error", title: "Enregistrement impossible", description: errorOf(error) })
      return false
    }
  }

  const removeProject = async () => {
    try {
      await axios.delete(`/api/projects/${encodeURIComponent(projectId)}`)
      window.dispatchEvent(new Event("channels-changed"))
      router.push("/workspace/projects")
    } catch {
      toast.add({ type: "error", title: "Suppression impossible" })
    }
  }

  const removeChannel = async (channel: ProjectChannel) => {
    if (!window.confirm(`Supprimer « ${channel.name} » ? Sa conversation et ses documents seront perdus.`)) return
    try {
      await axios.delete(`/api/channels/${encodeURIComponent(channel.id)}`)
      setChannels((current) => current.filter((c) => c.id !== channel.id))
      window.dispatchEvent(new Event("channels-changed"))
    } catch {
      toast.add({ type: "error", title: "Suppression impossible" })
    }
  }

  if (notFound) return <main className="p-10 text-center text-sm text-muted-foreground">Projet introuvable.</main>
  if (!project) return <main className="mx-auto max-w-5xl space-y-4 p-10"><Skeleton className="h-10 w-64" /><Skeleton className="h-40 w-full rounded-3xl" /></main>

  // Tous vos agents : celui qu'on choisit pour une session rejoint le projet.
  const agents = allAgents.filter((a) => !a.parentAgentId)
  const sortedChannels = [...channels].sort((a, b) => (b.lastMessageTime ?? b.createdAt).localeCompare(a.lastMessageTime ?? a.createdAt))

  const sideRows: { key: Exclude<Panel, "details" | null>; icon: typeof AlignLeftIcon; label: string; value: string }[] = [
    { key: "instructions", icon: AlignLeftIcon, label: "Instructions", value: project.instructions ? "Modifier" : "Ajouter" },
    { key: "documents", icon: CopyIcon, label: "Contexte", value: documentCount ? `${documentCount} document${documentCount > 1 ? "s" : ""}` : "Ajouter" },
  ]

  return (
    <main className="min-h-svh bg-background lg:h-svh lg:overflow-y-auto">
      <header className="flex h-14 items-center gap-2 border-b px-4 text-sm">
        <SidebarTrigger className="text-foreground" />
        <Link href="/workspace/projects" className="text-muted-foreground hover:text-foreground">Projets</Link>
        <span className="text-muted-foreground">/</span>
        <span className="truncate font-medium">{project.name}</span>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Options du projet" className="flex size-8 items-center justify-center rounded-lg outline-none hover:bg-muted">
            <MoreHorizontalIcon className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={() => setPanel("details")}>Renommer / description</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setConfirmDelete(true)} className="text-destructive">Supprimer le projet</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 pb-20 pt-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-8">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">{project.name}</h1>
            {project.description && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{project.description}</p>}
          </div>

          {/* Composer + sélection d'agents */}
          <section>
            <div className="rounded-3xl border bg-background p-2 shadow-sm transition-[border-color,box-shadow] focus-within:border-foreground/30 focus-within:ring-4 focus-within:ring-foreground/5">
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
                placeholder={`Nouvelle session dans ${project.name}`}
                rows={3}
                className="block min-h-24 w-full resize-none bg-transparent px-3.5 py-3 text-base outline-none placeholder:text-muted-foreground"
              />
              <div className="flex items-center justify-between gap-3 px-2 pb-1">
                <p className="truncate text-xs text-muted-foreground">
                  {selected.length === 0
                    ? "Choisissez un ou plusieurs agents ci-dessous"
                    : selected.length === 1
                      ? `Avec ${agents.find((a) => a.agentId === selected[0])?.name}`
                      : `Groupe de ${selected.length} agents · principal : ${agents.find((a) => a.agentId === effectiveMain)?.name}`}
                </p>
                <button
                  type="button"
                  aria-label="Démarrer la session"
                  onClick={() => void send()}
                  disabled={!canSend}
                  className="flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:bg-muted-foreground/60"
                >
                  {sending ? <Loader2 className="size-4 animate-spin" /> : <ArrowUpIcon className="size-5" />}
                </button>
              </div>
            </div>

            {/* Agents : une seule ligne, le chevron déplie toutes les cartes. */}
            <div className="mt-4 rounded-3xl bg-muted/60 p-3">
              {agents.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">
                  Vous n&apos;avez pas encore d&apos;agent.{" "}
                  <Link href="/workspace/create-agent" className="underline underline-offset-4">Créer un agent</Link>
                </p>
              ) : (
                <div className="flex items-start gap-2">
                  <div role="group" aria-label="Agents de la session" className={cn("flex min-w-0 flex-1 gap-2", expanded ? "flex-wrap" : "overflow-hidden")}>
                    {agents.map((agent) => {
                      const active = selected.includes(agent.agentId)
                      const isMain = active && selected.length > 1 && effectiveMain === agent.agentId
                      return (
                        <div
                          key={agent.agentId}
                          style={{ background: agentTint(agent) }}
                          className={cn("relative flex h-16 w-44 shrink-0 items-center rounded-2xl border transition-colors", active ? "border-foreground/50" : "border-transparent")}
                        >
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggle(agent.agentId)}
                            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl px-3 py-2 text-left"
                          >
                            <AgentOrb agent={agent} size={32} />
                            <span className="min-w-0 flex-1 truncate text-sm font-medium">{agent.name}</span>
                            {active && !(selected.length > 1) && <CheckIcon className="size-4 shrink-0" />}
                          </button>
                          {active && selected.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Définir ${agent.name} comme agent principal`}
                              title="Agent principal"
                              onClick={() => setMainId(agent.agentId)}
                              className="mr-2 flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-background/60"
                            >
                              <StarIcon className={cn("size-4", isMain ? "fill-current" : "text-muted-foreground")} />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  {agents.length > 3 && (
                    <button
                      type="button"
                      aria-label={expanded ? "Voir moins" : "Voir plus d'agents"}
                      aria-expanded={expanded}
                      onClick={() => setExpanded((v) => !v)}
                      className="mt-4 flex size-8 shrink-0 items-center justify-center rounded-full bg-background hover:bg-muted"
                    >
                      {expanded ? <ChevronDownIcon className="size-4" /> : <ChevronRightIcon className="size-4" />}
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Channels du projet */}
          <section>
            <h2 className="mb-3 text-sm font-semibold">Channels du projet</h2>
            {sortedChannels.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
                <HashIcon className="size-6" />
                <p>Les agents s&apos;appuient sur les mêmes connaissances<br />dans chaque conversation de ce projet.</p>
              </div>
            ) : (
              <ul className="divide-y rounded-2xl border">
                {sortedChannels.map((channel) => (
                  <li key={channel.id} className="group flex items-center gap-2 pr-2">
                    <Link href={`/workspace/channels/${encodeURIComponent(channel.id)}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 hover:bg-muted/50">
                      <HashIcon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{channel.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {channel.agents.map((a) => a.name).join(", ")}
                          {channel.lastMessage ? ` · ${channel.lastMessage}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{shortDate(channel.lastMessageTime ?? channel.createdAt)}</span>
                    </Link>
                    <Button aria-label={`Supprimer ${channel.name}`} size="icon" variant="ghost" className="size-8 rounded-full text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover:opacity-100" onClick={() => removeChannel(channel)}>
                      <Trash2Icon className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Colonne de droite : instructions, contexte, agents */}
        <aside className="space-y-1 lg:pt-14">
          {sideRows.map((row) => (
            <button
              key={row.key}
              type="button"
              onClick={() => setPanel(row.key)}
              className="flex w-full items-center gap-3 border-b px-1 py-5 text-left transition-colors hover:bg-muted/40"
            >
              <row.icon className="size-5 text-muted-foreground" />
              <span className="flex-1 text-[15px]">{row.label}</span>
              <span className="text-[15px] text-foreground">{row.value}</span>
            </button>
          ))}
        </aside>
      </div>

      <InstructionsDialog open={panel === "instructions"} initial={project.instructions ?? ""} onClose={() => setPanel(null)} onSave={(instructions) => saveProject({ instructions })} />
      <DetailsDialog open={panel === "details"} project={project} onClose={() => setPanel(null)} onSave={saveProject} />

      <Dialog open={panel === "documents"} onOpenChange={(v) => { if (!v) { setPanel(null); void loadDocumentCount() } }}>
        <DialogContent className="rounded-3xl p-7 sm:max-w-lg">
          <DialogTitle className="text-xl font-semibold">Contexte du projet</DialogTitle>
          <DialogDescription className="sr-only">Documents partagés par les agents du projet.</DialogDescription>
          <div className="max-h-[65vh] overflow-y-auto"><DocumentsPanel scope={{ kind: "project", id: project.id }} /></div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {project.name} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les channels du projet, leurs conversations et tous les documents associés seront supprimés. Vos agents ne le sont pas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={removeProject}>Supprimer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}

function InstructionsDialog({ open, initial, onClose, onSave }: { open: boolean; initial: string; onClose: () => void; onSave: (value: string) => Promise<boolean> }) {
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) setValue(initial) }, [open, initial])
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="rounded-3xl p-7 sm:max-w-lg">
        <DialogTitle className="text-xl font-semibold">Instructions du projet</DialogTitle>
        <DialogDescription>Elles s&apos;appliquent à tous les agents, dans les channels de ce projet uniquement.</DialogDescription>
        <Textarea value={value} onChange={(e) => setValue(e.target.value)} rows={9} maxLength={8000} placeholder="Ton à adopter, règles à suivre, contexte métier…" className="rounded-xl bg-muted/60" />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" className="rounded-xl" onClick={onClose}>Annuler</Button>
          <Button className="rounded-xl" disabled={saving} onClick={async () => { setSaving(true); if (await onSave(value)) onClose(); setSaving(false) }}>
            {saving && <Loader2 className="size-4 animate-spin" />} Enregistrer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function DetailsDialog({ open, project, onClose, onSave }: { open: boolean; project: Project; onClose: () => void; onSave: (u: { name: string; description: string }) => Promise<boolean> }) {
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description ?? "")
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setName(project.name); setDescription(project.description ?? "") } }, [open, project.name, project.description])
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 rounded-3xl p-7 sm:max-w-[540px]">
        <DialogTitle className="text-xl font-semibold">Modifier le projet</DialogTitle>
        <DialogDescription className="sr-only">Nom et description du projet.</DialogDescription>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Nom" className="h-11 rounded-xl bg-muted/60" />
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={1000} aria-label="Description" placeholder="Sur quoi voulez-vous travailler ?" className="rounded-xl bg-muted/60" />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" className="rounded-xl" onClick={onClose}>Annuler</Button>
          <Button className="rounded-xl" disabled={saving || !name.trim()} onClick={async () => { setSaving(true); if (await onSave({ name, description })) onClose(); setSaving(false) }}>
            {saving && <Loader2 className="size-4 animate-spin" />} Enregistrer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
