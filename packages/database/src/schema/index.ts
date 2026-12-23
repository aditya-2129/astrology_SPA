import { catalogueTables } from "./tables/catalogue.ts";
import { configurationTables } from "./tables/configuration.ts";
import { customerTables } from "./tables/customers.ts";
import { deliveryTables } from "./tables/delivery.ts";
import { intelligenceTables } from "./tables/intelligence.ts";
import { measurementTables } from "./tables/measurement.ts";
import { operationsTables } from "./tables/operations.ts";
import { providerTables } from "./tables/providers.ts";
import type { TableDefinition } from "./types.ts";

export const DATABASE_ID = "arthaveda";
export const DATABASE_NAME = "arthaveda";

export const ALL_TABLES: readonly TableDefinition[] = [
  ...configurationTables,
  ...catalogueTables,
  ...customerTables,
  ...providerTables,
  ...intelligenceTables,
  ...operationsTables,
  ...deliveryTables,
  ...measurementTables,
];

export const PHASE_02_TABLES: readonly TableDefinition[] = ALL_TABLES.filter((t) => t.phase === 2);

export function getTableDefinition(id: string): TableDefinition {
  const table = ALL_TABLES.find((t) => t.id === id);
  if (!table) throw new Error(`Unknown table "${id}"`);
  return table;
}

export * from "./types.ts";
export * from "./columns.ts";
export * from "./validate.ts";
