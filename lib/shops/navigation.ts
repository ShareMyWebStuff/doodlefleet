import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { marketplaceConnectionStatus, etsyProofSelect } from "@/lib/etsy/status";
import { listAccessibleWorkspaces, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

export const SELECTED_SHOP_COOKIE = "doodlefleet-selected-shop";
export type ShopPreference = { userId: string; workspaceId: string; shopId: string };
export type SellerShopChoice = { id: string; workspaceId: string; workspaceName: string; name: string; connected: boolean; connection: string; href: string };

export function shopListingsHref(workspaceId: string, shopId: string) {
  return `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(shopId)}/listings`;
}

/** A preference never supplies authority: every choice is reloaded for this actor. */
export function parseShopPreference(value: string | undefined): ShopPreference | null {
  if (!value || value.length > 1200 || !/^[A-Za-z0-9_-]+$/u.test(value)) return null;
  try {
    const data = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).sort().join(",") !== "shopId,userId,workspaceId") return null;
    if (![data.userId, data.workspaceId, data.shopId].every((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/u.test(id))) return null;
    return data;
  } catch { return null; }
}

export function selectedShop(actor: Pick<WorkspaceActor, "id">, choices: SellerShopChoice[], preference: ShopPreference | null, workspaceId?: string) {
  if (preference?.userId !== actor.id || workspaceId && preference.workspaceId !== workspaceId) return undefined;
  return choices.find((shop) => shop.id === preference.shopId && shop.workspaceId === preference.workspaceId);
}

export function sellerShopLanding(actor: Pick<WorkspaceActor, "id" | "role">, choices: SellerShopChoice[], preference: ShopPreference | null): string | null {
  if (actor.role === "admin") return "/admin";
  const previous = selectedShop(actor, choices, preference);
  if (previous) return previous.href;
  const connected = choices.filter((shop) => shop.connected);
  if (connected.length === 1) return connected[0].href;
  return connected.length > 1 ? null : "/dashboard";
}

export function shopPreferenceCookie(actorId: string, shop: Pick<SellerShopChoice, "id" | "workspaceId">, secure: boolean) {
  const value = Buffer.from(JSON.stringify({ userId: actorId, workspaceId: shop.workspaceId, shopId: shop.id })).toString("base64url");
  return `${SELECTED_SHOP_COOKIE}=${value}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export async function listSellerShopChoices(database: PrismaClient, actor: WorkspaceActor): Promise<SellerShopChoice[]> {
  const workspaces = (await listAccessibleWorkspaces(database, actor)).filter((workspace) => workspace.role === "owner");
  if (!workspaces.length) return [];
  const shops = await database.shop.findMany({
    where: { ownerId: actor.id, workspaceId: { in: workspaces.map((workspace) => workspace.id) }, etsyOnboarding: false },
    select: { id: true, name: true, workspaceId: true, etsyConnection: { select: etsyProofSelect } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return shops.map((shop) => {
    const connection = shop.etsyConnection ? marketplaceConnectionStatus({ marketplace: "etsy", status: shop.etsyConnection.status, etsyVerification: shop.etsyConnection }) : "local";
    return { id: shop.id, name: shop.name, workspaceId: shop.workspaceId, workspaceName: workspaces.find((workspace) => workspace.id === shop.workspaceId)!.name, connected: connection === "connected", connection, href: shopListingsHref(shop.workspaceId, shop.id) };
  });
}

export async function requireSelectableShop(database: PrismaClient, actor: WorkspaceActor, workspaceId: unknown, shopId: unknown) {
  if (typeof workspaceId !== "string" || typeof shopId !== "string") throw new WorkspaceAccessError(400, "Choose a shop in its workspace.");
  return withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction) => {
    const shop = await transaction.shop.findFirst({ where: { id: shopId, workspaceId, ownerId: actor.id, etsyOnboarding: false }, select: { id: true, workspaceId: true } });
    if (!shop) {
      throw new WorkspaceAccessError(404, "Shop not found.");
    }
    return { ...shop, href: shopListingsHref(shop.workspaceId, shop.id) };
  });
}
