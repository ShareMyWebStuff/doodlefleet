import assert from "node:assert/strict";
import test from "node:test";
import { parseShopPreference, selectedShop, sellerShopLanding, shopListingsHref, shopPreferenceCookie, type SellerShopChoice } from "../lib/shops/navigation";
import { safeSignInReturnTo } from "../lib/auth/return-to";
import { buildSellerNavigation } from "../lib/seller-navigation";

const actor = { id: "owner", role: "seller" };
const shop = (id: string, connected = true, workspaceId = "workspace"): SellerShopChoice => ({ id, workspaceId, workspaceName: "Workspace", name: "Same display name", connected, connection: connected ? "connected" : "local", href: shopListingsHref(workspaceId, id) });
test("shop landing uses exact fresh choices and account-bound last selection", () => {
  const first = shop("first"), second = shop("second"), local = shop("local", false);
  assert.equal(sellerShopLanding(actor, [], null), "/dashboard");
  assert.equal(sellerShopLanding(actor, [local], null), "/dashboard");
  assert.equal(sellerShopLanding(actor, [first, local], null), first.href);
  assert.equal(sellerShopLanding(actor, [first, second], null), null);
  assert.equal(sellerShopLanding(actor, [first, second], { userId: actor.id, workspaceId: second.workspaceId, shopId: second.id }), second.href);
  assert.equal(sellerShopLanding(actor, [first, local], { userId: actor.id, workspaceId: local.workspaceId, shopId: local.id }), local.href);
  assert.equal(sellerShopLanding(actor, [first], { userId: "other-user", workspaceId: first.workspaceId, shopId: first.id }), first.href);
  assert.equal(selectedShop(actor, [first], { userId: "other-user", workspaceId: first.workspaceId, shopId: first.id }), undefined);
  assert.equal(selectedShop(actor, [first], { userId: actor.id, workspaceId: "another-workspace", shopId: first.id }), undefined);
  assert.equal(selectedShop(actor, [first], { userId: actor.id, workspaceId: first.workspaceId, shopId: first.id }, "another-workspace"), undefined);
  assert.equal(sellerShopLanding(actor, [first], { userId: actor.id, workspaceId: first.workspaceId, shopId: "deleted-shop" }), first.href);
  assert.equal(sellerShopLanding({ ...actor, role: "admin" }, [first], { userId: actor.id, workspaceId: first.workspaceId, shopId: first.id }), "/admin");
});
test("last-shop cookie has bounded identifiers and is separate from authorisation", () => {
  const cookie = shopPreferenceCookie(actor.id, shop("first"), true);
  assert.match(cookie, /; HttpOnly; SameSite=Lax; Secure$/u);
  const value = cookie.split(";")[0].split("=")[1];
  assert.deepEqual(parseShopPreference(value), { userId: actor.id, workspaceId: "workspace", shopId: "first" });
  for (const input of [undefined, "", "%bad", "a".repeat(1201), Buffer.from('{"userId":"owner","workspaceId":"w","shopId":"s","role":"owner"}').toString("base64url"), Buffer.from('{"userId":"owner","workspaceId":"w","shopId":"../s"}').toString("base64url")]) assert.equal(parseShopPreference(input), null);
});
test("sign-in resumes a shop unless an exact safe deep link or invitation is supplied", () => {
  assert.equal(safeSignInReturnTo(undefined), "/seller-home");
  const invitation = "/invitations/" + "a".repeat(64), handover = "/handover/" + "a".repeat(43);
  for (const path of [invitation, handover, "/dashboard#create-draft", "/admin", "/work", "/service/assigned-work", "/workspaces/client/shops/exact-shop/listings?q=nursery&status=active", "/workspaces/client/work/task-id"]) assert.equal(safeSignInReturnTo(path), path);
  for (const path of ["https://outside.example/workspaces/client/shops/id/listings", "//outside.example/workspaces/client", "workspaces/client", "/workspaces/client/shops/../listings", "/workspaces/client/%2fshops", "/workspaces/client\\admin", "/workspaces/client\n", "/api/seller/selected-shop"]) assert.equal(safeSignInReturnTo(path), "/seller-home");
});
test("selected-shop listing navigation remains exact without changing work or draft anchors", () => {
  const navigation = buildSellerNavigation({ pathname: "/workspaces/personal/shops/exact-shop/listings", shopId: "exact-shop", platformRole: "seller", workspaces: [{ id: "personal", name: "Workspace", role: "owner" }] });
  const links = [...navigation.primary, ...navigation.more, navigation.account].flatMap((group) => group.links);
  assert.equal(links.find((link) => link.id === "your-listings")?.href, "/workspaces/personal/shops/exact-shop/listings");
  assert.equal(links.find((link) => link.id === "your-listings")?.active, true);
  assert.equal(links.find((link) => link.id === "create-draft")?.href, "/dashboard#create-draft");
  assert.equal(navigation.homeHref, "/dashboard");
});
