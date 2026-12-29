import type { BetterAuthPlugin } from "better-auth";

const owner = { type: "string", required: true, index: true, references: { model: "user", field: "id", onDelete: "cascade" } } as const;
/**
 * What each person has saved, kept beside their account and gone with it. Two tables, made by the same set-up as the accounts:
 * `keptItem`, one row for each thing the site remembers (the money book, the fields, the shed ...), and `keptPhoto`, bills and labels.
 */
export const kept = () => ({
  id: "kairos-kept",
  schema: {
    keptItem: { fields: { userId: owner, name: { type: "string", required: true }, value: { type: "string", required: false }, rev: { type: "number", required: true }, size: { type: "number", required: true }, updatedAt: { type: "date", required: true } } },
    keptPhoto: { fields: { userId: owner, name: { type: "string", required: true }, type: { type: "string", required: true }, data: { type: "string", required: true }, size: { type: "number", required: true }, updatedAt: { type: "date", required: true } } },
  },
}) satisfies BetterAuthPlugin;
