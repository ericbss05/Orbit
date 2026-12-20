"use client"

import {
  LoaderCircleIcon,
  ActivityIcon,
  BotIcon,
  FolderKanbanIcon,
  PlugIcon,
  LogOutIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { signOut, useSession } from "next-auth/react"
import { AgentOrb } from "@/components/custom/AgentOrb"
import { UsageDialog } from "./UsageIndicator"
import { useUnread } from "./useUnread"
import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import axios from "axios"
import { AgentConfigType } from "@/type/Agent"
import { usePathname } from "next/navigation"
import { ChannelsSection } from "@/components/custom/workspace/ChannelsSection"

// Extend the base agent type with the two extra fields the new
// "conversation list" look needs. Populated by /api/agent via a
// left join on agent_chat_history — null when the agent has no
// conversation yet.
type AgentListItem = AgentConfigType & {
  lastMessage?: string | null
  lastMessageTime?: string | null
}

// Cycle through the shadcn chart palette (--chart-1 .. --chart-5)
// so the list reads as lively / hand-picked rather than one
// repeated template, without introducing any custom colors.
const AVATAR_STYLES: { bg: string; shape: string }[] = [
  { bg: "bg-chart-1", shape: "rounded-full" },
  { bg: "bg-chart-2", shape: "rounded-full" },
  { bg: "bg-chart-3", shape: "rounded-2xl" },
  { bg: "bg-chart-4", shape: "rounded-full" },
  { bg: "bg-chart-5", shape: "rounded-full" },
]

function avatarStyleFor(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return AVATAR_STYLES[hash % AVATAR_STYLES.length]
}

// Date courte d'une conversation : l'heure aujourd'hui, sinon « 14 déc. ».
function formatRelativeTime(value?: string | Date | null) {
  if (!value) return undefined

  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return undefined

  if (date.toDateString() === new Date().toDateString()) {
    return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
  }
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })
}

function AgentAvatar({ agent }: { agent: AgentListItem }) {
  return <AgentOrb agent={agent} size={28} />
}

// Placeholder row matching the exact shape of a real SidebarMenuButton
// agent row (avatar + name/time line + message line), so the skeleton
// doesn't cause a layout shift once real data lands.
function AgentRowSkeleton() {
  return (
    <div className="flex items-center gap-2.5 rounded-xl px-2 py-2">
      <Skeleton className="size-7 shrink-0 rounded-full" />
      <Skeleton className="h-3.5 w-24 group-data-[collapsible=icon]:hidden" />
    </div>
  )
}

function AppSidebar() {
  const [agents, setAgents] = useState<AgentListItem[]>([])
  const [isLoadingAgents, setIsLoadingAgents] = useState(true)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [search, setSearch] = useState("")

  const { data } = useSession()
  const path = usePathname()
  const currentAgentId = getAgentIdFromPath(path)
  const currentChannelId = path?.match(/^\/workspace\/channels\/([^/]+)/)?.[1] ?? null

  const activeConversation = currentChannelId
    ? { kind: "channel" as const, id: decodeURIComponent(currentChannelId) }
    : currentAgentId
      ? { kind: "agent" as const, id: currentAgentId }
      : null
  const unread = useUnread(activeConversation)

  const userInitials = data?.user?.name
    ?.split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "U"

  useEffect(() => {
    GetUserAgents()
  }, [path])

  // Une suppression/modification depuis une page signale « agents-changed » pour rafraîchir la liste.
  useEffect(() => {
    const refresh = () => void GetUserAgents()
    window.addEventListener("agents-changed", refresh)
    return () => window.removeEventListener("agents-changed", refresh)
  }, [])

  const GetUserAgents = async () => {
    setIsLoadingAgents(true)
    try {
      const result = await axios.get("/api/agent")
      setAgents(result.data)
    } finally {
      setIsLoadingAgents(false)
    }
  }

  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)

  const handleSignOut = async () => {
    setIsSigningOut(true)
    await signOut({ callbackUrl: "/sign-in" })
  }

  const filteredAgents = useMemo(() => {
    // Les sous-agents ne sont pas des agents à part entière : ils vivent dans les channels de leur équipe.
    const ids = new Set(agents.map((a) => a.agentId))
    const topLevel = agents.filter((a) => !a.parentAgentId || !ids.has(a.parentAgentId))
    if (!search.trim()) return topLevel
    const q = search.toLowerCase()
    return topLevel.filter((agent) => agent.name?.toLowerCase().includes(q))
  }, [agents, search])

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
    >
      <SidebarHeader className="gap-4 px-4 pb-2 pt-5">
        <div className="flex items-center justify-between">
          <p className="text-2xl font-semibold leading-none tracking-tight group-data-[collapsible=icon]:hidden">
            Orbit
          </p>
          <Button
            variant="ghost"
            size="icon"
            nativeButton={false}
            aria-label="Nouvelle conversation"
            title="Nouvelle conversation"
            className="size-8 text-foreground hover:bg-sidebar-accent group-data-[collapsible=icon]:mx-auto"
            render={<Link href="/workspace" />}
          >
            <PlusIcon className="size-5" />
          </Button>
        </div>

        <div className="relative group-data-[collapsible=icon]:hidden">
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une conversation"
            className="h-10 rounded-xl border-border bg-background pl-10 shadow-none"
          />
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="px-3 pt-2">
          <SidebarGroupLabel className="px-1 text-sm font-normal text-muted-foreground">Conversations</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {isLoadingAgents ? (
                Array.from({ length: 4 }).map((_, i) => <AgentRowSkeleton key={i} />)
              ) : (
                <>
                  {filteredAgents.map((agent) => {
                    const isActive = agent.agentId === currentAgentId
                    const date = formatRelativeTime(agent.lastMessageTime)
                    const isUnread = unread.has(`agent:${agent.agentId}`)

                    return (
                      <SidebarMenuItem key={agent.agentId}>
                        <SidebarMenuButton
                          isActive={isActive}
                          tooltip={agent.name}
                          className="h-11 gap-3 rounded-xl px-2.5 hover:bg-sidebar-accent data-[active=true]:bg-sidebar-accent"
                          render={<Link href={"/workspace/" + agent.agentId} />}
                        >
                          <span className="relative shrink-0">
                            <AgentAvatar agent={agent} />
                            {isUnread && <UnreadDot />}
                          </span>
                          <span className={`min-w-0 flex-1 truncate text-[15px] ${isUnread ? "font-semibold" : "font-medium"}`}>
                            {agent.name}
                          </span>
                          {date && (
                            <span className="shrink-0 self-start pt-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                              {date}
                            </span>
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )
                  })}

                  {filteredAgents.length === 0 && (
                    <div className="px-2 py-6 text-center text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                      Aucun agent trouvé.
                    </div>
                  )}
                </>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <ChannelsSection
          agents={agents}
          activeChannelId={currentChannelId ? decodeURIComponent(currentChannelId) : null}
          refreshKey={path}
          unread={unread}
        />
      </SidebarContent>

      <SidebarFooter className="gap-1 px-3 pb-4 pt-2">
        <SidebarMenu className="gap-1">
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={path === "/workspace/agents"}
              tooltip="Agents"
              className="h-10 gap-3 rounded-xl px-2.5 text-[15px] data-[active=true]:bg-sidebar-accent"
              render={<Link href="/workspace/agents" />}
            >
              <BotIcon className="size-[18px]" />
              <span>Agents</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={path.startsWith("/workspace/projects")}
              tooltip="Projets"
              className="h-10 gap-3 rounded-xl px-2.5 text-[15px] data-[active=true]:bg-sidebar-accent"
              render={<Link href="/workspace/projects" />}
            >
              <FolderKanbanIcon className="size-[18px]" />
              <span>Projets</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={path === "/workspace/connections"}
              tooltip="Connexions"
              className="h-10 gap-3 rounded-xl px-2.5 text-[15px] data-[active=true]:bg-sidebar-accent"
              render={<Link href="/workspace/connections" />}
            >
              <PlugIcon className="size-[18px]" />
              <span>Connexions</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        <Popover open={userMenuOpen} onOpenChange={setUserMenuOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                aria-label="Menu utilisateur"
                className="mt-2 flex h-auto w-full items-center justify-start gap-3 rounded-xl px-2 py-2 text-left font-normal hover:bg-sidebar-accent group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
              />
            }
          >
            {data?.user ? (
              <Avatar className="size-8">
                <AvatarImage src={data?.user?.image ?? ""} alt={data?.user?.name ?? "User"} />
                <AvatarFallback className="bg-muted text-xs text-muted-foreground">{userInitials}</AvatarFallback>
              </Avatar>
            ) : (
              <Skeleton className="size-8 rounded-full" />
            )}
            {data?.user ? (
              <span className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                <span className="block truncate text-sm font-medium leading-tight text-sidebar-foreground">{data.user.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{data.user.email}</span>
              </span>
            ) : (
              <Skeleton className="h-8 w-32 group-data-[collapsible=icon]:hidden" />
            )}
          </PopoverTrigger>

          <PopoverContent side="top" align="start" sideOffset={8} className="w-60 gap-1 border-border bg-popover p-2">
            <Button
              type="button"
              variant="ghost"
              className="w-full justify-start"
              onClick={() => {
                setUserMenuOpen(false)
                setUsageOpen(true)
              }}
            >
              <ActivityIcon className="size-4" />
              Utilisation
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={isSigningOut}
              onClick={handleSignOut}
            >
              {isSigningOut ? <LoaderCircleIcon className="size-4 animate-spin" /> : <LogOutIcon className="size-4" />}
              {isSigningOut ? "Déconnexion…" : "Se déconnecter"}
            </Button>
          </PopoverContent>
        </Popover>
      </SidebarFooter>
      <UsageDialog open={usageOpen} onOpenChange={setUsageOpen} />
    </Sidebar>
  )
}

/** Point bleu « message non lu », posé sur le coin d'un avatar. */
function UnreadDot() {
  return (
    <span
      role="status"
      aria-label="Unread message"
      className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-blue-500 ring-2 ring-sidebar"
    />
  )
}

function getAgentIdFromPath(path: string | null) {
  const match = path?.match(/^\/workspace\/([^/]+)/)
  const agentId = match?.[1]

  if (!agentId || agentId === "create" || agentId === "create-agent" || agentId === "channels" || agentId === "agents" || agentId === "connections") return null

  return decodeURIComponent(agentId)
}

export default AppSidebar