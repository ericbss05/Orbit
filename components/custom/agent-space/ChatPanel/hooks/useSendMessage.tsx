import { Dispatch, SetStateAction, useRef } from "react"
import axios from "axios"
import { toast } from "@/components/ui/toast"
import type { MessageType } from "@/type/Message"
import type { SavedRoutine } from "@/type/Routine"
import type { AttachmentInfo } from "@/lib/attachment-types"
import { postChatStream } from "@/lib/chat-stream-client"
import type { ChatEvent } from "@/lib/chat-events"
import { getErrorDescription, getWelcomeMessages } from "../utils"

type Params = {
  agentId: string | string[] | undefined
  channelId?: string
  messages: MessageType[]
  setMessages: Dispatch<SetStateAction<MessageType[]>>
  userInput: string
  setUserInput: (value: string) => void
  loading: boolean
  setLoading: (value: boolean) => void
  editingMessageId: string | null
  setEditingMessageId: (id: string | null) => void
  editingRoutine: SavedRoutine | null
  setEditingRoutine: (routine: SavedRoutine | null) => void
  /** Événements en direct du tour (recherches web) ; null = fin du tour, on efface. */
  onLiveEvent: (event: ChatEvent | null) => void
  /** Fichiers choisis : ils ne sont enregistrés (R2) qu'au moment de l'envoi, via uploadAttachments. */
  hasAttachments: boolean
  uploadAttachments: () => Promise<AttachmentInfo[] | null>
  clearAttachments: () => void
  restoreAttachments: (infos: AttachmentInfo[]) => void
}

/** Envoi d'un message : gère la troncature (édition), le POST et les erreurs. */
export function useSendMessage(p: Params) {
  const {
    agentId, channelId, messages, setMessages, userInput, setUserInput, loading, setLoading,
    editingMessageId, setEditingMessageId, editingRoutine, setEditingRoutine, onLiveEvent,
    hasAttachments, uploadAttachments, clearAttachments, restoreAttachments,
  } = p

  // Bouton « Stop » : ferme la connexion, le serveur coupe alors l'agent en cours.
  const abortRef = useRef<AbortController | null>(null)
  const stop = () => abortRef.current?.abort()

  /** Supprime le message édité côté serveur. Retourne false si l'envoi doit être annulé. */
  const deleteEditedMessage = async () => {
    try {
      if (channelId) {
        await axios.patch(`/api/channels/${encodeURIComponent(channelId)}/chat`, { messageId: editingMessageId })
      } else {
        await axios.patch("/api/agent/chat/edit", { agentId, messageId: editingMessageId })
      }
      return true
    } catch (error) {
      // 404 : rien de sauvegardé côté serveur, la troncature locale suffit.
      if (axios.isAxiosError(error) && error.response?.status === 404) return true
      toast.add({ type: "error", title: "Unable to edit message", description: getErrorDescription(error) })
      return false
    }
  }

  const handleMessageSend = async () => {
    const trimmed = userInput.trim()
    if ((!trimmed && !hasAttachments) || (!agentId && !channelId) || loading) return

    setLoading(true)

    // Les fichiers sont enregistrés maintenant, avant toute modification de la conversation :
    // si l'envoi d'un fichier échoue, rien n'est supprimé ni envoyé.
    const attachments = hasAttachments ? await uploadAttachments() : []
    if (!attachments) {
      setLoading(false)
      return
    }

    let baseMessages = messages
    let activeRoutineId = editingRoutine?.id

    if (editingMessageId) {
      const index = messages.findIndex((m) => m.id === editingMessageId)

      if (index >= 0) {
        if (!(await deleteEditedMessage())) {
          setLoading(false)
          return
        }

        const kept = messages.slice(0, index)
        baseMessages = kept.length > 0 ? kept : getWelcomeMessages(channelId)

        // Le message d'accueil de l'édition de routine a peut-être été supprimé.
        if (editingRoutine && !baseMessages.some((m) => m.editingRoutineId === editingRoutine.id)) {
          setEditingRoutine(null)
          activeRoutineId = undefined
        }
      }

      setEditingMessageId(null)
    }

    const userMsg: MessageType = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
      time: new Date().toISOString(),
      ...(attachments.length > 0 ? { attachments } : {}),
    }
    const sentAttachments = attachments
    const updated = [...baseMessages, userMsg]
    setMessages(updated)
    setUserInput("")
    clearAttachments()

    const abort = new AbortController()
    abortRef.current = abort

    try {
      if (channelId) {
        const data = await postChatStream<{ messages: MessageType[] }>(
          `/api/channels/${encodeURIComponent(channelId)}/chat`,
          {
            content: trimmed,
            attachments: sentAttachments.map((a) => a.id),
            messageId: userMsg.id,
            editingRoutineId: activeRoutineId,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
          onLiveEvent,
          abort.signal
        )
        setMessages((prev) => [...prev, ...data.messages])
        return
      }

      const data = await postChatStream(
        "/api/agent/chat",
        {
          agentId,
          messages: updated,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          editingRoutineId: activeRoutineId,
        },
        onLiveEvent,
        abort.signal
      )

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "agent",
          content: data.response?.message,
          response: data.response,
          toolCards: data?.toolCards,
          editingRoutineId: activeRoutineId,
          time: new Date().toISOString(),
        },
      ])
    } catch (error) {
      if (abort.signal.aborted) {
        // Arrêt volontaire : le serveur n'a rien enregistré, on retire le message et on rend la saisie.
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id))
        setUserInput(trimmed)
        restoreAttachments(sentAttachments)
        return
      }
      toast.add({ type: "error", title: "Unable to send message", description: getErrorDescription(error) })
      setUserInput(trimmed)
      restoreAttachments(sentAttachments)
    } finally {
      onLiveEvent(null)
      abortRef.current = null
      setLoading(false)
    }
  }

  return { handleMessageSend, stop }
}