/**
 * Payment rows store client-supplied metadata. Fulfillment creates an escrow
 * hold whenever `escrow=true` and `thread_id` are present, using `seller_id`
 * from that same bag. A catalogue purchase must never carry those keys, and a
 * lounge hold must never carry `artwork_id`.
 */
export function stampPaymentMetadata(
  purpose: string,
  metadata: Record<string, string>,
): Record<string, string> {
  const lounge =
    purpose === "artwork_purchase" &&
    metadata.escrow === "true" &&
    Boolean(metadata.thread_id) &&
    !metadata.artwork_id;

  if (lounge) {
    const stamped: Record<string, string> = {
      escrow: "true",
      thread_id: metadata.thread_id,
    };
    if (metadata.seller_id) stamped.seller_id = metadata.seller_id;
    if (metadata.listing_id) stamped.listing_id = metadata.listing_id;
    if (metadata.title) stamped.title = metadata.title;
    return stamped;
  }

  const out = { ...metadata };
  delete out.escrow;
  delete out.thread_id;
  delete out.seller_id;
  delete out.listing_id;
  return out;
}
