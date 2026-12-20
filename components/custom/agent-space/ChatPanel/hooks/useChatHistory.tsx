import { useEffect, useState } from "react"
import axios from "axios"
import type { MessageType } from "@/type/Message"
import { getWelcomeMessages } from "../utils"

/** Possède la liste des messages et la charge depuis l'historique serveur. */
export function useChatHistory(agentId: string | string[] | undefined, channelId?: string) {
  const [messages, setMessages] = useState<MessageType[]>(() => getWelcomeMessages(channelId))
  const [historyLoading, setHistoryLoading] = useState(true)

  useEffect(() => {
    if (!agentId && !channelId) return
    let ignore = false
    setHistoryLoading(true)
    const request = channelId
      ? axios.get<{ history: { messages: MessageType[] } | null }>(`/api/channels/${encodeURIComponent(channelId)}/chat`)
      : axios.get<{ history: { messages: MessageType[] } | null }>("/api/agent/chat", { params: { agentId } })
    request
      .then(({ data }) => {
        if (ignore) return
        const saved = Array.isArray(data.history?.messages) ? data.history.messages : []
        setMessages(saved.length > 0 ? saved : getWelcomeMessages(channelId))
      })
      .catch(() => {
        if (!ignore) setMessages(getWelcomeMessages(channelId))
      })
      .finally(() => {
        if (!ignore) setHistoryLoading(false)
      })
    return () => {
      ignore = true
    }
  }, [agentId, channelId])

  return { messages, setMessages, historyLoading }
}