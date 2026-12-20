"use client"

import axios from "axios"
import { FolderKanbanIcon, Loader2, PlusIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"

type ProjectItem = { id: string; name: string; description: string | null; createdAt: string }

const shortDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(value))

/** Liste des projets (cartes grises sur deux colonnes) + fenêtre « Nouveau projet ». */
export default function ProjectsPage() {
  const router = useRouter()
  const [projects, setProjects] = useState<ProjectItem[] | null>(null)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    axios.get<{ projects: ProjectItem[] }>("/api/projects").then(({ data }) => setProjects(data.projects)).catch(() => setProjects([]))
  }, [])

  const create = async () => {
    setSaving(true)
    try {
      const { data } = await axios.post<{ project: { id: string } }>("/api/projects", { name, description })
      const projectId = data.project.id
      // Le contexte choisi à la création devient les documents du projet.
      const failed: string[] = []
      for (const file of files) {
        const form = new FormData()
        form.append("file", file)
        form.append("scopeKind", "project")
        form.append("scopeId", projectId)
        await axios.post("/api/documents", form).catch(() => failed.push(file.name))
      }
      if (failed.length > 0) toast.add({ type: "error", title: "Certains documents n'ont pas pu être ajoutés", description: failed.join(", ") })
      router.push(`/workspace/projects/${projectId}`)
    } catch {
      toast.add({ type: "error", title: "Impossible de créer le projet" })
      setSaving(false)
    }
  }

  return (
    <main className="min-h-svh bg-background lg:h-svh lg:overflow-y-auto">
      <div className="px-4 pt-3">
        <SidebarTrigger className="text-foreground" />
      </div>

      <div className="mx-auto w-full max-w-5xl px-6 pb-16 pt-6">
        <div className="mb-8 flex items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">Projets</h1>
          <Button className="rounded-xl" onClick={() => setOpen(true)}>Nouveau projet</Button>
        </div>

        {projects === null ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
          </div>
        ) : projects.length === 0 ? (
          <p className="rounded-3xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            Aucun projet pour le moment. Créez le premier.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {projects.map((project) => (
              <Link
                key={project.id}
                href={`/workspace/projects/${encodeURIComponent(project.id)}`}
                className="flex items-center gap-4 rounded-2xl bg-muted/60 px-4 py-5 transition-colors hover:bg-muted"
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-background/70">
                  <FolderKanbanIcon className="size-5 text-muted-foreground" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-base font-medium">{project.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{shortDate(project.createdAt)}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={(value) => !saving && setOpen(value)}>
        <DialogContent className="gap-5 rounded-3xl p-7 sm:max-w-[540px]">
          <DialogTitle className="text-xl font-semibold">Nouveau projet</DialogTitle>
          <DialogDescription className="sr-only">Créer un projet avec une description et des documents de contexte.</DialogDescription>

          <label className="space-y-2 text-sm font-medium">
            Nom
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Performances de l'API" maxLength={80} autoFocus className="h-11 rounded-xl bg-muted/60" />
          </label>

          <label className="space-y-2 text-sm font-medium">
            <span>Sur quoi voulez-vous travailler ? <span className="font-normal text-muted-foreground">(facultatif)</span></span>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Finaliser le plan de lancement du T3" rows={4} maxLength={1000} className="rounded-xl bg-muted/60" />
          </label>

          <div className="space-y-2">
            <p className="text-sm font-medium">Contexte <span className="font-normal text-muted-foreground">facultatif</span></p>
            {files.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {files.map((file, i) => (
                  <li key={`${file.name}-${i}`} className="flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-xs">
                    <span className="max-w-40 truncate">{file.name}</span>
                    <button type="button" aria-label={`Retirer ${file.name}`} onClick={() => setFiles((c) => c.filter((_, j) => j !== i))}>
                      <XIcon className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button type="button" variant="secondary" className="rounded-xl" onClick={() => fileInput.current?.click()}>
              <PlusIcon className="size-4" /> Ajouter du contexte
            </Button>
            <input
              ref={fileInput}
              type="file"
              multiple
              className="hidden"
              accept=".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.yaml,.yml,.html,.log,.rtf,text/*,application/pdf"
              onChange={(e) => { setFiles((c) => [...c, ...Array.from(e.target.files ?? [])].slice(0, 30)); e.target.value = "" }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" className="rounded-xl" disabled={saving} onClick={() => setOpen(false)}>Annuler</Button>
            <Button className="rounded-xl" onClick={create} disabled={saving || !name.trim()}>
              {saving && <Loader2 className="size-4 animate-spin" />} Créer un projet
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  )
}
