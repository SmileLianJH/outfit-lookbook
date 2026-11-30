import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const directories = pgTable(
  "directories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    brand: text("brand").notNull().default(""),
    season: text("season").notNull().default(""),
    logoKey: text("logo_key"),
    description: text("description").notNull().default(""),
    shareSlug: text("share_slug").notNull(),
    status: text("status").notNull().default("draft"),
    publishedSnapshotKey: text("published_snapshot_key"),
    publishedVersion: integer("published_version").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("directories_share_slug_unique").on(table.shareSlug)],
);

export const sourceDocuments = pgTable("source_documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  directoryId: uuid("directory_id")
    .notNull()
    .references(() => directories.id),
  fileName: text("file_name").notNull(),
  byteSize: integer("byte_size").notNull(),
  mimeType: text("mime_type").notNull().default("application/pdf"),
  sha256: text("sha256"),
  blobPrefix: text("blob_prefix").notNull(),
  pageCount: integer("page_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const uploadSessions = pgTable("upload_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  directoryId: uuid("directory_id")
    .notNull()
    .references(() => directories.id),
  fileName: text("file_name").notNull(),
  byteSize: integer("byte_size").notNull(),
  mimeType: text("mime_type").notNull().default("application/pdf"),
  totalChunks: integer("total_chunks").notNull(),
  receivedChunks: jsonb("received_chunks").$type<number[]>().notNull().default([]),
  status: text("status").notNull().default("uploading"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const importJobs = pgTable("import_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  directoryId: uuid("directory_id")
    .notNull()
    .references(() => directories.id),
  sourceDocumentId: uuid("source_document_id").references(() => sourceDocuments.id),
  status: text("status").notNull().default("queued"),
  processedPages: integer("processed_pages").notNull().default(0),
  totalPages: integer("total_pages").notNull().default(0),
  modelConfig: jsonb("model_config").$type<Record<string, unknown>>().notNull().default({}),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const looks = pgTable("looks", {
  id: uuid("id").defaultRandom().primaryKey(),
  directoryId: uuid("directory_id")
    .notNull()
    .references(() => directories.id),
  sourceDocumentId: uuid("source_document_id")
    .notNull()
    .references(() => sourceDocuments.id),
  collectionName: text("collection_name").notNull().default(""),
  imageKey: text("image_key").notNull(),
  pageNumber: integer("page_number").notNull(),
  productCodes: jsonb("product_codes").$type<string[]>().notNull().default([]),
  sortOrder: integer("sort_order").notNull().default(0),
  excluded: boolean("excluded").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    directoryId: uuid("directory_id")
      .notNull()
      .references(() => directories.id),
    code: text("code").notNull(),
    name: text("name").notNull().default(""),
    priceCents: integer("price_cents").notNull(),
    fabric: text("fabric").notNull().default(""),
    description: text("description").notNull().default(""),
    imageKey: text("image_key").notNull(),
    confidence: integer("confidence").notNull().default(100),
    sourceMeta: jsonb("source_meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("products_directory_code_unique").on(table.directoryId, table.code)],
);

export const productColors = pgTable("product_colors", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  name: text("name").notNull(),
  swatchKey: text("swatch_key").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const lookProducts = pgTable(
  "look_products",
  {
    lookId: uuid("look_id")
      .notNull()
      .references(() => looks.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [uniqueIndex("look_products_unique").on(table.lookId, table.productId)],
);

export const aiProviders = pgTable("ai_providers", {
  id: uuid("id").defaultRandom().primaryKey(),
  label: text("label").notNull(),
  kind: text("kind").notNull(),
  baseUrl: text("base_url").notNull(),
  model: text("model").notNull(),
  fallbackModel: text("fallback_model"),
  ocrMode: text("ocr_mode").notNull().default("vision"),
  maxPages: integer("max_pages").notNull().default(160),
  timeoutSeconds: integer("timeout_seconds").notNull().default(120),
  encryptedApiKey: text("encrypted_api_key").notNull(),
  keyHint: text("key_hint").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  isDefault: boolean("is_default").notNull().default(false),
  lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminAuditLog = pgTable("admin_audit_log", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  changedFields: jsonb("changed_fields").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reviewIssues = pgTable("review_issues", {
  id: uuid("id").defaultRandom().primaryKey(),
  jobId: uuid("job_id")
    .notNull()
    .references(() => importJobs.id),
  pageNumber: integer("page_number").notNull(),
  productCode: text("product_code"),
  field: text("field").notNull().default(""),
  severity: text("severity").notNull().default("warning"),
  message: text("message").notNull(),
  resolved: boolean("resolved").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const importCheckpoints = pgTable("import_checkpoints", {
  sourceDocumentId: uuid("source_document_id")
    .references(() => sourceDocuments.id)
    .primaryKey(),
  lastJobId: uuid("last_job_id").references(() => importJobs.id),
  nextPageNumber: integer("next_page_number").notNull().default(1),
  nextLookIndex: integer("next_look_index").notNull().default(0),
  lastCheckpointLabel: text("last_checkpoint_label").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
