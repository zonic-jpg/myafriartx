import { describe, expect, it } from "vitest";
import { stampPaymentMetadata } from "../src/lib/payment-metadata";

describe("stampPaymentMetadata", () => {
  it("keeps server-stamped lounge escrow fields and drops artwork_id extras", () => {
    expect(
      stampPaymentMetadata("artwork_purchase", {
        escrow: "true",
        thread_id: "thread-1",
        seller_id: "seller-1",
        listing_id: "listing-1",
        title: "A work",
        leftover: "nope",
      }),
    ).toEqual({
      escrow: "true",
      thread_id: "thread-1",
      seller_id: "seller-1",
      listing_id: "listing-1",
      title: "A work",
    });
  });

  it("strips lounge escrow keys from a catalogue purchase so a cheap artwork cannot fake a hold", () => {
    expect(
      stampPaymentMetadata("artwork_purchase", {
        artwork_id: "cheap-art",
        escrow: "true",
        thread_id: "lounge-thread",
        seller_id: "victim-seller",
        listing_id: "lounge-listing",
        title: "Cover story",
      }),
    ).toEqual({
      artwork_id: "cheap-art",
      title: "Cover story",
    });
  });

  it("strips escrow keys from non-purchase purposes", () => {
    expect(
      stampPaymentMetadata("auction_settlement", {
        lot_id: "lot-1",
        escrow: "true",
        thread_id: "thread-1",
        seller_id: "x",
      }),
    ).toEqual({ lot_id: "lot-1" });
  });
});
