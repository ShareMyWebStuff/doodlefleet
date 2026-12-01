import { SERVICE_PACKAGE_LABELS, type ServicePlanTerms } from "@/lib/service-plans/policy";
import { PLAN_FIELD_GROUPS, PLAN_TERM_LABELS } from "@/components/service-plans/labels";

const moneyFields = new Set(["feeAmount", "spendLimitAmount", "advertisingSpendLimitAmount", "refundLimitAmount"]);
export function planMoney(amount: string | null, currency: string | null): string {
  if (amount === null) return "Not agreed";
  return (currency === "GBP" ? "£" : currency ? currency + " " : "") + amount + (currency ? "" : " (currency not agreed)");
}
export function PlanTerms({ terms }: { terms: ServicePlanTerms }) {
  return <div className="mt-5 space-y-6">{PLAN_FIELD_GROUPS.map((group) => <section key={group.title}><h3 className="font-semibold">{group.title}</h3><dl className="mt-3 space-y-4">{group.fields.map((name) => {
    const value = terms[name];
    const display = value === null ? "Not agreed" : name === "package" ? SERVICE_PACKAGE_LABELS[value as keyof typeof SERVICE_PACKAGE_LABELS] : moneyFields.has(name) ? planMoney(value as string, terms.currency) : String(value);
    return <div key={name}><dt className="text-sm text-muted-foreground">{PLAN_TERM_LABELS[name]}</dt><dd className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{display}</dd></div>;
  })}</dl></section>)}</div>;
}
