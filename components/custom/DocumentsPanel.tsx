"use client"

import axios from "axios"
import { Download, Eye, FileText, Loader2, PencilLine, SquarePen, Trash2, Upload } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import { DocumentViewer } from "./DocumentViewer"

export type DocumentScope = { kind: "agent" | "channel" | "project"; id: string }

type Doc = { id: string; name: string; mime: string; size: number; chunkCount: number; createdAt: string }

const HINTS: Record<DocumentScope["kind"], string> = {
  agent: "Ces documents sont réservés à cet agent : il les connaît dans toutes ses conversations.",
  channel: "Ces documents sont réservés à ce channel : seuls les agents qui y répondent les voient.",
  project: "Ces documents sont ceux du projet : les agents invités les voient, uniquement dans les channels du projet.",
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`)

/** Documents de contexte d'une portée (agent, channel ou projet) : liste, envoi (PDF, Word, texte) et suppression. */
export function DocumentsPanel({ scope, hint, className }: { scope: DocumentScope; hint?: string; className?: string }) {
  const [docs, setDocs] = useState<Doc[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(0)
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // Éditeur de texte : `id` renseigné = modification d'un document existant.
  const [editor, setEditor] = useState<{ id: string | null; title: string; text: string } | null>(null)
  const [savingText, setSavingText] = useState(false)
  const [viewing, setViewing] = useState<Doc | null>(null)

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get<{ documents: Doc[] }>("/api/documents", { params: { scopeKind: scope.kind, scopeId: scope.id } })
      setDocs(data.documents)
    } catch {
      setDocs([])
    } finally {
      setLoading(false)
    }
  }, [scope.kind, scope.id])

  useEffect(() => {
    setLoading(true)
    void load()
  }, [load])

  const upload = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      setUploading((n) => n + 1)
      try {
        const form = new FormData()
        form.append("file", file)
        form.append("scopeKind", scope.kind)
        form.append("scopeId", scope.id)
        await axios.post("/api/documents", form)
        await load()
      } catch (error) {
        const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error
        toast.add({ type: "error", title: `« ${file.name} » n'a pas pu être ajouté`, description: message })
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }

  const openEditor = async (doc?: Doc) => {
    if (!doc) return setEditor({ id: null, title: "", text: "" })
    try {
      const { data } = await axios.get<{ name: string; text: string }>(`/api/documents/${encodeURIComponent(doc.id)}`, { params: { content: 1 } })
      setEditor({ id: doc.id, title: data.name, text: data.text })
    } catch {
      toast.add({ type: "error", title: "Impossible d'ouvrir ce document" })
    }
  }

  const saveText = async () => {
    if (!editor) return
    setSavingText(true)
    try {
      if (editor.id) await axios.patch(`/api/documents/${encodeURIComponent(editor.id)}`, { title: editor.title, text: editor.text })
      else await axios.post("/api/documents", { scopeKind: scope.kind, scopeId: scope.id, title: editor.title, text: editor.text })
      setEditor(null)
      await load()
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error
      toast.add({ type: "error", title: "Enregistrement impossible", description: message })
    } finally {
      setSavingText(false)
    }
  }

  const download = async (doc: Doc) => {
    try {
      const { data } = await axios.get<{ url: string }>(`/api/documents/${encodeURIComponent(doc.id)}`)
      window.open(data.url, "_blank", "noopener")
    } catch {
      toast.add({ type: "error", title: "Téléchargement impossible" })
    }
  }

  const remove = async (doc: Doc) => {
    setDocs((current) => current.filter((d) => d.id !== doc.id))
    try {
      await axios.delete(`/api/documents/${encodeURIComponent(doc.id)}`)
    } catch {
      toast.add({ type: "error", title: "Suppression impossible" })
      void load()
    }
  }

  return (
    <div className={cn("space-y-3", className)}>
      <p className="text-sm text-muted-foreground">{hint ?? HINTS[scope.kind]}</p>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files) }}
        className={cn("flex flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-6 text-center transition-colors", dragging && "border-foreground bg-muted")}
      >
        <Upload className="size-5 text-muted-foreground" />
        <p className="text-sm">Glissez vos documents ici</p>
        <p className="text-xs text-muted-foreground">PDF, Word (.docx), texte, Markdown, CSV, JSON… · 10 Mo max</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" className="rounded-full" disabled={uploading > 0} onClick={() => input.current?.click()}>
            {uploading > 0 ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {uploading > 0 ? "Analyse en cours…" : "Choisir des fichiers"}
          </Button>
          <Button size="sm" variant="outline" className="rounded-full" onClick={() => void openEditor()}>
            <SquarePen className="size-3.5" /> Écrire un texte
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          accept=".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.yaml,.yml,.html,.log,.rtf,text/*,application/pdf"
          onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = "" }}
        />
      </div>

      {loading ? (
        <p className="py-2 text-center text-sm text-muted-foreground">Chargement…</p>
      ) : docs.length === 0 ? (
        <p className="py-2 text-center text-sm text-muted-foreground">Aucun document pour l&apos;instant.</p>
      ) : (
        <ul className="space-y-1.5">
          {docs.map((doc) => (
            <li key={doc.id} className="flex items-center gap-3 rounded-xl border px-3 py-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <button type="button" onClick={() => setViewing(doc)} className="min-w-0 flex-1 rounded-md text-left outline-none hover:underline focus-visible:underline" title="Ouvrir l'aperçu">
                <p className="truncate text-sm">{doc.name}</p>
                <p className="text-xs text-muted-foreground">
                  {size(doc.size)} · {doc.chunkCount > 0 ? `${doc.chunkCount} passages indexés` : "lecture intégrale seulement"}
                </p>
              </button>
              <Button aria-label={`Voir ${doc.name}`} size="icon" variant="ghost" className="size-8 rounded-full text-muted-foreground" onClick={() => setViewing(doc)}>
                <Eye className="size-4" />
              </Button>
              {/\.(md|markdown|txt)$/i.test(doc.name) || doc.mime.startsWith("text/") ? (
                <Button aria-label={`Modifier ${doc.name}`} size="icon" variant="ghost" className="size-8 rounded-full text-muted-foreground" onClick={() => void openEditor(doc)}>
                  <PencilLine className="size-4" />
                </Button>
              ) : null}
              <Button aria-label={`Télécharger ${doc.name}`} size="icon" variant="ghost" className="size-8 rounded-full text-muted-foreground" onClick={() => download(doc)}>
                <Download className="size-4" />
              </Button>
              <Button aria-label={`Supprimer ${doc.name}`} size="icon" variant="ghost" className="size-8 rounded-full text-muted-foreground" onClick={() => remove(doc)}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={editor !== null} onOpenChange={(v) => !v && !savingText && setEditor(null)}>
        <DialogContent className="gap-4 rounded-3xl p-6 sm:max-w-xl">
          <DialogTitle className="text-lg font-semibold">{editor?.id ? "Modifier le document" : "Écrire un texte"}</DialogTitle>
          <DialogDescription>Enregistré comme document Markdown (.md) : titres, listes et tableaux sont conservés.</DialogDescription>
          <Input
            value={editor?.title ?? ""}
            onChange={(e) => setEditor((c) => c && { ...c, title: e.target.value })}
            placeholder="Titre (ex. Charte éditoriale)"
            maxLength={100}
            className="h-10 rounded-xl"
          />
          <Textarea
            value={editor?.text ?? ""}
            onChange={(e) => setEditor((c) => c && { ...c, text: e.target.value })}
            placeholder="Écrivez ou collez votre texte ici…"
            rows={12}
            maxLength={200000}
            className="max-h-[50vh] rounded-xl font-mono text-sm"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{(editor?.text.length ?? 0).toLocaleString("fr-FR")} caractères</span>
            <div className="flex gap-2">
              <Button variant="secondary" className="rounded-xl" disabled={savingText} onClick={() => setEditor(null)}>Annuler</Button>
              <Button className="rounded-xl" disabled={savingText || !editor?.title.trim() || !editor?.text.trim()} onClick={saveText}>
                {savingText && <Loader2 className="size-4 animate-spin" />} Enregistrer
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <DocumentViewer documentId={viewing?.id ?? null} name={viewing?.name ?? ""} onClose={() => setViewing(null)} />
    </div>
  )
}
