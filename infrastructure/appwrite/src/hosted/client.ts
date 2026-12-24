import type { MemberAdminPort } from "@arthaveda/core";
import { DATABASE_ID, type AdminPort, type RowStore } from "@arthaveda/database";
import { createAppwriteRowStore } from "@arthaveda/database/appwrite";
import type { AnonymousProbe, UserProbe } from "../check.ts";
import { evaluateHostedGate, type HostedGateConfig, type HostedGateInput } from "../gate.ts";
import { createHostedAdminStore } from "./admin.ts";
import { createHostedMemberPort } from "./members.ts";
import { PRIVATE_FILES_BUCKET } from "../resources/bucket.ts";

/**
 * Checks the hosted gate before importing node-appwrite or creating any client.
 */
export async function createGatedHostedClients(input: HostedGateInput) {
  const config = evaluateHostedGate(input);
  const sdk = await import("node-appwrite");
  const client = new sdk.Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setKey(config.apiKey);

  const openClient = () =>
    new sdk.Client().setEndpoint(config.endpoint).setProject(config.projectId);
  const databaseId = DATABASE_ID;
  const bucketId = PRIVATE_FILES_BUCKET.id;
  // Calls made without the API key, to confirm that outsiders are refused.
  const probeFor = (open: InstanceType<typeof sdk.Client>): AnonymousProbe => {
    const tables = new sdk.TablesDB(open);
    const storage = new sdk.Storage(open);
    const functions = new sdk.Functions(open);
    return {
      getRow: (tableId, rowId) => tables.getRow({ databaseId, tableId, rowId }),
      listRows: (tableId) => tables.listRows({ databaseId, tableId }),
      createRow: (tableId, rowId, data) => tables.createRow({ databaseId, tableId, rowId, data }),
      listFiles: () => storage.listFiles({ bucketId }),
      getFile: (fileId) => storage.getFile({ bucketId, fileId }),
      createFile: (fileId) =>
        storage.createFile({ bucketId, fileId, file: new File(["synthetic"], "probe.txt") }),
      startFunction: (functionId) => functions.createExecution({ functionId, async: true }),
    };
  };
  const anonymous = probeFor(openClient());
  const signedIn = (session: string): UserProbe => {
    const open = openClient().setSession(session);
    return {
      ...probeFor(open),
      async identity() {
        const user = await new sdk.Account(open).get();
        const list = await new sdk.Teams(open).list();
        return { userId: user.$id, teamIds: list.teams.map((t) => t.$id) };
      },
    };
  };

  return {
    config,
    anonymous,
    signedIn,
    tablesDb: new sdk.TablesDB(client),
    storage: new sdk.Storage(client),
    teams: new sdk.Teams(client),
    /** The number only. Nothing about a user leaves this function. */
    countUsers: async () => (await new sdk.Users(client).list({ total: true })).total,
  };
}

export async function createHostedBundleFromConfig(config: HostedGateConfig): Promise<{
  admin: AdminPort;
  rows: RowStore;
  anonymous: AnonymousProbe;
  signedIn: (session: string) => UserProbe;
  members: MemberAdminPort;
}> {
  const clients = await createGatedHostedClients({
    command: "plan",
    target: "hosted",
    project: config.projectId,
    env: {
      ARTHAVEDA_INFRA_ENDPOINT: config.endpoint,
      ARTHAVEDA_INFRA_PROJECT_ID: config.projectId,
      ARTHAVEDA_INFRA_API_KEY: config.apiKey,
      ARTHAVEDA_INFRA_ALLOW: config.mode,
    },
  });
  return {
    admin: createHostedAdminStore({
      tablesDb: clients.tablesDb,
      storage: clients.storage,
      teams: clients.teams,
    }),
    rows: createAppwriteRowStore(clients.tablesDb, DATABASE_ID),
    anonymous: clients.anonymous,
    signedIn: clients.signedIn,
    members: createHostedMemberPort(clients.teams),
  };
}
