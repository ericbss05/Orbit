"use client"

import { useContext, useEffect, useRef, useState } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { AgentConfigContext } from "@/context/AgentConfigContext"
import { ConfigurationPanel } from "../ConfigurationPanel"
import { ChannelSidePanel } from "../ChannelSidePanel"
import { ChatComposer } from "./ChatComposer"
import { ChatHeader } from "./ChatHeader"
import { MessageList } from "./MessageList"
import { useChatHistory } from "./hooks/useChatHistory"
import { useMessageEdit } from "./hooks/useMessageEdit"
import { useRoutineEdit } from "./hooks/useRoutineEdit"
import { useAttachmentUploads } from "./hooks/useAttachmentUploads"
import { useSendMessage } from "./hooks/useSendMessage"
import { usePendingApprovals } from "./hooks/usePendingApprovals"
import { reduceLiveSearch, type LiveSearch } from "./liveSearch"

export type ChannelInfo = {
  id: string
  name: string
  description?: string | null
  mainAgentId?: string | null
  projectId?: string | null
  agents: { agentId: string; name: string; agentImage?: string | null }[]
}

/** Chat direct avec un agent (route /workspace/[agentId]) ou chat d'un channel. */
export function ChatPanel({ channel }: { channel?: ChannelInfo }) {
  const params = useParams()
  const channelId = channel?.id
  const agentId = channelId ? undefined : params.agentId
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const [userInput, setUserInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [liveSearch, setLiveSearch] = useState<LiveSearch | null>(null)
  const [isConfigPanelOpen, setIsConfigPanelOpen] = useState(false)

  const { agentConfig } = useContext(AgentConfigContext) ?? {}
  const uploads = useAttachmentUploads()
  const { approvals, refresh: refreshApprovals } = usePendingApprovals(agentId ? String(agentId) : undefined, channelId)

  const { messages, setMessages, historyLoading } = useChatHistory(agentId, channelId)

  const { editingMessageId, setEditingMessageId, pendingRemovalIds, startMessageEdit, cancelMessageEdit } =
    useMessageEdit({ agentId, channelId, messages, loading, setUserInput, inputRef })

  const { editingRoutine, setEditingRoutine } = useRoutineEdit({
    agentId, channelId, setMessages, setUserInput, setEditingMessageId, inputRef,
  })

  const { handleMessageSend, stop } = useSendMessage({
    agentId, channelId, messages, setMessages, userInput, setUserInput, loading, setLoading,
    editingMessageId, setEditingMessageId, editingRoutine, setEditingRoutine,
    hasAttachments: uploads.hasItems,
    uploadAttachments: uploads.uploadAll,
    clearAttachments: uploads.clear,
    restoreAttachments: uploads.setReady,
    onLiveEvent: (event) => setLiveSearch((current) => (event ? reduceLiveSearch(current, event) : null)),
  })

  // Une routine vient de se mettre en pause : on ouvre le panneau de droite où se valident ses actions.
  const previousApprovals = useRef(0)
  useEffect(() => {
    if (approvals.length > previousApprovals.current) setIsConfigPanelOpen(true)
    previousApprovals.current = approvals.length
  }, [approvals.length])

  // Premier message venu de « Nouvelle conversation » (?q=…) : on le pré-remplit puis on l'envoie une fois.
  const router = useRouter()
  const searchParams = useSearchParams()
  const initialMessage = searchParams.get("q")
  const initialState = useRef<"idle" | "filled" | "sent">("idle")

  useEffect(() => {
    if (!initialMessage || historyLoading || !(agentId || channelId) || initialState.current !== "idle") return
    initialState.current = "filled"
    setUserInput(initialMessage)
  }, [initialMessage, historyLoading, agentId, channelId])

  useEffect(() => {
    if (initialState.current !== "filled" || !initialMessage || userInput !== initialMessage || loading) return
    initialState.current = "sent"
    router.replace(channelId ? `/workspace/channels/${channelId}` : `/workspace/${agentId}`)
    void handleMessageSend()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userInput, loading])

  // Qui écrit : l'agent du chat direct, ou dans un channel l'agent annoncé par le serveur
  // (avant l'annonce, l'agent principal, le plus probable).
  const typingAgent = channel
    ? (channel.agents.find((a) => a.agentId === liveSearch?.typingAgentId) ??
      channel.agents.find((a) => a.agentId === channel.mainAgentId) ??
      channel.agents[0])
    : agentConfig && { agentId: agentConfig.agentId, name: agentConfig.name, agentImage: agentConfig.agentImage }

  return (
    <section
      className={`flex min-h-[620px] min-w-0 flex-col bg-background transition-[margin-right] duration-300 ease-in-out lg:h-svh lg:min-h-0 ${
        isConfigPanelOpen ? "mr-[350px]" : "mr-0"
      }`}
    >
      <ChatHeader channel={channel} pendingApprovals={approvals.length} onToggleConfig={() => setIsConfigPanelOpen((prev) => !prev)} />

      <MessageList
        agentId={agentId ? String(agentId) : ""}
        channelId={channelId}
        showAuthors={Boolean(channel)}
        liveSearch={liveSearch}
        typingAgent={typingAgent}
        defaultAgent={channel ? null : typingAgent}
        memberAgents={channel?.agents ?? []}
        messages={messages}
        loading={loading}
        historyLoading={historyLoading}
        pendingRemovalIds={pendingRemovalIds}
        onEditMessage={(message) => {
          startMessageEdit(message)
          uploads.setReady(message.attachments ?? [])
        }}
        onSuggestedReply={setUserInput}
        onRoutineSaved={(routineId) => {
          if (routineId === editingRoutine?.id) setEditingRoutine(null)
        }}
        onWorkflowResult={(result) => {
          if (!result.response) return
          setMessages((current) => [
            ...current,
            {
              id: crypto.randomUUID(),
              role: "agent",
              content: result.response?.message ?? "",
              response: result.response,
              toolCards: result.toolCards ?? [],
              agentId: result.agentId,
              agentName: result.agentName,
              agentImage: result.agentImage,
              time: new Date().toISOString(),
            },
          ])
        }}
      />

      <ChatComposer
        inputRef={inputRef}
        userInput={userInput}
        onChange={setUserInput}
        loading={loading}
        editingMessageId={editingMessageId}
        editingRoutine={editingRoutine}
        onSend={handleMessageSend}
        onStop={stop}
        uploads={uploads}
        onCancelMessageEdit={() => {
          cancelMessageEdit()
          uploads.clear()
        }}
        onCancelRoutineEdit={() => setEditingRoutine(null)}
        channel={channel}
      />

      {channel && <ChannelSidePanel open={isConfigPanelOpen} onOpenChange={setIsConfigPanelOpen} channel={channel} approvals={approvals} onApprovalsChanged={refreshApprovals} />}
      {!channel && <ConfigurationPanel open={isConfigPanelOpen} onOpenChange={setIsConfigPanelOpen} approvals={approvals} onApprovalsChanged={refreshApprovals} />}
    </section>
  )
}