"use client"

import { ArrowLeftIcon, Loader2Icon, ShuffleIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { AgentOrb } from "@/components/custom/AgentOrb"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Textarea } from "@/components/ui/textarea"
import { agentPalette, buildAvatarUrl, shuffleAvatar } from "@/lib/avatar"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"

const MAX_DESCRIPTION = 4000

export type AgentFormValues = { name: string; description: string; agentImage: string }

/**
 * Formulaire d'agent (création et modification) : identité, comportement, aperçu de la carte.
 * Modification : « Changer d'avatar » garde la couleur de l'agent. Création : couleur et forme changent.
 */
export function AgentForm({
  mode, initial, agentId, onSubmit, onDelete,
}: {
  mode: "create" | "edit"
  initial: AgentFormValues
  agentId?: string
  onSubmit: (values: AgentFormValues) => Promise<void>
  onDelete?: () => Promise<void>
}) {
  const [name, setName] = useState(initial.name)
  const [description, setDescription] = useState(initial.description)
  const [agentImage, setAgentImage] = useState(initial.agentImage)
  const [saving, setSaving] = useState(false)

  const previewAgent = { agentId, name, agentImage }
  const colors = agentPalette(previewAgent)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Vrai shuffle : nouvelle graine ET nouvelle palette multicolore tirée dans le groupe sélectionné.
  const changeAvatar = () => {
    const { seed, colors: next } = shuffleAvatar("all", colors)
    setAgentImage(buildAvatarUrl(seed, next))
  }

  const remove = async () => {
    if (!onDelete) return
    setDeleting(true)
    try {
      await onDelete()
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  const submit = async () => {
    if (saving || !name.trim()) return
    setSaving(true)
    try {
      await onSubmit({ name: name.trim(), description, agentImage })
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="min-h-svh bg-background lg:h-svh lg:overflow-y-auto">
      <div className="px-4 pt-3">
        <SidebarTrigger className="text-foreground" />
      </div>

      <div className="mx-auto max-w-6xl px-6 pb-20 pt-4 sm:px-10">
        <Link
          href="/workspace/agents"
          className="inline-flex items-center gap-2 text-[15px] font-medium hover:underline"
        >
          <ArrowLeftIcon className="size-4" /> Retour aux agents
        </Link>

        <h1 className="mt-8 text-4xl font-semibold tracking-tight">
          {mode === "edit" ? "Modifier votre agent" : "Créer votre agent"}
        </h1>
        <p className="mt-2 text-lg text-muted-foreground">
          {mode === "edit" ? "Ajustez votre agent à tout moment." : "Choisissez un look, donnez-lui un nom et des instructions."}
        </p>

        <div className="mt-12 max-w-3xl ">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
            className="overflow-hidden rounded-3xl border border-border bg-background"
          >
            <section className="p-7">
              <h2 className="text-lg font-semibold tracking-tight">Identité</h2>
              <p className="mt-1 text-muted-foreground">Comment votre agent apparaît dans votre liste.</p>

              <div className="mt-6 flex items-center gap-6">
                <AgentOrb agent={previewAgent} size={88} />
                <div>
                  <p className="font-medium">Avatar</p>
                  <p className="mt-1 text-muted-foreground">Choisissez un avatar pour votre agent.</p>
                  <Button type="button" variant="outline" size="sm" className="mt-3 rounded-lg" onClick={changeAvatar}>
                    <ShuffleIcon className="size-4" /> Changer d&apos;avatar
                  </Button>
                </div>
              </div>

              <div className="mt-7 space-y-2">
                <Label htmlFor="agent-name" className="text-base">
                  Nom <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="agent-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  required
                  autoFocus={mode === "create"}
                  className="h-12 rounded-xl px-4 text-base"
                />
              </div>
            </section>

            <div className="h-px bg-border" />

            <section className="p-7">
              <h2 className="text-lg font-semibold tracking-tight">Comportement</h2>
              <p className="mt-1 text-muted-foreground">Dites à l&apos;agent ce qu&apos;il doit faire.</p>

              <div className="mt-6 space-y-2">
                <Label htmlFor="agent-description" className="text-base">
                  Description de l&apos;agent
                </Label>
                <Textarea
                  id="agent-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={MAX_DESCRIPTION}
                  placeholder="Décrivez ce que cet agent doit faire..."
                  className="min-h-56 rounded-xl px-4 py-3 text-base"
                />
                <p className="text-muted-foreground tabular-nums">
                  {description.length.toLocaleString("fr-FR")} / {MAX_DESCRIPTION.toLocaleString("fr-FR")} caractères
                </p>
              </div>
            </section>

            <div className="h-px bg-border" />

            <div className="flex items-center gap-3 p-5">
              {mode === "edit" && onDelete && (
                <Button type="button" variant="ghost" size="lg" className="rounded-xl text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                  <Trash2Icon className="size-4" /> Supprimer
                </Button>
              )}
              <div className="flex-1" />
              <Button type="button" variant="ghost" size="lg" className="rounded-xl" nativeButton={false} render={<Link href="/workspace/agents" />}>
                Annuler
              </Button>
              <Button type="submit" size="lg" className="rounded-xl" disabled={saving || !name.trim()}>
                {saving && <Loader2Icon className="size-4 animate-spin" />}
                {mode === "edit" ? "Enregistrer" : "Créer l'agent"}
              </Button>
            </div>
          </form>

        </div>
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer {name || "cet agent"} ?</AlertDialogTitle>
            <AlertDialogDescription>
              L&apos;agent, ses sous-agents, sa conversation et ses routines seront supprimés définitivement.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <Button variant="destructive" disabled={deleting} onClick={remove}>
              {deleting && <Loader2Icon className="size-4 animate-spin" />} Supprimer
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}
