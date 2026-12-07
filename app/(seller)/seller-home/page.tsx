import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { ShopChooser } from "@/components/seller/shop-switcher";
import { listSellerShopChoices, parseShopPreference, sellerShopLanding, SELECTED_SHOP_COOKIE } from "@/lib/shops/navigation";

export const metadata = { title: "Choose your shop | DoodleFleet", robots: { index: false, follow: false } };
async function Landing() {
  const { user } = await requireWorkspacePageSession();
  const choices = await listSellerShopChoices(getDatabase(), user);
  const preference = parseShopPreference((await cookies()).get(SELECTED_SHOP_COOKIE)?.value);
  const destination = sellerShopLanding(user, choices, preference);
  if (destination) redirect(destination);
  return <main id="main-content" tabIndex={-1} className="mr-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Choose your shop</h1><p className="mt-3 text-muted-foreground">Open a shop to see its listings and available Etsy actions.</p><ShopChooser choices={choices} /><div className="mt-6 flex flex-wrap gap-5"><Link href="/dashboard" prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Open workspace Home</Link><Link href="/shops" prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Connect or set up another shop</Link></div></main>;
}
export default function SellerLandingPage() { return <Suspense fallback={<p role="status" className="p-6">Opening your shop…</p>}><Landing /></Suspense>; }
