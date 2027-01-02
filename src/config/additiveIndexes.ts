import mongoose from "mongoose";

type Keys = Record<string, 1 | -1>;
type IndexOptions = { name?: string; unique?: boolean; expireAfterSeconds?: number };
type ExistingIndex = { key: Record<string, unknown>; unique?: boolean; expireAfterSeconds?: number; sparse?: boolean; hidden?: boolean; partialFilterExpression?: unknown; collation?: { locale?: string } };
type Collection = Pick<mongoose.Collection, "indexes" | "createIndex">;

function isEquivalent(index: ExistingIndex, keys: Keys, options: IndexOptions) {
  // Ordered compound keys and safety-relevant options must all be identical.
  return JSON.stringify(Object.entries(index.key)) === JSON.stringify(Object.entries(keys)) &&
    Boolean(index.unique) === Boolean(options.unique) &&
    index.expireAfterSeconds === options.expireAfterSeconds &&
    !index.sparse && !index.hidden && !index.partialFilterExpression &&
    (!index.collation || index.collation.locale === "simple");
}

function hasCode(error: unknown, ...codes: number[]) {
  return typeof error === "object" && error !== null && "code" in error && codes.includes(Number(error.code));
}

/** Reuses only an equivalent index; never drops/replaces an existing index. */
export async function ensureAdditiveIndex(collection: Collection, keys: Keys, options: IndexOptions = {}): Promise<void> {
  const existing = async () => {
    try { return (await collection.indexes()).some((index) => isEquivalent(index, keys, options)); }
    catch (error) { if (hasCode(error, 26)) return false; throw error; }
  };
  if (await existing()) return;
  try { await collection.createIndex(keys, options); }
  catch (error) {
    // Another process may have created an equivalent alias concurrently.
    if (hasCode(error, 85, 86) && await existing()) return;
    throw error;
  }
}
