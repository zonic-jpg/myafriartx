import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getArtistSubaccountForCheckout } from "@/lib/subaccounts.functions";
import { settlementChargeNgn } from "@/lib/auction-engine";
import { stampPaymentMetadata } from "@/lib/payment-metadata";

const __get_admin = () =>
  import("@/integrations/supabase/client.server").then((m) => m.supabaseAdmin);

function ref(): string {
  return `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * SECURITY (audit — CRITICAL): the amount to charge must be derived from the
 * server-side record, never taken from the client. Previously `amountNgn` came
 * straight from the request body, so a buyer could purchase any artwork/lot for
 * an arbitrary price (e.g. ₦100) and fulfillment would mark it sold to them.
 * This resolver looks up the authoritative price by purpose and also enforces
 * ownership/eligibility where relevant.
 */
/**
 * Naira per US dollar for converting USD-priced works at checkout. An admin-set rate
 * (app_settings key "usd_to_ngn_rate") wins; otherwise the day's published rate is used.
 * If neither is available the purchase is refused: never guess, never undercharge.
 */
async function usdToNgnRate(admin: any): Promise<number> {
  const sane = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 300 && n <= 20000;
  try {
    const { data } = await admin.from("app_settings").select("value").eq("key", "usd_to_ngn_rate").maybeSingle();
    const v = typeof data?.value === "object" && data?.value !== null ? (data.value as { rate?: unknown }).rate : data?.value;
    const n = typeof v === "string" ? Number(v) : v;
    if (sane(n)) return n as number;
  } catch {
    /* fall through to the published rate */
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch("https://open.er-api.com/v6/latest/USD", { signal: ctrl.signal });
    clearTimeout(timer);
    const j = (await res.json()) as { rates?: { NGN?: unknown } };
    if (sane(j?.rates?.NGN)) return j.rates!.NGN as number;
  } catch {
    /* refused below */
  }
  throw new Error("This work is priced in US dollars and the exchange rate is unavailable right now. Please try again shortly.");
}

async function resolveAuthoritativeAmountNgn(
  admin: any,
  purpose: string,
  metadata: Record<string, string>,
  userId: string,
): Promise<number> {
  // A lounge sale: the buyer pays the price both sides agreed, into safekeeping.
  // The amount, the seller and the listing come from the record, never from the page.
  if (purpose === "artwork_purchase" && metadata.escrow === "true" && metadata.thread_id && !metadata.artwork_id) {
    const { data: raw, error } = await admin.rpc("lounge_agreed", { p_thread: metadata.thread_id, p_user: userId });
    if (error) throw new Error(/^[A-Z][^{}<>]{3,240}$/.test(error.message || "") ? error.message : "The agreed price could not be read. Please try again.");
    const a = raw as { amount: number; currency: string; buyer_id: string; seller_id: string; listing_id: string; held: boolean };
    if (a.buyer_id !== userId) throw new Error("Only the buyer pays into safekeeping.");
    if (a.held) throw new Error("A payment is already being held for this piece.");
    const amount = Number(a.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("The agreed price could not be read. Please try again.");
    metadata.seller_id = a.seller_id;
    metadata.listing_id = a.listing_id;
    const currency = String(a.currency ?? "NGN").trim().toUpperCase();
    if (currency === "NGN") return Math.round(amount);
    if (currency !== "USD") throw new Error(`This piece is priced in ${currency}, which cannot be paid for online yet.`);
    return Math.round(amount * (await usdToNgnRate(admin)));
  }

  if (purpose === "artwork_purchase") {
    const artworkId = metadata.artwork_id;
    if (!artworkId) throw new Error("artwork_id required");
    const { data: art, error } = await admin
      .from("artworks")
      .select("price, currency, lifecycle_status")
      .eq("id", artworkId)
      .maybeSingle();
    if (error || !art) throw new Error("Artwork not found");
    if (art.lifecycle_status === "sold") throw new Error("Artwork already sold");
    const price = Number(art.price);
    if (!Number.isFinite(price) || price <= 0) throw new Error("Artwork price unavailable");
    // The charge is always in naira. A work priced in another currency is converted first:
    // charging the bare number would sell a USD 34,566 work for ₦34,566.
    const currency = String(art.currency ?? "NGN").trim().toUpperCase();
    if (currency === "NGN") return Math.round(price);
    if (currency !== "USD") {
      throw new Error(`This work is priced in ${currency}, which cannot be paid for online yet. Please use Private sale via Lounge.`);
    }
    const rate = await usdToNgnRate(admin);
    return Math.round(price * rate);
  }

  if (purpose === "auction_settlement") {
    const lotId = metadata.lot_id;
    if (!lotId) throw new Error("lot_id required");
    const { data: lot, error } = await admin
      .from("auction_lots")
      .select("current_bid, leading_bidder, status, payment_id")
      .eq("id", lotId)
      .maybeSingle();
    if (error || !lot) throw new Error("Lot not found");
    // Only a SOLD lot, only by its winner, only once; hammer + buyer's premium.
    const total = settlementChargeNgn(lot, userId);
    // A deposit the winner holds counts towards the total. If that cannot be checked, the full total is charged.
    try {
      const { data: d, error: e2 } = await admin.rpc("auction_settlement_due", { p_lot: lotId, p_user: userId, p_total: total });
      const due = Number((d as { due?: number } | null)?.due);
      if (!e2 && Number.isFinite(due) && due >= 0 && due <= total) {
        if (due === 0) throw new Error("DEPOSIT_COVERS");
        return Math.round(due);
      }
    } catch (x) {
      if ((x as Error)?.message === "DEPOSIT_COVERS") throw new Error("Your deposit covers this lot. Choose Settle from my deposit.");
    }
    return total;
  }

  // A refundable bidding deposit: the bidder chooses a limit, the database works out the deposit.
  if (purpose === "auction_deposit") {
    const limit = Number(metadata.limit_ngn);
    if (!Number.isInteger(limit) || limit <= 0) throw new Error("Choose a bidding limit");
    const { data: amount, error } = await admin.rpc("auction_deposit_quote", { p_user: userId, p_limit: limit });
    if (error) throw new Error(/^[A-Z][^{}<>]{3,240}$/.test(error.message || "") ? error.message : "The deposit could not be worked out. Please try again.");
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) throw new Error("The deposit could not be worked out. Please try again.");
    return Math.round(n);
  }

  if (purpose === "service_access") {
    const serviceId = metadata.service_id;
    if (!serviceId) throw new Error("service_id required");
    const { data: svc } = await admin
      .from("service_pricing" as never)
      .select("mode, price_ngn")
      .eq("id", serviceId)
      .maybeSingle();
    const row = svc as { mode?: string; price_ngn?: number } | null;
    if (!row || row.mode !== "paid" || !(Number(row.price_ngn) > 0))
      throw new Error("This service is not for sale");
    return Math.round(Number(row.price_ngn));
  }

  // Flat listing fee for a "sell with buyback option" listing: the amount is the one stored on the
  // seller's own listing when it was created, and only while that listing is still waiting for it.
  if (purpose === "buyback_fee") {
    const id = metadata.buyback_id;
    if (!id) throw new Error("buyback_id required");
    const { data: o } = await admin
      .from("buyback_offers" as never)
      .select("seller_id, status, fee_ngn")
      .eq("id", id)
      .maybeSingle();
    const row = o as { seller_id?: string; status?: string; fee_ngn?: number } | null;
    if (!row || row.seller_id !== userId) throw new Error("Listing not found");
    if (row.status !== "awaiting_fee" || !(Number(row.fee_ngn) > 0)) throw new Error("No listing fee is due for this work");
    return Math.round(Number(row.fee_ngn));
  }

  // Buyer's flat fee (paid after reserving, before the seller's payment details are shown) and the
  // seller's flat fee to use the buyback (paid before the buyer's payout details are shown).
  if (purpose === "buyback_buyer_fee" || purpose === "buyback_exercise_fee") {
    const id = metadata.buyback_id;
    if (!id) throw new Error("buyback_id required");
    const { data: o } = await admin
      .from("buyback_offers" as never)
      .select("seller_id, buyer_id, status, buyer_fee_ngn, buyer_fee_paid_at, exercise_fee_ngn, exercise_fee_paid_at, option_expires_at, option_resolved_at")
      .eq("id", id)
      .maybeSingle();
    const row = o as Record<string, any> | null;
    if (!row) throw new Error("Sale not found");
    if (purpose === "buyback_buyer_fee") {
      if (row.buyer_id !== userId || row.status !== "reserved" || row.buyer_fee_paid_at || !(Number(row.buyer_fee_ngn) > 0))
        throw new Error("No buyer fee is due for this work");
      return Math.round(Number(row.buyer_fee_ngn));
    }
    if (row.seller_id !== userId || row.status !== "sold" || row.exercise_fee_paid_at || row.option_resolved_at || !(Number(row.exercise_fee_ngn) > 0))
      throw new Error("No buyback fee is due for this work");
    if (row.option_expires_at && new Date(row.option_expires_at).getTime() < Date.now()) throw new Error("The buyback period has ended");
    return Math.round(Number(row.exercise_fee_ngn));
  }

  // Fee-based purposes: read the configured fee server-side; never trust client.
  const feeKey =
    purpose === "brokerage_fee"
      ? "brokerage_fee_ngn"
      : purpose === "collateral_fee"
        ? "collateral_fee_ngn"
        : null;
  if (feeKey) {
    const { data: setting } = await admin
      .from("app_settings")
      .select("value")
      .eq("key", feeKey)
      .maybeSingle();
    const fee = Number(setting?.value);
    if (!Number.isFinite(fee) || fee <= 0) throw new Error(`Fee not configured (${feeKey})`);
    return Math.round(fee);
  }

  throw new Error("Unsupported purpose");
}

/**
 * Zonic orbit payment standard (see ~/Downloads/Owanbe-COMPLETE reference):
 * Flutterwave primary, Paystack fallback, mock last resort when neither key is
 * configured. Order is overridable via PAYMENT_PRIMARY for ops flexibility.
 */
type Provider = "flutterwave" | "paystack";

function providerOrder(): Provider[] {
  const flw = process.env.FLUTTERWAVE_SECRET_KEY;
  const psk = process.env.PAYSTACK_SECRET_KEY;
  const primary = (process.env.PAYMENT_PRIMARY ?? "flutterwave").toLowerCase();
  const order: Provider[] =
    primary === "paystack" ? ["paystack", "flutterwave"] : ["flutterwave", "paystack"];
  return order.filter((p) => (p === "flutterwave" ? !!flw : !!psk));
}

type InitResult = { reference: string; authorizationUrl: string };

async function initFlutterwave(opts: {
  reference: string;
  amountNgn: number;
  email: string;
  purpose: string;
  paymentId: string;
  metadata: Record<string, string>;
  // Set only when Flutterwave split payouts are enabled AND the artwork's
  // artist has a vetted subaccount (see subaccounts.functions.ts). Absent
  // in every other case, in which case this call is byte-for-byte what it
  // was before this feature existed.
  subaccountId?: string | null;
}): Promise<InitResult> {
  const key = process.env.FLUTTERWAVE_SECRET_KEY as string;
  const res = await fetch("https://api.flutterwave.com/v3/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      tx_ref: opts.reference,
      amount: opts.amountNgn,
      currency: "NGN",
      redirect_url: `${process.env.PUBLIC_APP_URL ?? "http://localhost:3000"}/checkout/callback?ref=${opts.reference}`,
      customer: { email: opts.email },
      meta: { payment_id: opts.paymentId, ...opts.metadata },
      customizations: { title: "MyAfriArt", description: opts.purpose },
      ...(opts.subaccountId ? { subaccounts: [{ id: opts.subaccountId }] } : {}),
    }),
  });
  const body = await res.json();
  if (!res.ok || body?.status !== "success" || !body?.data?.link) {
    throw new Error(body?.message ?? "Flutterwave init failed");
  }
  return { reference: opts.reference, authorizationUrl: body.data.link as string };
}

async function initPaystack(opts: {
  reference: string;
  amountNgn: number;
  email: string;
  paymentId: string;
  metadata: Record<string, string>;
}): Promise<InitResult> {
  const key = process.env.PAYSTACK_SECRET_KEY as string;
  const res = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: opts.email,
      amount: opts.amountNgn * 100,
      reference: opts.reference,
      callback_url: `${process.env.PUBLIC_APP_URL ?? "http://localhost:3000"}/checkout/callback?ref=${opts.reference}`,
      metadata: { payment_id: opts.paymentId, ...opts.metadata },
    }),
  });
  const body = await res.json();
  if (!body.status) throw new Error(body.message ?? "Paystack init failed");
  return { reference: opts.reference, authorizationUrl: body.data.authorization_url as string };
}

export const initializePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        purpose: z.enum([
          "artwork_purchase",
          "auction_settlement",
          "auction_deposit",
          "brokerage_fee",
          "collateral_fee",
          "service_access",
          "buyback_fee",
          "buyback_buyer_fee",
          "buyback_exercise_fee",
        ]),
        // Accepted for backward compatibility but IGNORED for pricing — the
        // authoritative amount is resolved server-side below.
        amountNgn: z.number().int().positive().optional(),
        metadata: z.record(z.string()).default({}),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await __get_admin();

    // Authoritative amount from the server record — client value is not trusted.
    const amountNgn = await resolveAuthoritativeAmountNgn(
      admin,
      data.purpose,
      data.metadata,
      context.userId,
    );
    // Drop client keys that would make fulfillment attach this charge to a lounge hold.
    data.metadata = stampPaymentMetadata(data.purpose, data.metadata);

    // High-value escrow requires a verified identity (threshold in app_settings).
    if (data.metadata.escrow === "true") {
      const { data: setting } = await admin
        .from("app_settings")
        .select("value")
        .eq("key", "kyc_required_escrow_ngn")
        .maybeSingle();
      const threshold = Number(setting?.value ?? 500_000);
      if (amountNgn >= threshold) {
        const { requireVerifiedMember } = await import("@/lib/kyc.functions");
        await requireVerifiedMember(
          context.userId,
          `pay ₦${amountNgn.toLocaleString()} into escrow`,
        );
      }
    }

    const email = (context.claims as { email?: string })?.email ?? "buyer@myafriart.com";
    const order = providerOrder();

    if (order.length === 0) {
      if (process.env.ALLOW_MOCK_PAYMENTS !== "true") {
        throw new Error("Payments are not available yet. Please try again soon.");
      }
      // Last resort — no gateway configured. Preserve the mock checkout path
      // exactly as before so local/dev/staging keeps working.
      const reference = ref();
      const { data: payment, error } = await admin
        .from("payments")
        .insert({
          user_id: context.userId,
          purpose: data.purpose,
          amount_ngn: amountNgn,
          status: "pending",
          provider: "mock",
          provider_ref: reference,
          metadata: data.metadata,
        })
        .select("id")
        .single();
      if (error || !payment) throw new Error(error?.message ?? "Payment create failed");
      return {
        paymentId: payment.id,
        provider: "mock" as const,
        reference,
        authorizationUrl: `/checkout/mock?ref=${reference}&amount=${amountNgn}`,
      };
    }

    // Reserve a payment row up front (status pending, provider TBD) so we have
    // a stable id to hand the gateway as metadata, then try each provider in
    // order (Flutterwave primary, Paystack fallback) and record the one that
    // actually accepted the charge.
    const reference = ref();
    const { data: reserved, error: reserveErr } = await admin
      .from("payments")
      .insert({
        user_id: context.userId,
        purpose: data.purpose,
        amount_ngn: amountNgn,
        status: "pending",
        provider: order[0],
        provider_ref: reference,
        metadata: data.metadata,
      })
      .select("id")
      .single();
    if (reserveErr || !reserved) throw new Error(reserveErr?.message ?? "Payment create failed");

    // Flutterwave split payouts — off by default, and a no-op unless this
    // specific artwork's artist has been vetted with a subaccount (see
    // PayoutsAdmin). Never affects auction/fee purposes.
    let subaccountId: string | null = null;
    if (data.purpose === "artwork_purchase" && data.metadata.artwork_id) {
      const { data: artworkRow } = await admin
        .from("artworks")
        .select("artist_id")
        .eq("id", data.metadata.artwork_id)
        .maybeSingle();
      if (artworkRow?.artist_id) {
        const sub = await getArtistSubaccountForCheckout(artworkRow.artist_id as string);
        subaccountId = sub?.subaccountId ?? null;
      }
    }

    let lastErr = "";
    for (const provider of order) {
      try {
        const result =
          provider === "flutterwave"
            ? await initFlutterwave({
                reference,
                amountNgn,
                email,
                purpose: data.purpose,
                paymentId: reserved.id,
                metadata: data.metadata,
                subaccountId,
              })
            : await initPaystack({
                reference,
                amountNgn,
                email,
                paymentId: reserved.id,
                metadata: data.metadata,
              });

        if (provider !== order[0]) {
          await admin.from("payments").update({ provider }).eq("id", reserved.id);
        }

        return {
          paymentId: reserved.id,
          provider,
          reference: result.reference,
          authorizationUrl: result.authorizationUrl,
        };
      } catch (e) {
        lastErr = `${provider}: ${e instanceof Error ? e.message : String(e)}`;
      }
    }

    // Every configured provider rejected the charge — clean up the reserved
    // row rather than leaving an orphaned pending payment behind.
    await admin.from("payments").delete().eq("id", reserved.id).eq("status", "pending");
    throw new Error(`All payment providers failed. ${lastErr}`);
  });

async function verifyFlutterwave(reference: string): Promise<{ ok: boolean; amountNgn: number }> {
  const key = process.env.FLUTTERWAVE_SECRET_KEY;
  if (!key) return { ok: true, amountNgn: 0 }; // key removed after init — trust webhook/manual reconciliation
  const res = await fetch(
    `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${key}` } },
  );
  const body = await res.json();
  const ok = body?.status === "success" && body?.data?.status === "successful";
  return { ok, amountNgn: Number(body?.data?.amount ?? 0) };
}

async function verifyPaystack(reference: string): Promise<{ ok: boolean; amountNgn: number }> {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) return { ok: true, amountNgn: 0 };
  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: { Authorization: `Bearer ${key}` },
    },
  );
  const body = await res.json();
  const ok = body?.data?.status === "success";
  return { ok, amountNgn: Number(body?.data?.amount ?? 0) / 100 };
}

export const verifyPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ reference: z.string().min(3) }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await __get_admin();

    const { data: payment, error } = await admin
      .from("payments")
      .select("*")
      .eq("provider_ref", data.reference)
      .eq("user_id", context.userId)
      .single();

    if (error || !payment) throw new Error("Payment not found");
    if (payment.status === "succeeded") return { ok: true, paymentId: payment.id };
    if (payment.provider === "mock" && process.env.ALLOW_MOCK_PAYMENTS !== "true") {
      throw new Error("Mock payments are disabled");
    }

    if (payment.provider === "flutterwave" || payment.provider === "paystack") {
      const { ok, amountNgn: paidNgn } =
        payment.provider === "flutterwave"
          ? await verifyFlutterwave(data.reference)
          : await verifyPaystack(data.reference);
      if (!ok) throw new Error("Payment not successful");
      // Defense in depth: the amount actually paid must match what we recorded.
      // (paidNgn is 0 when the provider key isn't available at verify time —
      // e.g. a serverless cold start with a rotated secret — in which case we
      // fall through to the webhook/RPC as the source of truth instead of
      // blocking a legitimate payer.)
      if (paidNgn > 0 && paidNgn + 1 < Number(payment.amount_ngn)) {
        throw new Error("Amount paid is short");
      }
    }

    const { data: result, error: rpcErr } = await admin.rpc("fulfill_payment_record", {
      p_payment_id: payment.id,
      p_reference: data.reference,
    });
    if (rpcErr) throw new Error(rpcErr.message);
    if (result && typeof result === "object" && "ok" in result && !result.ok) {
      throw new Error("Fulfillment failed");
    }

    return { ok: true, paymentId: payment.id, purpose: payment.purpose };
  });
