import { NextRequest, NextResponse } from "next/server";
import { verifyPolarSignature, saleFromPolarEvent } from "@/lib/polarWebhook";
import { sendMetaEvent } from "@/lib/metaCapi";

/**
 * Endpoint: /api/webhooks/polar
 * 
 * This handler receives events from Polar.sh and synchronizes 
 * transactions with Tolt and Reditus for affiliate tracking.
 */

const POLAR_WEBHOOK_SECRET = process.env.POLAR_WEBHOOK_SECRET || "";
const TOLT_API_KEY = process.env.TOLT_API_KEY || "";
const REDITUS_API_KEY = process.env.REDITUS_API_KEY || "";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();

  // 1. Verify Signature
  const verdict = verifyPolarSignature(
    rawBody,
    {
      id: req.headers.get("webhook-id"),
      timestamp: req.headers.get("webhook-timestamp"),
      signature: req.headers.get("webhook-signature"),
    },
    POLAR_WEBHOOK_SECRET,
  );
  if (!verdict.ok) {
    // Le motif part dans les logs, pas dans la réponse : inutile d'indiquer à
    // qui frappe laquelle des vérifications a échoué.
    console.error("[POLAR WEBHOOK] Signature refusée —", verdict.reason);
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody);
  console.log(`[POLAR WEBHOOK] Received event: ${event.type}`);

  // 2. Une commande payée = une vente. Les abonnements émettent aussi une
  // commande à chaque paiement : les compter en plus ferait des doublons.
  const sale = saleFromPolarEvent(event);
  if (sale) {
    // 3. Notify Tolt
    if (TOLT_API_KEY) {
      try {
        await fetch("https://api.tolt.io/v1/transactions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${TOLT_API_KEY}`,
          },
          body: JSON.stringify({
            customer_id: sale.email, // Using email as ID for tracking
            amount: sale.amount,
            currency: sale.currency,
            external_id: sale.id,
          }),
        });
        console.log(`[TOLT] Transaction reported for ${sale.id}`);
      } catch (err) {
        console.error("[TOLT ERROR]", err);
      }
    }

    // 4. Meta (API Conversions) : l'achat réel, pour le ROI des pubs.
    await sendMetaEvent({
      eventName: "Purchase",
      eventId: `polar_${sale.id}`,
      email: sale.email,
      value: sale.amount,
      currency: sale.currency,
    });

    // 5. Notify Reditus
    if (REDITUS_API_KEY) {
      try {
        await fetch("https://app.getreditus.com/api/v1/payments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${REDITUS_API_KEY}`,
          },
          body: JSON.stringify({
            email: sale.email,
            amount: sale.amount,
            currency: sale.currency,
            external_id: sale.id,
            idempotency_key: `polar_${sale.id}`,
          }),
        });
        console.log(`[REDITUS] Payment reported for ${sale.id}`);
      } catch (err) {
        console.error("[REDITUS ERROR]", err);
      }
    }
  }

  return NextResponse.json({ success: true });
}
