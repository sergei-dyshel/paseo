import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { RecentProviderSessionsClient } from "@/components/import-session-sheet";

export type NewWorkspaceImportClient = Pick<
  DaemonClient,
  | "fetchRecentProviderSessions"
  | "importAgent"
  | "createWorkspace"
  | "archiveWorkspace"
  | "setWorkspaceTitle"
>;

/**
 * Wraps a client so each import lands in a workspace created for it, instead of the oldest
 * workspace on the session's directory. The workspace takes the imported agent's title, as a new
 * agent's workspace does. An import that fails archives the workspace it created.
 */
export function importIntoNewWorkspace(
  client: NewWorkspaceImportClient,
): RecentProviderSessionsClient {
  return {
    fetchRecentProviderSessions: (options) => client.fetchRecentProviderSessions(options),
    importAgent: async (input) => {
      if (!input.cwd) {
        throw new Error("Import requires the session's directory");
      }
      const created = await client.createWorkspace({
        source: { kind: "directory", path: input.cwd },
      });
      if (created.error || !created.workspace) {
        throw new Error(created.error ?? "Could not create a workspace for the session");
      }
      const workspaceId = created.workspace.id;
      let agent: Awaited<ReturnType<DaemonClient["importAgent"]>>;
      try {
        agent = await client.importAgent({ ...input, workspaceId });
      } catch (error) {
        await client.archiveWorkspace(workspaceId);
        throw error;
      }
      if (agent.title) {
        await client.setWorkspaceTitle(workspaceId, agent.title);
      }
      return agent;
    },
  };
}
