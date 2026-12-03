import { describe, expect, it, vi } from "vitest";
import {
  importIntoNewWorkspace,
  type NewWorkspaceImportClient,
} from "@/hooks/import-into-new-workspace";

const IMPORT_INPUT = {
  providerId: "claude",
  providerHandleId: "session-1",
  cwd: "/repo/project",
};

function createFakeClient(options: { importError?: Error } = {}) {
  const calls: string[] = [];
  const client = {
    fetchRecentProviderSessions: vi.fn(),
    createWorkspace: vi.fn(async () => {
      calls.push("createWorkspace");
      return { workspace: { id: "wks_new" }, error: null };
    }),
    importAgent: vi.fn(async () => {
      calls.push("importAgent");
      if (options.importError) throw options.importError;
      return { id: "agent-1", title: "CR-321457566 review" };
    }),
    archiveWorkspace: vi.fn(async () => {
      calls.push("archiveWorkspace");
      return {};
    }),
    setWorkspaceTitle: vi.fn(async () => {
      calls.push("setWorkspaceTitle");
      return { title: "CR-321457566 review" };
    }),
  };
  // The fake implements only what the wrapper reads from each response.
  return {
    client,
    calls,
    wrapped: importIntoNewWorkspace(client as unknown as NewWorkspaceImportClient),
  };
}

describe("importIntoNewWorkspace", () => {
  it("imports into a workspace created for the session and names it after the agent", async () => {
    const { client, calls, wrapped } = createFakeClient();

    const agent = await wrapped.importAgent(IMPORT_INPUT);

    expect(agent).toMatchObject({ id: "agent-1" });
    expect(calls).toEqual(["createWorkspace", "importAgent", "setWorkspaceTitle"]);
    expect(client.createWorkspace).toHaveBeenCalledWith({
      source: { kind: "directory", path: "/repo/project" },
    });
    expect(client.importAgent).toHaveBeenCalledWith({ ...IMPORT_INPUT, workspaceId: "wks_new" });
    expect(client.setWorkspaceTitle).toHaveBeenCalledWith("wks_new", "CR-321457566 review");
  });

  it("archives the workspace it created when the import fails", async () => {
    const { client, calls, wrapped } = createFakeClient({
      importError: new Error("provider session is unavailable"),
    });

    await expect(wrapped.importAgent(IMPORT_INPUT)).rejects.toThrow(
      "provider session is unavailable",
    );

    expect(calls).toEqual(["createWorkspace", "importAgent", "archiveWorkspace"]);
    expect(client.archiveWorkspace).toHaveBeenCalledWith("wks_new");
  });
});
