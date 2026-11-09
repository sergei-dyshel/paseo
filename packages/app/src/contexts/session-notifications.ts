import type {
  AgentAttentionNotificationPayload,
  AgentAttentionReason,
  NotificationPermissionRequest,
} from "@getpaseo/protocol/agent-attention-notification";
import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import {
  normalizeNotificationPreferences,
  shouldDeliverNotification,
  type NotificationPreferences,
} from "@getpaseo/protocol/notification-preferences";
import type { QueryClient } from "@tanstack/react-query";
import { resolveAgentLabel } from "@/agent-presentation";
import { APP_SETTINGS_QUERY_KEY, type AppSettings } from "@/hooks/use-settings/storage";
import { loadProjectIconDataUri } from "@/projects/icons";
import type { SessionState, WorkspaceDescriptor } from "@/stores/session-store";
import { selectWorkspace } from "@/stores/session-store-hooks/selectors";
import { buildAgentAttentionNotificationText } from "@/utils/agent-attention-notification-text";
import { getIsAppActivelyVisible } from "@/utils/app-visibility";
import type { OsNotificationPayload } from "@/utils/os-notifications";

type TerminalAttentionPayload = Extract<
  SessionOutboundMessage,
  { type: "terminal_attention_required" }
>["payload"];

type PluginNotificationPayload = Extract<
  SessionOutboundMessage,
  { type: "plugin.notification" }
>["payload"];

export type OsNotificationSender = (payload: OsNotificationPayload) => Promise<boolean>;

export function getCurrentNotificationPreferences(
  queryClient: Pick<QueryClient, "getQueryData">,
): NotificationPreferences {
  return normalizeNotificationPreferences(
    queryClient.getQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY)?.notifications,
  );
}

const getLatestPermissionRequest = (
  session: SessionState | undefined,
  agentId: string,
): NotificationPermissionRequest | null => {
  if (!session) {
    return null;
  }

  let latest: NotificationPermissionRequest | null = null;
  for (const pending of session.pendingPermissions.values()) {
    if (pending.agentId === agentId) {
      latest = pending.request;
    }
  }
  if (latest) {
    return latest;
  }

  const agentPending = session.agents.get(agentId)?.pendingPermissions;
  if (agentPending && agentPending.length > 0) {
    return agentPending[agentPending.length - 1] as NotificationPermissionRequest;
  }

  return null;
};

interface AgentAttentionEvent {
  agentId: string;
  reason: AgentAttentionReason;
  notification?: AgentAttentionNotificationPayload;
}

// the icon decorates the notification, so a host slow to answer must not hold it back
const NOTIFICATION_ICON_TIMEOUT_MS = 1_000;

async function loadNotificationProjectIcon(
  queryClient: QueryClient,
  serverId: string,
  session: SessionState | undefined,
  workspace: WorkspaceDescriptor | null,
): Promise<string | undefined> {
  const project = workspace ? session?.projects.get(workspace.projectId) : undefined;
  if (!project) {
    return undefined;
  }
  const icon = loadProjectIconDataUri(queryClient, {
    serverId,
    projectId: project.projectId,
    iconWorkingDir: project.projectRootPath,
    customIconRevision: project.projectCustomIconRevision,
    iconRevision: project.projectIconRevision,
  }).catch(() => null);
  const timeout = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), NOTIFICATION_ICON_TIMEOUT_MS);
  });
  return (await Promise.race([icon, timeout])) ?? undefined;
}

/**
 * The daemon's notification body previews the agent's last message, which is what
 * mobile push shows. The desktop names where the agent lives and what it wants, from
 * the records the renderer already holds. The daemon's `data` is kept because click
 * routing reads serverId/workspaceId/agentId from it.
 */
function buildAgentAttentionOsNotification(
  serverId: string,
  session: SessionState | undefined,
  event: AgentAttentionEvent,
): { payload: OsNotificationPayload; workspace: WorkspaceDescriptor | null } | null {
  const agent = session?.agents.get(event.agentId) ?? session?.agentDetails.get(event.agentId);
  const workspaceId = agent?.workspaceId ?? event.notification?.data.workspaceId;
  if (!workspaceId) {
    return null;
  }
  const workspace = session
    ? selectWorkspace({ sessions: { [serverId]: session } }, serverId, workspaceId)
    : null;
  const text = buildAgentAttentionNotificationText({
    serverId,
    agentId: event.agentId,
    workspaceId,
    reason: event.reason,
    tabName: resolveAgentLabel(agent?.title),
    workspaceName: workspace?.name ?? null,
    projectName: workspace?.projectCustomName ?? workspace?.projectDisplayName ?? null,
    permissionRequest:
      event.reason === "permission" ? getLatestPermissionRequest(session, event.agentId) : null,
    backgroundWork: agent?.backgroundWork,
  });
  const payload = {
    ...text,
    data: event.notification?.data ?? {
      serverId,
      workspaceId,
      agentId: event.agentId,
      reason: event.reason,
    },
  };
  return { payload, workspace };
}

export function deliverAgentAttentionOsNotification(input: {
  serverId: string;
  params: {
    agentId: string;
    reason: "finished" | "error" | "permission";
    timestamp: string;
    notification?: AgentAttentionNotificationPayload;
  };
  appState?: string;
  isActivelyVisible?: boolean;
  session: SessionState | undefined;
  attentionNotified: Map<string, number>;
  preferences: NotificationPreferences;
  /** Query client that looks up the project icon. A notification sent without one has no icon. */
  queryClient?: QueryClient;
  sendNotification: OsNotificationSender;
}): boolean {
  const attentionFocusedAgentId = input.session?.focusedAgentId ?? null;
  const isActivelyVisible =
    input.isActivelyVisible ?? getIsAppActivelyVisible(input.appState ?? "active");
  const isAwayFromAgent = !isActivelyVisible || attentionFocusedAgentId !== input.params.agentId;
  if (!isAwayFromAgent) {
    return false;
  }

  if (
    !shouldDeliverNotification(input.preferences, {
      kind: "agent",
      reason: input.params.reason,
    })
  ) {
    return false;
  }

  const timestampMs = new Date(input.params.timestamp).getTime();
  const lastNotified = input.attentionNotified.get(input.params.agentId);
  if (lastNotified && lastNotified >= timestampMs) {
    return false;
  }
  input.attentionNotified.set(input.params.agentId, timestampMs);

  const notification = buildAgentAttentionOsNotification(
    input.serverId,
    input.session,
    input.params,
  );
  if (!notification) {
    return false;
  }

  const { queryClient } = input;
  if (!queryClient) {
    void input.sendNotification(notification.payload);
    return true;
  }
  void loadNotificationProjectIcon(
    queryClient,
    input.serverId,
    input.session,
    notification.workspace,
  ).then((icon) => input.sendNotification({ ...notification.payload, icon }));
  return true;
}

export function deliverTerminalAttentionOsNotification(input: {
  serverId: string;
  payload: TerminalAttentionPayload;
  preferences: NotificationPreferences;
  sendNotification: OsNotificationSender;
}): boolean {
  if (!input.payload.shouldNotify) {
    return false;
  }
  if (
    !shouldDeliverNotification(input.preferences, {
      kind: "terminal",
      reason: input.payload.reason,
    })
  ) {
    return false;
  }
  void input.sendNotification({
    title: input.payload.title,
    body: input.payload.body,
    data: {
      serverId: input.payload.serverId ?? input.serverId,
      terminalId: input.payload.terminalId,
      cwd: input.payload.cwd,
      ...(input.payload.workspaceId ? { workspaceId: input.payload.workspaceId } : {}),
    },
  });
  return true;
}

export function deliverPluginOsNotification(input: {
  serverId: string;
  payload: PluginNotificationPayload;
  preferences: NotificationPreferences;
  sendNotification: OsNotificationSender;
}): boolean {
  if (!input.payload.shouldNotify) {
    return false;
  }
  if (
    !shouldDeliverNotification(input.preferences, {
      kind: "plugin",
      pluginId: input.payload.pluginId,
    })
  ) {
    return false;
  }
  void input.sendNotification({
    title: input.payload.title,
    body: input.payload.body,
    data: {
      kind: "plugin",
      serverId: input.payload.serverId ?? input.serverId,
      pluginId: input.payload.pluginId,
      notificationId: input.payload.notificationId,
      ...(input.payload.open ? { open: input.payload.open } : {}),
      ...(input.payload.data ? { data: input.payload.data } : {}),
    },
  });
  return true;
}
