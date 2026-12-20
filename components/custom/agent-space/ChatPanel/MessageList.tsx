import { useEffect, useMemo, useRef } from "react"
import { Pencil } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { MessageType } from "@/type/Message"
import { AgentResponseView } from "../AgentResponseView"
import { AttachmentList } from "../AttachmentList"
import { AGENT_BUBBLE, USER_BUBBLE } from "./constants"
import { ChatHistorySkeleton } from "./ChatHistorySkeleton"
import { LiveSearchCard } from "./LiveSearchCard"
import type { LiveSearch } from "./liveSearch"
import { TypingIndicator, AgentAvatar, type TypingAgent } from "./TypingIndicator"
import { UserMarkdown } from "./UserMarkdown"
import { computeStamps, groupMessages } from "./utils"


type Props = {
  agentId: string
  /** Channel : les routines créées ici appartiennent au groupe. */
  channelId?: string
  /** Channel : affiche l'auteur de chaque message d'agent. */
  showAuthors?: boolean
  /** Recherches web en cours, affichées en direct pendant la réponse. */
  liveSearch?: LiveSearch | null
  /** Agent qui écrit en ce moment (avatar + points colorés). */
  typingAgent?: TypingAgent | null
  /** Agent du chat privé : avatar des messages qui n'embarquent pas leur auteur. */
  defaultAgent?: TypingAgent | null
  /** Agents du channel : leur avatar actuel (couleur à jour) prime sur celui stocké dans le message. */
  memberAgents?: TypingAgent[]
  messages: MessageType[]
  loading: boolean
  historyLoading: boolean
  pendingRemovalIds: Set<string>
  onEditMessage: (message: MessageType) => void
  onSuggestedReply: (text: string) => void
  onRoutineSaved: (routineId?: string) => void
  onWorkflowResult: (result: { response?: any; toolCards?: any[]; agentId?: string; agentName?: string; agentImage?: string | null }) => void
}

export function MessageList({
  agentId,
  channelId,
  showAuthors = false,
  liveSearch = null,
  typingAgent = null,
  defaultAgent = null,
  memberAgents = [],
  messages,
  loading,
  historyLoading,
  pendingRemovalIds,
  onEditMessage,
  onSuggestedReply,
  onRoutineSaved,
  onWorkflowResult,
}: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const groups = useMemo(() => groupMessages(messages), [messages])
  const stamps = useMemo(() => computeStamps(groups), [groups])

  // Keep the latest message in view
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [messages, loading, liveSearch])

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-5 pb-6 pt-2 sm:px-8">
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4">
        {historyLoading ? (
          <ChatHistorySkeleton />
        ) : (
          <>
            {groups.map((group, groupIndex) => {
              const isUser = group.role === "user"
              return (
                <div key={groupIndex} className="flex min-w-0 flex-col gap-4">
                  {stamps[groupIndex] && (
                    <p className="text-center text-xs text-muted-foreground">{stamps[groupIndex]}</p>
                  )}
                  <div className={`flex min-w-0 flex-col gap-1.5 ${isUser ? "items-end" : "items-start"}`}>
                    {group.items.map((msg) => {
                      const fade = pendingRemovalIds.has(msg.id)
                        ? "opacity-40 transition-opacity"
                        : "transition-opacity"

                      return isUser ? (
                        <div
                          key={msg.id}
                          className={`group flex w-full min-w-0 items-center justify-end gap-1.5 ${fade}`}
                        >
                          {!loading && (
                            <Button
                              aria-label="Edit message"
                              className="size-7 shrink-0 rounded-full opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                              onClick={() => onEditMessage(msg)}
                              size="icon"
                              variant="ghost"
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          )}
                          <div className="flex min-w-0 max-w-[78%] flex-col items-end gap-1.5">
                            {msg.attachments && msg.attachments.length > 0 && (
                              <AttachmentList attachments={msg.attachments} align="end" />
                            )}
                            {msg.content.trim() && (
                              <div className={USER_BUBBLE.replace("max-w-[78%]", "max-w-full")}>
                                <UserMarkdown>{msg.content}</UserMarkdown>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div key={msg.id} className={`flex min-w-0 max-w-full items-start gap-2.5 ${fade}`}>
                          <AgentAvatar
                            agent={(() => {
                              const member = memberAgents.find((a) => a.agentId === msg.agentId)
                              return {
                                agentId: msg.agentId ?? defaultAgent?.agentId,
                                name: msg.agentName ?? member?.name ?? defaultAgent?.name,
                                agentImage: member?.agentImage ?? msg.agentImage ?? (msg.agentId ? null : defaultAgent?.agentImage),
                              }
                            })()}
                          />
                          <div className="flex min-w-0 flex-col gap-1">
                          {showAuthors && msg.agentName && (
                            <span className="flex items-center gap-1.5 pl-1 text-xs font-medium text-muted-foreground">
                              {msg.agentName}
                            </span>
                          )}
                          <div className={AGENT_BUBBLE}>
                            <AgentResponseView
                              message={msg}
                              agentId={msg.agentId ?? agentId}
                              channelId={channelId}
                              onSuggestedReply={onSuggestedReply}
                              onRoutineSaved={onRoutineSaved}
                              onWorkflowResult={(result) =>
                                onWorkflowResult({
                                  ...result,
                                  agentId: msg.agentId,
                                  agentName: msg.agentName,
                                  agentImage: msg.agentImage,
                                })
                              }
                            />
                          </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}

            {loading && liveSearch && liveSearch.searches.length + Number(liveSearch.quotaReached) > 0 && (
              <div className="flex">
                <LiveSearchCard live={liveSearch} />
              </div>
            )}
            {loading && <TypingIndicator agent={typingAgent} />}
          </>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}