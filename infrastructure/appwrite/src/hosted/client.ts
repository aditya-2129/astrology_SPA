import { DATABASE_ID, type AdminPort, type RowStore } from "@arthaveda/database";
import { createAppwriteRowStore } from "@arthaveda/database/appwrite";
import { evaluateHostedGate, type HostedGateConfig, type HostedGateInput } from "../gate.ts";
import { createHostedAdminStore } from "./admin.ts";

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

  return {
    config,
    tablesDb: new sdk.TablesDB(client),
    storage: new sdk.Storage(client),
    teams: new sdk.Teams(client),
  };
}

export async function createHostedBundleFromConfig(
  config: HostedGateConfig,
): Promise<{ admin: AdminPort; rows: RowStore }> {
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
  };
}
