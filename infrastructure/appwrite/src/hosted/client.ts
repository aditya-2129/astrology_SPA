import { DATABASE_ID, type AdminPort, type RowStore } from "@arthaveda/database";
import { createAppwriteRowStore } from "@arthaveda/database/appwrite";
import type { AnonymousProbe } from "../check.ts";
import { evaluateHostedGate, type HostedGateConfig, type HostedGateInput } from "../gate.ts";
import { createHostedAdminStore } from "./admin.ts";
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

  // No key and no session: used only to confirm that outsiders are refused.
  const open = new sdk.Client().setEndpoint(config.endpoint).setProject(config.projectId);
  const openTables = new sdk.TablesDB(open);
  const openStorage = new sdk.Storage(open);
  const openFunctions = new sdk.Functions(open);
  const databaseId = DATABASE_ID;
  const bucketId = PRIVATE_FILES_BUCKET.id;
  const anonymous: AnonymousProbe = {
    getRow: (tableId, rowId) => openTables.getRow({ databaseId, tableId, rowId }),
    listRows: (tableId) => openTables.listRows({ databaseId, tableId }),
    createRow: (tableId, rowId, data) => openTables.createRow({ databaseId, tableId, rowId, data }),
    listFiles: () => openStorage.listFiles({ bucketId }),
    getFile: (fileId) => openStorage.getFile({ bucketId, fileId }),
    createFile: (fileId) =>
      openStorage.createFile({ bucketId, fileId, file: new File(["synthetic"], "probe.txt") }),
    startFunction: (functionId) => openFunctions.createExecution({ functionId, async: true }),
  };

  return {
    config,
    anonymous,
    tablesDb: new sdk.TablesDB(client),
    storage: new sdk.Storage(client),
    teams: new sdk.Teams(client),
  };
}

export async function createHostedBundleFromConfig(
  config: HostedGateConfig,
): Promise<{ admin: AdminPort; rows: RowStore; anonymous: AnonymousProbe }> {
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
  };
}
