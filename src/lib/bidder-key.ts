/**
 * In the auction room a bidder is never shown by name or account: each bidder appears under a stand-in key
 * that is different for every lot, and a short paddle label made from it. The same person cannot be followed
 * from one lot to another, and the key cannot be turned back into an account.
 * A signed-in bidder's own screen works out its own key the same way, to know which bids are theirs.
 */
export async function bidderKey(lotId: string, userId: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${lotId}:${userId}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export const paddleLabel = (key: string): string => `Bidder ${key.slice(0, 4).toUpperCase()}`;
