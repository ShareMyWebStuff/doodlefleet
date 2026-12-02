import type { SceneFixtureContext } from "./scene-fixtures";
import { readyListingProfileDraft } from "./listing-profile-fixtures";

/** A real Kingfisher listing with PP013/15/17/18 media and PP023 approved prices. */
export async function readyListingPublicationDraft(context: SceneFixtureContext, shopId: string) {
  return readyListingProfileDraft(context, shopId);
}

/** Explicit local observations; these identifiers never claim provider authorisation. */
export const publicationFixtureSettings = {
  taxonomyId: "66",
  categoryName: "Fixture seller-selected print category",
  whoMade: "i_did",
  whenMade: "made_to_order",
  isSupply: false,
  categoryAttributes: "Fixture category form showed no additional required attributes.",
  categoryAttributesReviewed: true,
  categoryAttributesReference: "Fixture observation of the selected Etsy category's current attribute form; no additional required attributes were shown.",
  quantity: 10,
  shippingProfileId: "991188",
  readinessStateId: "771124",
  returnPolicyId: "881122",
  returnPolicyExemption: "",
  imagePolicyBasis: "authorised_pod_mockup",
  imagePolicyReference: "Fixture merchant records original artwork designed by the seller and printed by the recorded production partner; approved scene images show the actual proposed print.",
};
