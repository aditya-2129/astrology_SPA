import { contentColumns, enumCol, index, int, str, unique, versionedColumns } from "../columns.ts";
import type { TableDefinition } from "../types.ts";

export const intelligenceTables: readonly TableDefinition[] = [
  {
    id: "report_definitions",
    name: "report_definitions",
    phase: 11,
    group: "intelligence",
    sensitivity: "P1",
    permissions: [],
    rowSecurity: false,
    columns: [...versionedColumns()],
    indexes: [
      unique("uq_key_version", ["defKey", "version"]),
      index("ix_status_key", ["status", "defKey"]),
    ],
    dependsOn: ["calculation_plans", "knowledge_library"],
  },
  {
    id: "interpretation_rules",
    name: "interpretation_rules",
    phase: 9,
    group: "intelligence",
    sensitivity: "P1",
    permissions: [],
    rowSecurity: false,
    columns: [...contentColumns(), int("priority", { min: 0, max: 9999 })],
    indexes: [
      unique("uq_set_key_version", ["ruleSetKey", "defKey", "version"]),
      index("ix_set_status_priority", ["ruleSetKey", "status", "priority"]),
    ],
    dependsOn: ["settings"],
  },
  {
    id: "knowledge_library",
    name: "knowledge_library",
    phase: 9,
    group: "intelligence",
    sensitivity: "P1",
    permissions: [],
    rowSecurity: false,
    columns: [
      ...contentColumns(),
      str("languageCode", 12),
      enumCol("kind", ["interpretation", "remedy", "glossary", "disclaimer", "frame"]),
    ],
    indexes: [
      unique("uq_set_key_lang_version", ["ruleSetKey", "defKey", "languageCode", "version"]),
      index("ix_set_status_kind", ["ruleSetKey", "status", "kind"]),
    ],
    dependsOn: ["languages"],
  },
  {
    id: "prompt_templates",
    name: "prompt_templates",
    phase: 10,
    group: "intelligence",
    sensitivity: "P1",
    permissions: [],
    rowSecurity: false,
    columns: [
      ...versionedColumns(),
      str("languageCode", 12),
      enumCol("purpose", ["chapter", "summary", "translation"]),
    ],
    indexes: [
      unique("uq_key_lang_version", ["defKey", "languageCode", "version"]),
      index("ix_purpose_lang_status", ["purpose", "languageCode", "status"]),
    ],
    dependsOn: ["languages", "service_providers"],
  },
  {
    id: "pdf_templates",
    name: "pdf_templates",
    phase: 12,
    group: "intelligence",
    sensitivity: "P1",
    permissions: [],
    rowSecurity: false,
    columns: [...versionedColumns(), str("rendererKey", 64)],
    indexes: [
      unique("uq_key_version", ["defKey", "version"]),
      index("ix_status_key", ["status", "defKey"]),
    ],
    dependsOn: ["languages"],
  },
];
