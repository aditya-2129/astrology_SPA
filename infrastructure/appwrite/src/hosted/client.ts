import { evaluateHostedGate, type HostedGateInput } from "../gate.ts";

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
