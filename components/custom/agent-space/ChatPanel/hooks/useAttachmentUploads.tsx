import { useCallback, useEffect, useRef, useState } from "react"
import axios from "axios"

import { toast } from "@/components/ui/toast"
import { MAX_ATTACHMENTS_PER_MESSAGE, MAX_FILE_BYTES, formatBytes, type AttachmentInfo } from "@/lib/attachment-types"
import { getErrorDescription } from "../utils"

export type PendingAttachment = {
  localId: string
  name: string
  size: number
  mime: string
  previewUrl?: string
  /** pending : choisi, rien n'est envoyé. uploading/error : pendant/après l'envoi du message. ready : déjà dans R2. */
  status: "pending" | "uploading" | "ready" | "error"
  file?: File
  info?: AttachmentInfo
}

/**
 * Fichiers choisis dans le composer. Ils restent en local tant que le message n'est pas envoyé :
 * `uploadAll()` les enregistre dans R2 au moment de l'envoi (URL présignée, avec repli via le serveur).
 */
export function useAttachmentUploads() {
  const [items, setItems] = useState<PendingAttachment[]>([])
  const itemsRef = useRef(items)
  itemsRef.current = items

  const patch = (localId: string, change: Partial<PendingAttachment>) =>
    setItems((current) => current.map((i) => (i.localId === localId ? { ...i, ...change } : i)))

  const uploadOne = async (item: PendingAttachment): Promise<AttachmentInfo | null> => {
    const file = item.file
    if (!file) return item.info ?? null
    patch(item.localId, { status: "uploading" })

    try {
      const { data } = await axios.post<{ attachment: AttachmentInfo; uploadUrl: string; contentType: string }>("/api/attachments", {
        name: file.name,
        mime: file.type,
        size: file.size,
      })

      try {
        // Envoi direct navigateur → R2 ; le Content-Type doit être celui signé.
        const put = await fetch(data.uploadUrl, { method: "PUT", headers: { "Content-Type": data.contentType }, body: file })
        if (!put.ok) throw new Error(`Storage responded ${put.status}`)
      } catch (error) {
        // Une erreur réseau/CORS (TypeError) bloque l'envoi direct : on passe par le serveur.
        if (!(error instanceof TypeError)) throw error
        const relay = await fetch(`/api/attachments/${encodeURIComponent(data.attachment.id)}/upload`, {
          method: "PUT",
          headers: { "Content-Type": data.contentType },
          body: file,
        })
        if (!relay.ok) {
          const body = await relay.json().catch(() => ({}))
          throw Object.assign(new Error(body?.error ?? "Upload failed"), { response: { data: body } })
        }
      }

      const confirmed = await axios.patch<{ attachment: AttachmentInfo }>(`/api/attachments/${encodeURIComponent(data.attachment.id)}`)
      patch(item.localId, { status: "ready", info: confirmed.data.attachment, file: undefined })
      return confirmed.data.attachment
    } catch (error) {
      patch(item.localId, { status: "error" })
      toast.add({ type: "error", title: `Unable to upload ${file.name}`, description: getErrorDescription(error, "Please try again.") })
      return null
    }
  }

  /** Enregistre tous les fichiers en attente. Retourne les fichiers prêts, ou null si l'un d'eux a échoué. */
  const uploadAll = useCallback(async (): Promise<AttachmentInfo[] | null> => {
    const current = itemsRef.current
    const results = await Promise.all(current.map((item) => (item.status === "ready" && item.info ? item.info : uploadOne(item))))
    return results.every(Boolean) ? (results as AttachmentInfo[]) : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addFiles = useCallback((files: File[]) => {
    const room = MAX_ATTACHMENTS_PER_MESSAGE - itemsRef.current.length
    if (room <= 0) {
      toast.add({ type: "error", title: `You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message` })
      return
    }

    const added: PendingAttachment[] = []
    for (const file of files.slice(0, room)) {
      if (file.size > MAX_FILE_BYTES) {
        toast.add({ type: "error", title: `${file.name} is too large`, description: `Files are limited to ${formatBytes(MAX_FILE_BYTES)}.` })
        continue
      }
      added.push({
        localId: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        mime: file.type,
        previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
        status: "pending",
        file,
      })
    }
    if (added.length > 0) setItems((current) => [...current, ...added])
  }, [])

  const remove = useCallback((localId: string) => {
    setItems((current) => {
      const target = current.find((i) => i.localId === localId)
      if (target?.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(target.previewUrl)
      return current.filter((i) => i.localId !== localId)
    })
  }, [])

  const clear = useCallback(() => {
    itemsRef.current.forEach((i) => i.previewUrl?.startsWith("blob:") && URL.revokeObjectURL(i.previewUrl))
    setItems([])
  }, [])

  /** Remplace les fichiers par des fichiers déjà dans R2 (édition d'un message, restauration après erreur). */
  const setReady = useCallback((infos: AttachmentInfo[]) => {
    itemsRef.current.forEach((i) => i.previewUrl?.startsWith("blob:") && URL.revokeObjectURL(i.previewUrl))
    setItems(
      infos.map((info) => ({
        localId: info.id,
        name: info.name,
        size: info.size,
        mime: info.mime,
        previewUrl: info.kind === "image" ? `/api/attachments/${encodeURIComponent(info.id)}` : undefined,
        status: "ready" as const,
        info,
      }))
    )
  }, [])

  useEffect(() => () => itemsRef.current.forEach((i) => i.previewUrl?.startsWith("blob:") && URL.revokeObjectURL(i.previewUrl)), [])

  return {
    items,
    hasItems: items.length > 0,
    uploading: items.some((i) => i.status === "uploading"),
    addFiles,
    uploadAll,
    remove,
    clear,
    setReady,
  }
}
