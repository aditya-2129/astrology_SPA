import { AppError } from "@arthaveda/core";
import type { Row, RowOperation, RowQuery, RowStore, TableId } from "./store/port.ts";

export type ServiceIdentity =
  | "web_server"
  | "report_engine"
  | "delivery_engine"
  | "migration_operator"
  | "config_admin"
  | "admin_security"
  | "admin_members"
  | "guest_transfer"
  | "order_progress"
  | "guest_checkout"
  | "guest_privacy"
  | "retention"
  | "whatsapp_webhook"
  | "account_signin"
  | "account_service"
  | "calculation"
  | "calculation_review"
  | "consent_reader"
  | "birth_reader"
  | "birth_correction"
  | "content_import"
  | "content_admin"
  | "content_reader"
  | "content_impact"
  | "definition_reader"
  | "definition_import"
  | "definition_admin"
  | "report_writer"
  | "pdf_writer"
  | "report_reader"
  | "report_check"
  | "report_review"
  | "site_reader";

export interface TableAccessRule {
  readonly read: readonly TableId[];
  readonly write: readonly TableId[];
  /** Tables that accept new rows only. The audit log always does. */
  readonly createOnly?: readonly TableId[];
  /** Tables whose rows can be changed but never added. */
  readonly changeOnly?: readonly TableId[];
  /** Tables that can be read by row ID only, never listed or searched. */
  readonly byIdOnly?: readonly TableId[];
  /** Tables that can be listed only with an exact value for this field. */
  readonly listBy?: Readonly<Partial<Record<TableId, string>>>;
}

export const SERVICE_ACCESS_MATRIX: Record<ServiceIdentity, TableAccessRule> = {
  web_server: {
    read: [],
    write: [],
  },
  report_engine: {
    read: ["orders", "jobs", "usage_counters", "product_versions"],
    write: ["orders", "jobs", "usage_counters"],
  },
  delivery_engine: {
    read: ["orders", "jobs", "usage_counters", "access_tokens"],
    write: ["orders", "jobs", "usage_counters", "access_tokens"],
  },
  migration_operator: {
    read: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "usage_counters",
    ],
    write: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "usage_counters",
    ],
  },
  // Configuration, products and pages, for signed-in admins only.
  config_admin: {
    read: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "product_categories",
      "page_content",
      "form_definitions",
      "calculation_plans",
      "report_definitions",
      "pdf_templates",
      "audit_logs",
    ],
    write: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "product_categories",
      "page_content",
      "audit_logs",
    ],
  },
  // The public pages, and the notice that someone agrees to. No person, no order and no report, and nothing can be written. A page is
  // read only by the ID that the active release names, so a draft cannot be found.
  site_reader: {
    read: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "page_content",
    ],
    write: [],
    byIdOnly: ["page_content"],
  },
  // Admin sign-in, membership and attempt counting.
  admin_security: {
    read: ["audit_logs", "usage_counters"],
    write: ["audit_logs", "usage_counters"],
  },
  // The current state of each admin member. In `settings` it may write those rows and no others.
  admin_members: {
    read: ["settings", "audit_logs"],
    write: ["settings", "audit_logs"],
  },
  // Placing and viewing a guest order. It can never see a customer, a birth profile or a choice,
  // and cannot search orders, so it cannot learn whether a number was used before.
  order_progress: { read: ["jobs"], write: [], listBy: { jobs: "orderId" } },
  guest_transfer: {
    read: ["access_tokens", "orders", "usage_counters"],
    write: ["access_tokens", "usage_counters"],
    byIdOnly: ["orders"],
    listBy: { access_tokens: "tokenHash" },
  },
  guest_checkout: {
    read: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "orders",
      "access_tokens",
      "usage_counters",
    ],
    write: [
      "customers",
      "birth_profiles",
      "consents",
      "orders",
      "jobs",
      "access_tokens",
      "usage_counters",
    ],
    createOnly: ["customers", "birth_profiles", "consents", "orders", "jobs", "access_tokens"],
    byIdOnly: ["orders"],
    listBy: { access_tokens: "tokenHash" },
  },
  // A guest removing access or deleting the details of one order they can open.
  guest_privacy: {
    read: [
      "orders",
      "jobs",
      "customers",
      "birth_profiles",
      "access_tokens",
      "calculation_cache",
      "reports",
      "report_reviews",
    ],
    write: [
      "orders",
      "jobs",
      "customers",
      "birth_profiles",
      "consents",
      "access_tokens",
      "calculation_cache",
      "reports",
      "report_reviews",
      "audit_logs",
    ],
    createOnly: ["consents"],
    changeOnly: ["calculation_cache", "reports", "report_reviews"],
    byIdOnly: ["orders", "jobs", "customers", "birth_profiles"],
    listBy: {
      access_tokens: "tokenHash",
      calculation_cache: "scopeId",
      reports: "orderId",
      report_reviews: "reportId",
    },
  },
  // The clean-up. It finds rows by date and empties them.
  retention: {
    read: [
      "orders",
      "jobs",
      "customers",
      "birth_profiles",
      "access_tokens",
      "signin_challenges",
      "customer_access",
      "account_orders",
      "calculation_cache",
      "provider_usage",
      "reports",
      "report_reviews",
      "audit_logs",
    ],
    write: [
      "orders",
      "jobs",
      "customers",
      "birth_profiles",
      "access_tokens",
      "signin_challenges",
      "customer_access",
      "account_orders",
      "calculation_cache",
      "provider_usage",
      "reports",
      "report_reviews",
      "audit_logs",
    ],
    changeOnly: ["calculation_cache", "provider_usage", "reports", "report_reviews"],
    byIdOnly: ["provider_usage"],
  },
  // Meta's calls. It can only mark a sign-in that already exists.
  whatsapp_webhook: {
    read: ["signin_challenges"],
    write: ["signin_challenges"],
    changeOnly: ["signin_challenges"],
    byIdOnly: ["signin_challenges"],
  },
  // Signing in. No identity of customer accounts can list or search customers, so none can find
  // out whether a number is known.
  account_signin: {
    read: ["signin_challenges", "customer_access", "customers", "usage_counters"],
    write: [
      "signin_challenges",
      "customer_access",
      "customers",
      "consents",
      "usage_counters",
      "audit_logs",
    ],
    createOnly: ["consents"],
    byIdOnly: ["signin_challenges", "customers", "usage_counters"],
    listBy: { customer_access: "accountId" },
  },
  // A signed-in account. It sees an order only by its ID, and never a birth profile.
  account_service: {
    read: ["customer_access", "customers", "account_orders", "orders", "products"],
    write: ["customer_access", "customers", "account_orders", "consents", "audit_logs"],
    createOnly: ["consents"],
    byIdOnly: ["customers", "orders", "products"],
    listBy: { customer_access: "accountId", account_orders: "accountId" },
  },
  // Calls to AstrologyAPI: the budget, the usage rows and the saved answers of one order. It can
  // never see a customer or a birth profile, and cannot search orders or jobs.
  calculation: {
    read: [
      "astrology_endpoints",
      "calculation_plans",
      "calculation_cache",
      "provider_usage",
      "usage_counters",
      "orders",
      "jobs",
    ],
    write: ["calculation_cache", "provider_usage", "usage_counters", "orders", "jobs"],
    createOnly: ["calculation_cache"],
    changeOnly: ["orders", "jobs"],
    byIdOnly: ["orders", "jobs", "usage_counters"],
    listBy: { calculation_cache: "scopeId", provider_usage: "orderId" },
  },
  // A person letting one held calculation continue. It starts no call and gives no money back.
  calculation_review: {
    read: ["orders", "jobs", "provider_usage", "calculation_cache"],
    write: ["orders", "jobs", "provider_usage", "calculation_cache", "audit_logs"],
    changeOnly: ["orders", "jobs", "provider_usage", "calculation_cache"],
    byIdOnly: ["orders", "jobs", "provider_usage"],
    listBy: { calculation_cache: "scopeId" },
  },
  // The engine opening the birth details of the order it works on. Nothing else, and no search.
  consent_reader: { read: ["consents"], write: [], listBy: { consents: "subjectId" } },
  birth_reader: {
    read: ["birth_profiles"],
    write: [],
    byIdOnly: ["birth_profiles"],
  },
  // A person correcting the birth details of one open order. It never sees a customer. A report
  // made from the old details is replaced, but its words are not read.
  birth_correction: {
    read: ["orders", "jobs", "birth_profiles", "calculation_cache", "reports"],
    write: ["orders", "jobs", "birth_profiles", "calculation_cache", "reports", "audit_logs"],
    changeOnly: ["orders", "calculation_cache", "reports"],
    byIdOnly: ["orders", "jobs", "birth_profiles", "reports"],
    listBy: { calculation_cache: "scopeId" },
  },
  // Adds versions of rules and texts, as a draft or as checked by AI. It can never approve.
  content_import: {
    read: ["interpretation_rules", "knowledge_library"],
    write: ["interpretation_rules", "knowledge_library"],
    createOnly: ["interpretation_rules", "knowledge_library"],
  },
  // The owner approving, publishing and withdrawing. It can never change a word.
  content_admin: {
    read: ["interpretation_rules", "knowledge_library", "settings", "audit_logs"],
    write: ["interpretation_rules", "knowledge_library", "settings", "audit_logs"],
    changeOnly: ["interpretation_rules", "knowledge_library"],
  },
  // What a report is made of: a release, what was withdrawn, and the definitions of a product.
  // The engine and the order form read it. No person and no order is in these tables.
  content_reader: {
    read: [
      "interpretation_rules",
      "knowledge_library",
      "settings",
      "form_definitions",
      "calculation_plans",
      "report_definitions",
      "pdf_templates",
    ],
    write: [],
  },
  // Counting the orders that wait with a rule or text. Only the number leaves the repository.
  content_impact: {
    read: ["orders"],
    write: [],
    listBy: { orders: "status" },
  },
  // The form, the call plan and the chapters of a product. No person and no order is in them.
  definition_reader: {
    read: ["form_definitions", "calculation_plans", "report_definitions", "pdf_templates"],
    write: [],
  },
  // Adds versions that wait for a person. It can never publish.
  definition_import: {
    read: ["form_definitions", "calculation_plans", "report_definitions", "pdf_templates"],
    write: ["form_definitions", "calculation_plans", "report_definitions", "pdf_templates"],
    createOnly: ["form_definitions", "calculation_plans", "report_definitions", "pdf_templates"],
  },
  // A person publishing or retiring a version. It can never change what the version says.
  definition_admin: {
    read: ["form_definitions", "calculation_plans", "report_definitions", "pdf_templates"],
    write: [
      "form_definitions",
      "calculation_plans",
      "report_definitions",
      "pdf_templates",
      "audit_logs",
    ],
    changeOnly: ["form_definitions", "calculation_plans", "report_definitions", "pdf_templates"],
  },
  // The engine saving one finished report with its order and job. It never opens an older one.
  report_writer: {
    read: ["orders", "jobs"],
    write: ["orders", "jobs", "reports"],
    createOnly: ["reports"],
    changeOnly: ["orders"],
    byIdOnly: ["orders", "jobs"],
  },
  // The engine naming the finished PDF on its report and letting the order go on.
  pdf_writer: {
    read: ["orders", "jobs", "reports"],
    write: ["orders", "jobs", "reports"],
    changeOnly: ["orders", "reports"],
    byIdOnly: ["orders", "jobs", "reports"],
  },
  // One report of one order that the caller already opened. Nothing can be searched.
  report_reader: {
    read: ["reports"],
    write: [],
    byIdOnly: ["reports"],
  },
  // The last look before delivery, at the report an order points to.
  report_check: {
    read: ["orders", "reports"],
    write: [],
    byIdOnly: ["orders", "reports"],
  },
  // The owner reading a report and deciding about it. No customer and no birth detail.
  report_review: {
    read: ["orders", "jobs", "reports", "report_reviews"],
    write: ["orders", "jobs", "reports", "report_reviews", "audit_logs"],
    createOnly: ["report_reviews"],
    changeOnly: ["orders", "reports"],
    byIdOnly: ["jobs"],
    listBy: { orders: "status", reports: "orderId", report_reviews: "reportId" },
  },
};

/** Rows in `settings` that say which rules and texts are published. */
const isContentRow = (rowId: string) => rowId.startsWith("cnt_");
const CONTENT_IDENTITIES: readonly ServiceIdentity[] = ["content_admin", "content_reader"];
/** They act for someone who is not an admin, so they never learn who is one. */
const VISITOR_IDENTITIES: readonly ServiceIdentity[] = ["guest_checkout", "site_reader"];
const CONTENT_TABLES: readonly TableId[] = ["interpretation_rules", "knowledge_library"];
/** What a decision about content may change, and what an import may already say. */
const DECISION_FIELDS: readonly string[] = [
  "status",
  "approvedBy",
  "approvedAt",
  "ownerNote",
  "withdrawnBy",
  "withdrawnAt",
  "withdrawReason",
  "rev",
];
const DECIDED: readonly unknown[] = ["approved", "withdrawn", undefined];
const IMPORTED: readonly unknown[] = ["draft", "ai_checked"];

/** The words and the decision about them are never in one hand. */
function mayWriteContent(identity: ServiceIdentity, op: RowOperation): boolean {
  if (op.kind === "create") {
    const { status, checkJson } = op.data;
    const decided = DECISION_FIELDS.filter((field) => field !== "status" && field !== "rev");
    return (
      identity === "content_import" &&
      IMPORTED.includes(status) &&
      (status === "ai_checked") === (typeof checkJson === "string") &&
      decided.every((field) => (op.data[field] ?? null) === null)
    );
  }
  return (
    identity === "content_admin" &&
    op.kind === "update" &&
    DECIDED.includes(op.data.status) &&
    Object.keys(op.data).every((field) => DECISION_FIELDS.includes(field))
  );
}

const DEFINITION_TABLES: readonly TableId[] = [
  "form_definitions",
  "calculation_plans",
  "report_definitions",
  "pdf_templates",
];
/** A version of a definition is added while it waits, and later only its status changes. */
function mayWriteDefinition(identity: ServiceIdentity, op: RowOperation): boolean {
  if (op.kind === "create") return op.data.status === "in_review";
  if (op.kind === "increment") return op.column === "rev";
  const fields = ["status", "publishedAt", "publishedBy"];
  return (
    identity === "definition_admin" &&
    op.kind === "update" &&
    (op.data.status === "published" || op.data.status === "retired") &&
    Object.keys(op.data).every((field) => fields.includes(field))
  );
}

/** What the admin area may write about products, categories and pages. Anything else is refused. */
const CATALOGUE_RULES: Readonly<
  Partial<Record<TableId, { readonly starts: string; readonly fields: readonly string[] }>>
> = {
  products: {
    starts: "draft",
    fields: ["status", "publishedVersionId", "categoryId", "sortOrder", "rev"],
  },
  // Price, languages and definitions of a version never change.
  product_versions: {
    starts: "in_review",
    fields: ["status", "publishedAt", "publishedBy", "rev"],
  },
  product_categories: { starts: "draft", fields: ["status", "labelsJson", "sortOrder", "rev"] },
  page_content: {
    starts: "draft",
    fields: [
      "status",
      "definitionJson",
      "checksum",
      "authorId",
      "publishedAt",
      "publishedBy",
      "rev",
    ],
  },
};
function mayWriteCatalogue(op: RowOperation): boolean {
  const rule = CATALOGUE_RULES[op.table]!;
  if (op.kind === "increment" || op.kind === "decrement") return false;
  if (op.kind === "create") {
    const hidden = ["publishedVersionId", "publishedAt", "publishedBy", "compareAtMinor"];
    return op.data.status === rule.starts && hidden.every((f) => (op.data[f] ?? null) === null);
  }
  // Words and a decision about them are never saved in one step.
  const changesWords = op.data.definitionJson !== undefined || op.data.checksum !== undefined;
  return (
    Object.keys(op.data).every((field) => rule.fields.includes(field)) &&
    !(op.table === "page_content" && changesWords && op.data.status !== undefined)
  );
}

/** Rows in `settings` that say who has admin access. */
const isMemberStateRow = (rowId: string) => rowId.startsWith("adm_");

const FORBIDDEN_ROLE_PATTERN = /^(any|guests|users|user|team|member|label)(\b|:|\/)/i;

export function hasForbiddenRole(permissions: readonly string[]): boolean {
  return permissions.some((p) => {
    const trimmed = p.trim();
    const match = trimmed.match(/\("([^"]+)"\)/);
    const role = match?.[1] ?? trimmed;
    return FORBIDDEN_ROLE_PATTERN.test(role);
  });
}

export function scopedStore(store: RowStore, identity: ServiceIdentity): RowStore {
  const rule = SERVICE_ACCESS_MATRIX[identity];
  const readSet = new Set<string>(rule.read);
  const writeSet = new Set<string>(rule.write);

  const assertRead = (table: TableId) => {
    if (!readSet.has(table)) {
      throw new AppError("forbidden_table", `Identity "${identity}" cannot read table "${table}"`);
    }
  };
  const assertWrite = (table: TableId) => {
    if (!writeSet.has(table)) {
      throw new AppError("forbidden_table", `Identity "${identity}" cannot write table "${table}"`);
    }
  };

  const refuse = (what: string): never => {
    throw new AppError("forbidden_table", `Identity "${identity}" cannot ${what}`);
  };
  const seesOnlyContent = CONTENT_IDENTITIES.includes(identity);
  const isVisitor = VISITOR_IDENTITIES.includes(identity);
  const maySee = (rowId: string) =>
    seesOnlyContent ? isContentRow(rowId) : !isVisitor || !isMemberStateRow(rowId);

  return {
    async get(table: TableId, rowId: string): Promise<Row | null> {
      assertRead(table);
      if (identity === "consent_reader") return refuse("read consent by ID");
      if (table === "settings" && !maySee(rowId)) {
        return refuse("read this row");
      }
      return store.get(table, rowId);
    },
    async list(table: TableId, query: RowQuery): Promise<Row[]> {
      assertRead(table);
      if (rule.byIdOnly?.includes(table)) return refuse(`list table "${table}"`);
      const field = rule.listBy?.[table];
      const exact = query.filters?.some(
        (f) => f.field === field && f.op === "eq" && typeof f.value === "string" && f.value,
      );
      if (field && !exact) return refuse(`list table "${table}" without "${field}"`);
      if (identity === "consent_reader") {
        const exactValue = (name: string) =>
          query.filters?.find((f) => f.field === name && f.op === "eq")?.value;
        if (
          exactValue("subjectType") !== "order" ||
          !["data_processing", "profile_saving"].includes(String(exactValue("purpose")))
        )
          return refuse("read unrelated consent");
      }
      const rows = await store.list(table, query);
      return table === "settings" ? rows.filter((row) => maySee(row.$id)) : rows;
    },
    async commit(operations: readonly RowOperation[]): Promise<void> {
      for (const op of operations) {
        assertWrite(op.table);
        // The audit log is append-only for every identity.
        if (op.table === "audit_logs" && op.kind !== "create") {
          throw new AppError("forbidden_table", `Table "audit_logs" only accepts new rows`);
        }
        if (rule.createOnly?.includes(op.table) && op.kind !== "create") {
          refuse(`change rows in "${op.table}"`);
        }
        if (rule.changeOnly?.includes(op.table) && op.kind === "create") {
          refuse(`add rows to "${op.table}"`);
        }
        // Configuration code cannot change who has access, and member code cannot change settings.
        if (
          op.table === "settings" &&
          (isMemberStateRow(op.rowId) !== (identity === "admin_members") ||
            isContentRow(op.rowId) !== (identity === "content_admin"))
        ) {
          throw new AppError("forbidden_table", `Identity "${identity}" cannot write this row`);
        }
        // A release, an activation and a guard are written once.
        if (op.table === "settings" && isContentRow(op.rowId) && op.kind !== "create") {
          refuse("change this row");
        }
        if (CONTENT_TABLES.includes(op.table) && !mayWriteContent(identity, op)) {
          refuse(`write this into "${op.table}"`);
        }
        if (identity === "config_admin" && CATALOGUE_RULES[op.table] && !mayWriteCatalogue(op)) {
          refuse(`write this into "${op.table}"`);
        }
        if (DEFINITION_TABLES.includes(op.table) && !mayWriteDefinition(identity, op)) {
          refuse(`write this into "${op.table}"`);
        }
      }
      return store.commit(operations);
    },
  };
}
