"use client"

import { HashIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import axios from "axios"

import { ChannelDialog, type AgentOption, type ChannelListItem } from "./ChannelDialog"
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { toast } from "@/components/ui/toast"
import { AgentOrb } from "@/components/custom/AgentOrb"

/** Liste des channels + création / édition / suppression. Un agent peut être dans plusieurs channels. */
export function ChannelsSection({
  agents,
  activeChannelId,
  refreshKey,
  unread,
}: {
  agents: AgentOption[]
  activeChannelId: string | null
  refreshKey: string | null
  unread: Set<string>
}) {
  const router = useRouter()
  const [channels, setChannels] = useState<ChannelListItem[]>([])
  const [dialog, setDialog] = useState<{ open: boolean; channel: ChannelListItem | null }>({
    open: false,
    channel: null,
  })

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get<{ channels: ChannelListItem[] }>("/api/channels")
      setChannels(data.channels)
    } catch {
      setChannels([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load, refreshKey])

  useEffect(() => {
    window.addEventListener("channels-changed", load)
    return () => window.removeEventListener("channels-changed", load)
  }, [load])

  const remove = async (channel: ChannelListItem) => {
    if (!window.confirm(`Delete #${channel.name}? Its conversation will be lost.`)) return
    try {
      await axios.delete(`/api/channels/${encodeURIComponent(channel.id)}`)
      setChannels((current) => current.filter((c) => c.id !== channel.id))
      if (channel.id === activeChannelId) router.push("/workspace")
    } catch {
      toast.add({ type: "error", title: "Unable to delete channel" })
    }
  }

  return (
    <SidebarGroup className="px-2 pb-0">
      <SidebarGroupLabel>Channels</SidebarGroupLabel>
      <SidebarGroupAction
        aria-label="Create channel"
        title="Create channel"
        onClick={() => setDialog({ open: true, channel: null })}
      >
        <PlusIcon />
      </SidebarGroupAction>

      <SidebarGroupContent>
        <SidebarMenu className="gap-0.5">
          {channels.map((channel) => (
            <SidebarMenuItem key={channel.id} className="group/channel">
              <SidebarMenuButton
                isActive={channel.id === activeChannelId}
                tooltip={channel.name}
                className="h-9 gap-2 rounded-lg"
                render={<Link href={`/workspace/channels/${encodeURIComponent(channel.id)}`} />}
              >
                <AvatarTriangle agents={channel.agents} unread={unread.has(`channel:${channel.id}`)} />
                <span className={`truncate ${unread.has(`channel:${channel.id}`) ? "font-semibold" : ""}`}>{channel.name}</span>
              </SidebarMenuButton>
              <div className="absolute right-1 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md bg-sidebar group-hover/channel:flex group-data-[collapsible=icon]:hidden">
                <button
                  type="button"
                  aria-label={`Edit ${channel.name}`}
                  onClick={() => setDialog({ open: true, channel })}
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                >
                  <PencilIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${channel.name}`}
                  onClick={() => remove(channel)}
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-destructive"
                >
                  <Trash2Icon className="size-3.5" />
                </button>
              </div>
            </SidebarMenuItem>
          ))}

          {channels.length === 0 && (
            <p className="px-2 py-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
              No channels yet.
            </p>
          )}
        </SidebarMenu>
      </SidebarGroupContent>

      <ChannelDialog
        key={`${dialog.channel?.id ?? "new"}-${dialog.open}`}
        open={dialog.open}
        channel={dialog.channel}
        agents={agents}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        onSaved={(channelId) => {
          load()
          window.dispatchEvent(new Event("channels-changed"))
          router.push(`/workspace/channels/${encodeURIComponent(channelId)}`)
        }}
      />
    </SidebarGroup>
  )
}

const MAX_AVATARS = 3
const SIZE = 28 // px, côté du bloc
const DOT = 15 // px, diamètre d'un avatar

// Sommet, bas-gauche, bas-droite : les avatars forment un triangle.
const TRIANGLE: [number, number][] = [
  [(SIZE - DOT) / 2, 0],
  [0, SIZE - DOT],
  [SIZE - DOT, SIZE - DOT],
]
// Avec un ou deux agents : centré, ou côte à côte.
const LAYOUTS: Record<number, [number, number][]> = {
  1: [[(SIZE - DOT) / 2, (SIZE - DOT) / 2]],
  2: [TRIANGLE[1], TRIANGLE[2]],
  3: TRIANGLE,
}

/** Avatars du channel en triangle (3 au maximum) ; un « + » apparaît s'il y a d'autres membres. */
function AvatarTriangle({ agents, unread }: { agents: ChannelListItem["agents"]; unread: boolean }) {
  const shown = agents.slice(0, MAX_AVATARS)
  const extra = agents.length - shown.length
  const positions = LAYOUTS[shown.length] ?? []
  const ring = "absolute rounded-full"

  if (shown.length === 0) return <HashIcon className="size-4 shrink-0" />

  return (
    <span
      className="relative shrink-0"
      style={{ width: SIZE, height: SIZE }}
      title={agents.map((a) => a.name).join(", ")}
    >
      {shown.map((agent, i) => {
        const [left, top] = positions[i]
        const box = { left, top, width: DOT, height: DOT }
        return (
          <span key={agent.agentId} className={ring} style={box}>
            <AgentOrb agent={agent} size={DOT} />
          </span>
        )
      })}
      {unread && (
        <span
          role="status"
          aria-label="Unread message"
          className="absolute -left-0.5 -top-0.5 z-10 size-2.5 rounded-full bg-blue-500 ring-2 ring-sidebar"
        />
      )}
      {extra > 0 && (
        <span
          className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-foreground px-0.5 text-[8px] font-semibold leading-none text-background ring-2 ring-sidebar"
          title={`${extra} more`}
        >
          +
        </span>
      )}
    </span>
  )
}
