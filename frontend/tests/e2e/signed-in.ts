import { test as base } from "@playwright/test";
import { letIn } from "../../scripts/signed-in.mjs";
/** For checks of the farm pages: the visitor is already in. Signing in itself is checked in account.spec.ts. */
export const test = base.extend({ context: async ({ context, baseURL }, go) => { await letIn(context, baseURL); await go(context); } });
export { expect, type Page } from "@playwright/test";
