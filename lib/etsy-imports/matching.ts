import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { listingEditorStateFromRow } from "@/lib/listings/service";
import { WorkspaceAccessError, type WorkspaceAccess } from "@/lib/workspaces/access";
import { importHash, type EtsyImportChoices, type EtsyImportItemRecord, type EtsyImportTarget, type EtsyRemoteListing } from "@/lib/etsy-imports/policy";

export async function importChoices(tx: Prisma.TransactionClient, access: WorkspaceAccess): Promise<EtsyImportChoices> {
  const products=await tx.product.findMany({where:{workspaceId:access.id},select:{id:true,name:true,type:true,variants:{select:{id:true,sku:true,size:true,frame:true,finish:true,status:true},orderBy:[{createdAt:"asc"},{id:"asc"}]}},orderBy:[{name:"asc"},{id:"asc"}]});
  const listings=await tx.listing.findMany({where:{workspaceId:access.id,status:{not:"archived"}},include:{editorState:true,productLinks:{select:{id:true,productId:true,variantId:true,shopId:true,channel:true}}},orderBy:[{updatedAt:"desc"},{id:"asc"}]});
  const targets:EtsyImportChoices["listings"]=listings.map((row)=>{const editor=listingEditorStateFromRow(row);return {id:row.id,title:row.title,productId:editor.productId,shopId:editor.shopId,channel:editor.channel};});
  return {products,listings:targets};
}

type Item=Prisma.EtsyImportItemGetPayload<object>;
type Batch=Prisma.EtsyImportBatchGetPayload<object>;
const externalInclude={variations:true,listing:{select:{title:true,status:true}},product:{select:{name:true}}} as const;
type External=Prisma.EtsyExternalListingGetPayload<{include:typeof externalInclude}>;
export type ImportMatchContext={external:Map<string,External>;usedIds:Set<string>;setSkus:Set<string>};
export async function loadImportMatchContext(tx:Prisma.TransactionClient,access:WorkspaceAccess,batch:Batch,items:Item[]):Promise<ImportMatchContext>{
 const external=await tx.etsyExternalListing.findMany({where:{workspaceId:access.id,externalShopId:batch.externalShopId,externalListingId:{in:items.map((item)=>item.externalListingId)}},include:externalInclude});
 const used=await tx.etsyExternalListing.findMany({where:{workspaceId:access.id},select:{listingId:true}});
 const sets=await tx.catalogueSku.findMany({where:{workspaceId:access.id,kind:"set"},select:{sku:true}});
 return {external:new Map(external.map((row)=>[row.externalListingId,row])),usedIds:new Set(used.map((row)=>row.listingId)),setSkus:new Set(sets.map((row)=>row.sku))};
}
export async function matchImportItem(tx:Prisma.TransactionClient,access:WorkspaceAccess,batch:Batch,item:Item,choices:EtsyImportChoices,context?:ImportMatchContext):Promise<EtsyImportItemRecord> {
  const payload=item.payload as unknown as EtsyRemoteListing;
  if(importHash(payload)!==item.snapshotHash)throw new WorkspaceAccessError(503,"This stored Etsy preview failed its integrity check.");
  const existing=context?context.external.get(item.externalListingId)??null:await tx.etsyExternalListing.findUnique({where:{workspaceId_externalShopId_externalListingId:{workspaceId:access.id,externalShopId:batch.externalShopId,externalListingId:item.externalListingId}},include:externalInclude});
  const identityWrongShop=Boolean(existing && existing.shopId!==batch.shopId);
  const sameSkuCounts=new Map<string,number>(); for (const entry of payload.variations) if(entry.sku) sameSkuCounts.set(entry.sku,(sameSkuCounts.get(entry.sku)??0)+1);
  const allVariants=choices.products.flatMap((product)=>product.variants.map((variant)=>({...variant,productId:product.id,productName:product.name})));
  const linkedVariations=new Map(existing?.variations.map((variation)=>[variation.externalVariationId,variation])??[]),variantsById=new Map(allVariants.map((variant)=>[variant.id,variant])),variantsBySku=new Map<string,typeof allVariants>();
  for(const variant of allVariants){const group=variantsBySku.get(variant.sku)??[];group.push(variant);variantsBySku.set(variant.sku,group);}
  const variations=payload.variations.map((variation)=>{
    const linked=linkedVariations.get(variation.variationId);
    const byExternal=linked?.variantId?variantsById.get(linked.variantId):undefined;
    const exact=variation.sku?variantsBySku.get(variation.sku)??[]:[];
    const selected=byExternal ?? (exact.length===1 && sameSkuCounts.get(variation.sku!)===1 && exact[0].status!=="archived" ? exact[0] : undefined);
    return {...variation,externalVariationId:variation.variationId,proposedVariantId:selected?.id??null,productId:selected?.productId??null,matchedBy:byExternal?"external" as const:selected?"sku" as const:null,reason:byExternal?byExternal.status==="archived"?"Existing external link resolves to a retired SKU; keep history and choose Skip or restore the catalogue variant.":"Existing external variation identity takes precedence over its current SKU.":sameSkuCounts.get(variation.sku??"")!>1?"This SKU occurs on several Etsy variations; choose each exact local variant explicitly.":exact.length && exact[0].status==="archived"?"This exact SKU is retired and cannot be added to a new import mapping.":selected?"Exact SKU match in this workspace.":variation.sku?"No unambiguous active variant has this exact SKU in the workspace.":"No SKU is recorded; choose a variant explicitly or retain this variation as unmapped."};
  });
  let outcome:EtsyImportItemRecord["outcome"]="create",reason="No existing external identity or exact-SKU local listing target was found. Create an independent local draft.";
  let proposedTarget:EtsyImportTarget|null=null; const candidates:EtsyImportTarget[]=[];
  const productIds=[...new Set(variations.flatMap((entry)=>entry.productId?[entry.productId]:[]))];
  const reservedSets=context?payload.variations.flatMap((row)=>row.sku&&context.setSkus.has(row.sku)?[{sku:row.sku}]:[]):await tx.catalogueSku.findMany({where:{workspaceId:access.id,kind:"set",sku:{in:payload.variations.flatMap((row)=>row.sku?[row.sku]:[])}},select:{sku:true}});
  const ambiguousVariations=variations.some((entry)=>entry.sku && (sameSkuCounts.get(entry.sku)??0)>1);
  if(existing && !identityWrongShop) {
    const heldProductId=existing.productId??choices.listings.find((listing)=>listing.id===existing.listingId)?.productId??null;
    const proposedProductId=heldProductId??(productIds.length===1?productIds[0]:null);
    proposedTarget={listingId:existing.listingId,productId:proposedProductId,title:existing.listing.title,productName:choices.products.find((product)=>product.id===proposedProductId)?.name??existing.product?.name??null};
    outcome=existing.listing.status==="archived"?"conflict":"match";
    reason=existing.listing.status==="archived"?"This external listing already belongs to a retired local record. Skip it; import cannot rewrite or retarget that record.":"The existing external shop/listing identity resolves to this exact local listing; its edits are preserved.";
    if(productIds.length>1 || heldProductId && productIds.some((id)=>id!==heldProductId)) { outcome="conflict"; reason+=" Unlinked variation SKUs point elsewhere; explicitly leave them unmapped or select variants from the retained product."; }
  } else if(identityWrongShop) { outcome="conflict"; reason="This external Etsy listing is already attached to another local shop in this workspace. Skip it rather than creating or retargeting a duplicate."; }
  else {
    const usedIds=context?context.usedIds:new Set((await tx.etsyExternalListing.findMany({where:{workspaceId:access.id},select:{listingId:true}})).map((link)=>link.listingId));
    for(const target of choices.listings.filter((listing)=>listing.productId && productIds.includes(listing.productId) && listing.shopId===batch.shopId && listing.channel==="etsy" && !usedIds.has(listing.id))) {
      const product=choices.products.find((product)=>product.id===target.productId)!; candidates.push({listingId:target.id,productId:product.id,title:target.title,productName:product.name});
    }
    if(productIds.length>1 || ambiguousVariations || candidates.length>1 || reservedSets.length) { outcome="conflict"; reason=reservedSets.length?"An exact SKU belongs to a sellable set rather than a single product variant. Choose explicitly or skip; sets are not silently converted into singles.":productIds.length>1?"Different Etsy variations resolve to different local products. Choose one product and review every variation, or skip this listing.":ambiguousVariations?"Repeated variation SKUs do not identify which exact variant each Etsy variation represents. Choose explicitly or skip.":"Several local drafts have exact-SKU evidence for this destination. A human must choose the intended draft."; }
    else if(candidates.length===1) {outcome="match";proposedTarget=candidates[0];reason="Exact variation SKUs resolve to one product and one existing local draft for this shop. Its ID and saved edits will be preserved.";}
    else if(productIds.length===1) {const product=choices.products.find((product)=>product.id===productIds[0])!;proposedTarget={listingId:null,productId:product.id,title:payload.title,productName:product.name};reason="Exact SKUs identify this product, but no unused local draft for this shop exists. Create a separate local listing.";}
  }
  if(payload.type && productIds.some((id)=>choices.products.find((product)=>product.id===id)?.type!==payload.type)) {outcome="conflict";reason="Exact SKU evidence points to a different physical/digital product type. Choose a compatible product explicitly or skip; fulfilment cannot inherit the wrong type.";}
  if(existing && existing.sourceSequence>batch.sequence && existing.payloadHash!==item.snapshotHash) { outcome="conflict"; reason="A newer confirmed import has different Etsy data for this listing. Skip this old row and fetch a current preview; older inventory cannot overwrite the newer mapping state."; }
  if(!payload.inventoryAvailable || !payload.variations.length) reason+=" Etsy inventory is unavailable or contains no variation identifiers; the legacy listing remains accessible and requires later mapping review.";
  const base:EtsyImportItemRecord={id:item.id,externalListingId:item.externalListingId,title:payload.title,state:payload.state,type:payload.type,outcome,reason,proposedTarget,candidates,variations,fingerprint:"",status:item.status as EtsyImportItemRecord["status"],resultListingId:item.resultListingId,appliedAt:item.appliedAt};
  if(item.status==="applied" && item.decision && typeof item.decision==="object") {const decision=item.decision as {action?:string};if(decision.action==="match"||decision.action==="create")base.outcome=decision.action;base.reason="The seller confirmed this reviewed decision. Its local listing ID and all existing draft edits are retained; newer imports cannot rewrite this receipt.";}
  if(item.status==="skipped") {base.outcome="skip";base.reason="The seller explicitly skipped this row. This receipt creates no local listing or variation links.";}
  return {...base,fingerprint:importHash({payloadHash:item.snapshotHash,shopId:batch.shopId,externalShopId:batch.externalShopId,outcome,reason,proposedTarget,candidates,variations})};
}
