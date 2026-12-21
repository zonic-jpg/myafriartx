/**
 * Recycle bin: anything an admin removes is copied first and kept for 30 days.
 * The copy is taken by the database (recycle_put) just before the removal, and
 * recycle_restore puts the record back exactly as it was.
 */
export type RecycleItem = {
  id: number;
  source_table: string;
  label: string | null;
  removed_at: string;
  purge_after: string;
  days_left: number;
  due: boolean;
  removed_by_email: string | null;
  removed_by_role: string | null;
  linked: number;
  together: number;
};

export type RecycleList = {
  ok: boolean;
  retention_days?: number;
  notice_days?: number;
  is_owner?: boolean;
  is_admin?: boolean;
  items: RecycleItem[];
};

export type RecycleAnswer = { ok: boolean; restored?: number; days?: number; batch?: number; message?: string | null };

export type RecycleApi = {
  list: () => Promise<RecycleList>;
  restore: (id: number, all: boolean) => Promise<RecycleAnswer>;
  keep: (id: number) => Promise<RecycleAnswer>;
};

type RpcResult = { data: unknown; error: { message?: string } | null };
type LooseClient = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<RpcResult> };

const loose = (client: unknown): LooseClient => client as LooseClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call<T>(client: unknown, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await loose(client).rpc(fn, args);
  if (error) throw new Error(error.message || "The recycle bin could not be reached.");
  return data as T;
}

export function supabaseRecycleApi(client: unknown): RecycleApi {
  return {
    list: () => call<RecycleList>(client, "recycle_list"),
    restore: (id, all) => call<RecycleAnswer>(client, "recycle_restore", { p_id: id, p_all: all }),
    keep: (id) => call<RecycleAnswer>(client, "recycle_keep", { p_id: id }),
  };
}

/**
 * Call this just before removing records. It asks the database to keep a copy
 * in the recycle bin. Returns true when it is safe to go on with the removal.
 * If the copy could not be taken, the person is asked before anything is
 * removed for good. Pass ids = null only when a whole list is being cleared.
 */
export async function recycleFirst(
  client: unknown,
  table: string,
  ids: Array<string | number> | null,
  actor?: string | null,
): Promise<boolean> {
  try {
    const args: Record<string, unknown> = { p_table: table, p_ids: ids === null ? null : ids.map((x) => String(x)) };
    if (actor && UUID.test(actor)) args.p_actor = actor;
    const answer = await call<RecycleAnswer | null>(client, "recycle_put", args);
    if (answer?.ok) return true;
    if (/not covered/i.test(answer?.message ?? "")) return true;
  } catch {
    /* fall through to the question below */
  }
  if (typeof window === "undefined") return false;
  return window.confirm(
    "This could not be copied to the recycle bin, so removing it now would be permanent. Remove it anyway?",
  );
}

const NOT_COPIED = "This could not be copied to the recycle bin, so nothing was removed. Please try again.";

/**
 * Server side: keep a copy first, and stop the removal if the copy could not
 * be taken. A record that is already gone, or a kind of record the recycle bin
 * does not cover, lets the removal go on as before.
 */
export async function recycleCopyOrThrow(
  client: unknown,
  table: string,
  ids: Array<string | number>,
  actor?: string | null,
): Promise<number | null> {
  if (!ids.length) return null;
  const args: Record<string, unknown> = { p_table: table, p_ids: ids.map((x) => String(x)) };
  if (actor && UUID.test(actor)) args.p_actor = actor;
  let answer: RecycleAnswer | null;
  try {
    answer = await call<RecycleAnswer | null>(client, "recycle_put", args);
  } catch {
    throw new Error(NOT_COPIED);
  }
  if (answer?.ok) return typeof answer.batch === "number" ? answer.batch : null;
  if (!answer || !answer.message || /not covered/i.test(answer.message)) return null;
  throw new Error(NOT_COPIED);
}

/**
 * Put two copies taken a moment apart into one group, so "Restore all removed
 * together" brings the whole set back in one tap. Best effort: if it does not
 * work, each copy can still be restored on its own.
 */
export async function recycleJoin(client: unknown, from: number | null, into: number | null): Promise<void> {
  if (!from || !into || from === into) return;
  try {
    await call<RecycleAnswer | null>(client, "recycle_join", { p_from: from, p_into: into });
  } catch {
    /* the copies stay as two groups */
  }
}

/** Tell any recycle bin list on the page that something was just removed. */
export function recycleChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("recycle-bin-changed"));
}

export function recycleKind(table: string): string {
  const words = table.replace(/^adspot_/, "").replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Record";
}

export function recycleDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
