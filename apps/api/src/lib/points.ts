import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;
type InvoiceFacts = { amountEgp: number; serviceCategory: string; partnerId: string | null };
export type Rule = Awaited<ReturnType<Tx["loyaltyRule"]["findMany"]>>[number];

/**
 * One point is worth one Egyptian pound at redemption, so a base rate of 2 points per
 * 100 EGP is a 2% return. The cap on the base rule limits what a single invoice can earn.
 */
export function pointsFor(rules: Rule[], invoice: InvoiceFacts): number {
  const active = rules.filter((r) => r.activeStatus);
  const base = active.find((r) => r.ruleType === "BASE_RATE");
  if (!base) return 0;

  let points = (invoice.amountEgp / 100) * base.pointsPer100Egp;
  const category = active.find((r) => r.ruleType === "CATEGORY_MULTIPLIER" && r.serviceCategory === invoice.serviceCategory);
  if (category) points *= category.multiplier;

  for (const rule of active) {
    const applies =
      rule.ruleType === "THRESHOLD_BONUS" ||
      (rule.ruleType === "PROMOTION" && (!rule.partnerId || rule.partnerId === invoice.partnerId));
    if (applies && invoice.amountEgp >= rule.minInvoiceAmount) points += rule.bonusPoints;
  }

  const total = Math.max(0, Math.floor(points));
  return base.maxPoints ? Math.min(total, base.maxPoints) : total;
}
