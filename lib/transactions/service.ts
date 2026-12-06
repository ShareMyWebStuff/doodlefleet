import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, listAccessibleWorkspaces, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { accessibleTransactionShops, getTransactionAccess, transactionTablesAvailable } from "./access";
import { calculateTransactionContribution } from "./calculations";
import { collectTransactionSources } from "./sources";
import { readTransactionReport } from "./report-service";
import { parseTransactionReportDates, TransactionReportError } from "./report-policy";
import { transactionComponent, transactionContributionParts, transactionEntryInclude, transactionEntryRecord, transactionEvent, transactionMutationSource, transactionOrderEntryIds, transactionOrders, transactionPartRecord, transactionRetry, validateTransactionTarget, writeTransactionEntry } from "./data";
import { MANUAL_TRANSACTION_CATEGORIES, MANUAL_TRANSACTION_SOURCES, parseTransactionFilters, TransactionError, transactionAmount, transactionCategory, transactionCurrency, transactionDivisor, transactionFields as fields, transactionHash as hash, transactionInteger, transactionText as text, transactionTime as time, transactionUuid as uuid, type TransactionDetail, type TransactionFilters, type TransactionGrants, type TransactionList, type TransactionOrder } from "./policy";
import type { TransactionSourceInput, TransactionSourceIssue } from "./source-policy";
import { isLedgerOnlyTransactionCategory, LEDGER_ONLY_TRANSACTION_CATEGORIES } from "./source-policy";

type Tx = Prisma.TransactionClient;
const unallocatedWhere: Prisma.TransactionEntryWhereInput = { category: { notIn: [...LEDGER_ONLY_TRANSACTION_CATEGORIES] }, currentAllocation: 0, OR: [{ boundOrderId: null }, { category: "supplier_charge" }] };
const exceptionWhere: Prisma.TransactionEntryWhereInput = { OR: [unallocatedWhere, { status: "estimate", amountMinor: null }, { category: "refund" }] };
export async function synchronizeTransactionSourcesInTransaction(tx: Tx, actor: WorkspaceActor, wid: string, shopIds: string[], at: Date, orderId?: string) {
    const issues: TransactionSourceIssue[] = [];
    for (const shopId of shopIds) {
      const scope = await getTransactionAccess(tx, actor, wid, shopId, at), collected = await collectTransactionSources(tx, wid, shopId, orderId, at);
      issues.push(...collected.issues);
      for (const entry of collected.entries) {
        try { await writeTransactionEntry(tx, { workspaceId: wid, shopId, actor: scope.actor, at, entry, sourceBound: true }); }
        catch (error) { if (!(error instanceof TransactionError) || error.status !== 409) throw error; issues.push({ code: "source_discrepancy", reference: entry.reference, orderId: entry.orderId, lineId: entry.lineId, currency: entry.currency, message: "This retained source reference differs from its original financial observation. The original amount remains counted; inspect the retained source and record a separately referenced correction rather than overwriting history.", href: `/workspaces/${wid}/transactions${entry.orderId ? `?orderId=${entry.orderId}` : ""}` }); }
      }
    }
    return issues;
  }

export function createTransactionService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new TransactionError("time", "Use a valid financial-recording clock."); return at; }
  async function scoped<T>(actor: WorkspaceActor, wid: string, work: (tx: Tx, at: Date) => Promise<T>) {
    return database.$transaction(async (tx) => { await lockWorkspace(tx, wid); const person = await getVerifiedWorkspaceActor(tx, actor); await getWorkspaceAccess(tx, person, wid); const at = now(); await transactionMutationSource(tx, wid, person.id, at); return work(tx, at); }, { timeout: 30_000 });
  }
  const synchronize = synchronizeTransactionSourcesInTransaction;
  async function entry(tx: Tx, actor: WorkspaceActor, wid: string, entryId: string, at: Date, orderReference?: string): Promise<TransactionDetail> {
    const row = await tx.transactionEntry.findFirst({ where: { id: uuid(entryId, "entryId"), workspaceId: wid }, include: transactionEntryInclude });
    if (!row) throw new WorkspaceAccessError(404, "Financial entry not found.");
    const scope = await getTransactionAccess(tx, actor, wid, row.shopId, at), events = await tx.transactionEvent.findMany({ where: { workspaceId: wid, entryId: row.id }, orderBy: { sequence: "asc" } });
    const orders = await transactionOrders(tx, wid, [row.shopId]), retainedOrderIds = new Set([...(row.boundOrderId ? [row.boundOrderId] : []), ...row.allocations.flatMap((allocation) => allocation.parts.map((part) => part.orderId))]);
    if (orderReference) { const reference = text(orderReference, "orderReference", 200); const matches = await tx.order.findMany({ where: { workspaceId: wid, shopId: row.shopId, OR: [{ reference }, { etsyReceipt: { receiptId: reference } }] }, select: { id: true }, take: 20 }); for (const match of matches) retainedOrderIds.add(match.id); }
    for (const orderId of retainedOrderIds) if (!orders.some((order) => order.id === orderId)) orders.push(...await transactionOrders(tx, wid, [row.shopId], orderId));
    return { access: scope.access, entry: transactionEntryRecord(row), orders, canAllocate: !isLedgerOnlyTransactionCategory(row.category) && !row.sourceBound && row.amountMinor !== null, allocations: row.allocations.map((allocation) => ({ id: allocation.id, number: allocation.number, reason: allocation.reason, actorName: allocation.actorName, createdAt: allocation.createdAt, parts: allocation.parts.map(transactionPartRecord) })), history: events.map((event) => ({ id: event.id, event: event.event, actorName: event.actorName, createdAt: event.createdAt, data: event.data as Record<string, unknown> })) };
  }
  async function orderInTransaction(tx: Tx, actor: WorkspaceActor, wid: string, orderId: string, at: Date, sync = true): Promise<TransactionOrder> {
    const order = await tx.order.findFirst({ where: { id: orderId, workspaceId: wid }, select: { shopId: true } });
    if (!order) throw new WorkspaceAccessError(404, "Order not found.");
    const scope = await getTransactionAccess(tx, actor, wid, order.shopId, at), issues = sync ? await synchronize(tx, actor, wid, [order.shopId], at, orderId) : [];
    const options = await transactionOrders(tx, wid, [order.shopId], orderId); if (!options[0]) throw new WorkspaceAccessError(404, "Imported receipt not found.");
    const ids = await transactionOrderEntryIds(tx, wid, orderId), rows = await tx.transactionEntry.findMany({ where: { workspaceId: wid, id: { in: ids } }, include: transactionEntryInclude, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] });
    const grouped = rows.filter((row) => row.category === "supplier_charge" && row.currentAllocation === 0).map((row) => ({ code: "unallocated_breakdown", message: "Reconcile the full supplier charge into production, supplier postage or reprint components. Its unallocated total is not yet part of this order's contribution.", reference: row.reference, orderId, currency: row.currency, href: `/workspaces/${wid}/transactions/${row.id}` }));
    const canOpenOrder = scope.access.role === "owner" || (options[0].channel === "ebay" ? Boolean((await tx.$queryRaw<{ permitted: boolean }[]>`SELECT EXISTS(SELECT 1 FROM ebay_pilot_orders receipt JOIN ebay_pilots pilot ON pilot.id=receipt.pilot_id AND pilot.workspace_id=receipt.workspace_id JOIN ebay_pilot_config_revisions config ON config.pilot_id=pilot.id AND config.number=pilot.current_revision WHERE receipt.order_id=${orderId} AND receipt.workspace_id=${wid} AND receipt.shop_id=${order.shopId} AND config.content->>'responsibleId'=${scope.actor.id}) AS permitted`)[0]?.permitted) : Boolean(await tx.supplierFulfilmentGrant.findFirst({ where: { workspaceId: wid, shopId: order.shopId, userId: scope.actor.id, action: "submit_orders", revokedAt: null, expiresAt: { gt: at } }, select: { id: true } })));
    return { access: scope.access, order: options[0], entries: rows.map(transactionEntryRecord), contribution: calculateTransactionContribution(transactionContributionParts(rows, orderId), [...issues, ...grouped]), sourceIssues: [...issues, ...grouped], canOpenOrder, canManageGrants: scope.access.role === "owner" };
  }
  async function list(tx: Tx, actor: WorkspaceActor, wid: string, filters: TransactionFilters, at: Date): Promise<TransactionList> {
    const scope = await accessibleTransactionShops(tx, actor, wid, at), selected = filters.shopId ? scope.shops.filter((shop) => shop.id === filters.shopId) : scope.shops;
    if (filters.shopId && !selected.length) throw new WorkspaceAccessError(403, "This shop's financial records are unavailable.");
    if (filters.orderId) { const order = await tx.order.findFirst({ where: { id: filters.orderId, workspaceId: wid, shopId: { in: selected.map((shop) => shop.id) } }, select: { id: true } }); if (!order) throw new WorkspaceAccessError(404, "Order not found in the authorised financial scope."); }
    const issues = await synchronize(tx, actor, wid, selected.map((shop) => shop.id), at, filters.orderId || undefined), ids = filters.orderId ? await transactionOrderEntryIds(tx, wid, filters.orderId) : null;
    const base: Prisma.TransactionEntryWhereInput = { workspaceId: wid, shopId: { in: selected.map((shop) => shop.id) }, ...(ids ? { id: { in: ids } } : {}), ...(filters.currency ? { currency: filters.currency } : {}), ...(filters.category ? { category: filters.category } : {}) };
    const where: Prisma.TransactionEntryWhereInput = { AND: [base, ...(filters.view === "unallocated" ? [unallocatedWhere] : filters.view === "estimates" ? [{ status: "estimate" }] : filters.view === "exceptions" ? [exceptionWhere] : [])] };
    const counts = { all: await tx.transactionEntry.count({ where: base }), unallocated: await tx.transactionEntry.count({ where: { AND: [base, unallocatedWhere] } }), estimates: await tx.transactionEntry.count({ where: { AND: [base, { status: "estimate" }] } }), exceptions: await tx.transactionEntry.count({ where: { AND: [base, exceptionWhere] } }) };
    const total = await tx.transactionEntry.count({ where }), rows = await tx.transactionEntry.findMany({ where, include: transactionEntryInclude, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 100, skip: (filters.page - 1) * 100 }), orders = await transactionOrders(tx, wid, selected.map((shop) => shop.id), filters.orderId || undefined), contributions: TransactionList["contributions"] = [];
    for (const order of orders.slice(0, filters.orderId ? 1 : 20)) {
      const entryIds = await transactionOrderEntryIds(tx, wid, order.id);
      const orderRows = await tx.transactionEntry.findMany({ where: { workspaceId: wid, id: { in: entryIds } }, include: transactionEntryInclude });
      const groupedIssues = orderRows.filter((row) => row.category === "supplier_charge" && row.currentAllocation === 0).map((row) => ({ code: "unallocated_breakdown", reference: row.reference, orderId: order.id, currency: row.currency, message: "Reconcile this supplier charge's full component breakdown before counting it in the order contribution.", href: `/workspaces/${wid}/transactions/${row.id}` }));
      contributions.push({ orderId: order.id, shopId: order.shopId, shopName: order.shopName, receiptId: order.receiptId ?? order.reference, contribution: calculateTransactionContribution(transactionContributionParts(orderRows, order.id), [...issues.filter((issue) => issue.orderId === order.id), ...groupedIssues]) });
    }
    return { access: scope.access, filters, shops: scope.shops, orders, total, counts, entries: rows.map(transactionEntryRecord), sourceIssues: issues, contributions, canManageGrants: scope.access.role === "owner" };
  }
  async function grants(tx: Tx, actor: WorkspaceActor, wid: string, shopId: string, at: Date): Promise<TransactionGrants> {
    const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, wid); if (access.role !== "owner") throw new WorkspaceAccessError(403, "Only the workspace owner manages finance reconciliation grants.");
    const shop = await tx.shop.findFirst({ where: { id: shopId, workspaceId: wid }, select: { id: true, name: true } }); if (!shop) throw new WorkspaceAccessError(404, "Shop not found.");
    const people = await tx.user.findMany({ where: { role: { in: ["seller", "admin"] }, emailVerified: true, banned: false, workspaceMemberships: { some: { workspaceId: wid, role: "operator" } } }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }), rows = await tx.transactionFinanceGrant.findMany({ where: { workspaceId: wid, shopId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }), records: TransactionGrants["grants"] = [];
    for (const row of rows) records.push({ id: row.id, userId: row.userId, userName: (await tx.user.findUnique({ where: { id: row.userId }, select: { name: true } }))?.name ?? "Former member", expiresAt: row.expiresAt, revokedAt: row.revokedAt, grantedByName: row.grantedByName, reason: row.reason, createdAt: row.createdAt, active: !row.revokedAt && row.expiresAt > at && people.some((person) => person.id === row.userId) });
    return { access, shop, people, grants: records };
  }
  async function resolveRecordTarget(tx: Tx, wid: string, shopId: string, input: Record<string, unknown>) {
    const explicitOrder = input.orderId ? text(input.orderId, "orderId", 200) : undefined, explicitLine = input.lineId ? uuid(input.lineId, "lineId") : undefined;
    if (explicitOrder) await validateTransactionTarget(tx, wid, shopId, explicitOrder, explicitLine);
    if (explicitLine && !explicitOrder) throw new TransactionError("lineId", "Select the exact order before choosing a transaction line.");
    const claims: Record<string, string> = {}; for (const key of ["externalOrderReference", "supplierOrderId", "externalTransactionId"] as const) if (input[key]) claims[key] = text(input[key], key, 200);
    const candidates: Set<string>[] = [];
    if (claims.externalOrderReference) candidates.push(new Set((await tx.supplierSubmissionIntent.findMany({ where: { workspaceId: wid, shopId, externalReference: claims.externalOrderReference }, select: { orderId: true } })).map((row) => row.orderId)));
    if (claims.supplierOrderId) candidates.push(new Set((await tx.supplierSubmissionIntent.findMany({ where: { workspaceId: wid, shopId, supplierOrderId: claims.supplierOrderId }, select: { orderId: true } })).map((row) => row.orderId)));
    if (claims.externalTransactionId) candidates.push(new Set((await tx.etsyOrderTransaction.findMany({ where: { workspaceId: wid, transactionId: claims.externalTransactionId, receipt: { shopId } }, select: { receipt: { select: { orderId: true } } } })).map((row) => row.receipt.orderId)));
    let selected = explicitOrder; if (candidates.length) { const intersection = [...candidates[0]].filter((id) => candidates.every((set) => set.has(id)) && (!explicitOrder || explicitOrder === id)); selected = intersection.length === 1 ? intersection[0] : undefined; }
    const matchingIssue = candidates.length && !selected ? "The supplied external identifiers are unmatched or conflicting in this exact shop. Leave the charge open and explicitly allocate it after checking the original source." : null;
    const line = selected && claims.externalTransactionId ? await tx.etsyOrderTransaction.findFirst({ where: { workspaceId: wid, transactionId: claims.externalTransactionId, receipt: { shopId, orderId: selected } }, select: { id: true } }) : null;
    if (line && explicitLine && line.id !== explicitLine) throw new TransactionError("lineId", "The explicit purchased line conflicts with the source's external transaction identifier.");
    return { orderId: selected, lineId: selected ? explicitLine ?? line?.id : undefined, claims, matchingIssue };
  }
  return {
    async navigation(actor: WorkspaceActor) { const current = await getVerifiedWorkspaceActor(database, actor), workspaces = await listAccessibleWorkspaces(database, current), result: string[] = []; for (const workspace of workspaces) { if (workspace.role === "owner") { result.push(workspace.id); continue; } if (workspace.role !== "operator") continue; const permitted = await database.$transaction(async (tx) => { if (!await transactionTablesAvailable(tx)) return false; const grant = await tx.transactionFinanceGrant.findFirst({ where: { workspaceId: workspace.id, userId: current.id, revokedAt: null, expiresAt: { gt: now() } }, select: { shopId: true } }); if (!grant) return false; try { await getTransactionAccess(tx, current, workspace.id, grant.shopId, now()); return true; } catch (error) { if (error instanceof WorkspaceAccessError) return false; throw error; } }); if (permitted) result.push(workspace.id); } return result; },
    list(actor: WorkspaceActor, wid: string, value: Record<string, unknown> = {}) { const filters = parseTransactionFilters(value); return scoped(actor, wid, (tx, at) => list(tx, actor, wid, filters, at)); },
    report(actor: WorkspaceActor, wid: string, value: Record<string, unknown> = {}, options: { allRows?: boolean } = {}) {
      try { const filters = { ...parseTransactionFilters(value), ...parseTransactionReportDates(value, now()) }; return scoped(actor, wid, async (tx, at) => { try { return await readTransactionReport(tx, actor, wid, filters, at, synchronize, options.allRows); } catch (error) { if (error instanceof TransactionReportError) throw new TransactionError(error.field, error.message); throw error; } }); }
      catch (error) { if (error instanceof TransactionReportError) throw new TransactionError(error.field, error.message); throw error; }
    },
    detail(actor: WorkspaceActor, wid: string, entryId: string, lookup: { orderReference?: string } = {}) { return scoped(actor, wid, (tx, at) => entry(tx, actor, wid, entryId, at, lookup.orderReference)); },
    order(actor: WorkspaceActor, wid: string, orderId: string) { return scoped(actor, wid, (tx, at) => orderInTransaction(tx, actor, wid, text(orderId, "orderId", 200), at)); },
    synchronize(actor: WorkspaceActor, wid: string, value: unknown) { const input = fields(value, ["shopId", "orderId", "requestKey"]); uuid(input.requestKey, "requestKey"); const filters = parseTransactionFilters(input); return scoped(actor, wid, (tx, at) => list(tx, actor, wid, filters, at)); },
    record(actor: WorkspaceActor, wid: string, value: unknown) {
      const input = fields(value, ["shopId", "source", "reference", "category", "status", "amountMinor", "currency", "occurredAt", "description", "evidence", "orderId", "lineId", "replacementRevisionId", "externalOrderReference", "supplierOrderId", "externalTransactionId", "confirmed", "requestKey"]), shopId = text(input.shopId, "shopId", 200), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash(input), category = transactionCategory(input.category), source = String(input.source), status = String(input.status), currency = transactionCurrency(input.currency), occurredAt = time(input.occurredAt, "occurredAt"), description = text(input.description, "description", 2000), evidence = text(input.evidence, "evidence", 4000), reference = text(input.reference, "reference", 240);
      if (!(MANUAL_TRANSACTION_CATEGORIES as readonly string[]).includes(category) || !(MANUAL_TRANSACTION_SOURCES as readonly string[]).includes(source) || !["confirmed", "estimate"].includes(status) || input.confirmed !== true) throw new TransactionError("confirmed", "Explicitly record a supported cost, estimate, payout movement or DoodleFleet service charge. Receipt income and buyer refunds come from their retained canonical records.");
      if (isLedgerOnlyTransactionCategory(category)) {
        if (status !== "confirmed") throw new TransactionError("status", "Record an actual payout movement or service charge; these entries cannot be estimated.");
        for (const field of ["orderId", "lineId", "replacementRevisionId", "externalOrderReference", "supplierOrderId", "externalTransactionId"] as const) if (input[field]) throw new TransactionError(field, "Payout movements and DoodleFleet service charges are shop-wide entries, separate from merchant order contribution.");
      }
      const amountMinor = transactionAmount(input.amountMinor, "amountMinor", status === "estimate");
      return scoped(actor, wid, async (tx, at) => {
        const scope = await getTransactionAccess(tx, actor, wid, shopId, at), previous = await transactionRetry(tx, wid, requestKey, "record_confirmed", fingerprint); if (previous?.entryId) return entry(tx, actor, wid, previous.entryId, at);
        if (occurredAt > at) throw new TransactionError("occurredAt", "Record the actual transaction date, not a future or import date.");
        const target = await resolveRecordTarget(tx, wid, shopId, input); if (status === "estimate" && !target.orderId) throw new TransactionError("orderId", "An estimate or missing expected cost must identify its exact order.");
        let replacementRevisionId: string | undefined, replacementId: string | undefined;
        if (category === "reprint") { replacementRevisionId = uuid(input.replacementRevisionId, "replacementRevisionId"); const revision = await tx.customerReplacementRevision.findFirst({ where: { id: replacementRevisionId, workspaceId: wid, approval: { status: "approved" }, replacement: { customerCase: { shopId, orderId: target.orderId ?? "" } } }, include: { replacement: { select: { id: true, caseId: true } } } }); if (!revision || !target.orderId) throw new TransactionError("replacementRevisionId", "Link an approved exact replacement proposal for this order; approval alone is not an incurred charge."); const snapshot = revision.snapshot as { lineId: string }; if (target.lineId && target.lineId !== snapshot.lineId) throw new TransactionError("lineId", "The reprint charge must affect its approved purchased line."); target.lineId = snapshot.lineId; replacementId = revision.replacement.id; }
        else if (input.replacementRevisionId) throw new TransactionError("replacementRevisionId", "Only a reprint charge can link a replacement proposal.");
        const normalized: TransactionSourceInput = { source, reference, category, status: status as "confirmed" | "estimate", amountMinor, currency, divisor: transactionDivisor(currency), occurredAt, description, evidence, orderId: target.orderId, lineId: target.lineId, componentKey: transactionComponent(category, target.lineId, replacementId), replacementRevisionId, sourceSnapshot: { identifiers: target.claims, matchingIssue: target.matchingIssue, manuallyAttested: true, moneyMoved: false }, required: true };
        const written = await writeTransactionEntry(tx, { workspaceId: wid, shopId, actor: scope.actor, at, entry: normalized, sourceBound: false });
        await transactionEvent(tx, { workspaceId: wid, shopId, entryId: written.row.id, event: "record_confirmed", actor: scope.actor, at, requestKey, fingerprint, data: { source, reference, category, status, created: written.created, sourceIdentifiers: target.claims, matchingIssue: target.matchingIssue, moneyMoved: false } });
        return entry(tx, actor, wid, written.row.id, at);
      });
    },
    allocate(actor: WorkspaceActor, wid: string, entryId: string, value: unknown) {
      const input = fields(value, ["expectedRevision", "parts", "reason", "confirmed", "requestKey"]), expected = transactionInteger(input.expectedRevision, "expectedRevision"), reason = text(input.reason, "reason"), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ entryId, ...input });
      if (input.confirmed !== true || !Array.isArray(input.parts) || !input.parts.length || input.parts.length > 100) throw new TransactionError("parts", "Explicitly reconcile the full charge with 1 to 100 order/line components.");
      const parts = input.parts.map((value) => { const part = fields(value, ["orderId", "lineId", "category", "amountMinor"]); return { orderId: text(part.orderId, "orderId", 200), lineId: part.lineId ? uuid(part.lineId, "lineId") : null, category: transactionCategory(part.category), amountMinor: transactionInteger(part.amountMinor, "amountMinor") }; });
      return scoped(actor, wid, async (tx, at) => {
        const current = await entry(tx, actor, wid, entryId, at), scope = await getTransactionAccess(tx, actor, wid, current.entry.shopId, at); if (await transactionRetry(tx, wid, requestKey, "allocated", fingerprint)) return current;
        if (!current.canAllocate || current.entry.amountMinor === null) throw new TransactionError("entryId", "This exact source-bound entry or unknown estimate cannot be reassigned.", 409);
        if (current.entry.currentAllocation !== expected) throw new TransactionError("expectedRevision", "Another reconciliation changed this entry. Review its current allocation before saving.", 409);
        const total = parts.reduce((sum, part) => sum + BigInt(part.amountMinor), 0n); if (total !== BigInt(current.entry.amountMinor)) throw new TransactionError("parts", "The complete breakdown must equal the original charge exactly. Components attribute that one charge; they are not additional costs.");
        const unique = new Set(parts.map((part) => `${part.orderId}|${part.lineId ?? ""}|${part.category}`)); if (unique.size !== parts.length) throw new TransactionError("parts", "Combine repeated identical order/line/category components into one amount.");
        for (const part of parts) { if (current.entry.category === "supplier_charge" ? !["supplier_production", "supplier_postage"].includes(part.category) : part.category !== current.entry.category) throw new TransactionError("category", "Use the original category, or production/postage components for one combined supplier charge. Reprints require their exact separate approved proposal."); await validateTransactionTarget(tx, wid, current.entry.shopId, part.orderId, part.lineId); if (part.category === "reprint" && (part.orderId !== current.entry.boundOrderId || part.lineId !== current.entry.boundLineId)) throw new TransactionError("lineId", "A reprint charge remains pinned to the exact approved proposal's order and line."); }
        const allocation = await tx.transactionAllocation.create({ data: { workspaceId: wid, entryId, number: expected + 1, reason, actorId: scope.actor.id, actorName: scope.actor.name, requestKey, fingerprint, createdAt: at } });
        for (const part of parts) await tx.transactionAllocationPart.create({ data: { ...part, workspaceId: wid, allocationId: allocation.id, componentKey: part.category === "reprint" ? current.entry.componentKey : transactionComponent(part.category, part.lineId) } });
        await tx.transactionEntry.update({ where: { id: entryId }, data: { currentAllocation: expected + 1 } });
        await transactionEvent(tx, { workspaceId: wid, shopId: current.entry.shopId, entryId, event: "allocated", actor: scope.actor, at, requestKey, fingerprint, data: { allocationId: allocation.id, revision: expected + 1, previousRevision: expected, reason, parts, parentAmountMinor: current.entry.amountMinor, moneyMoved: false } });
        return entry(tx, actor, wid, entryId, at);
      });
    },
    grants(actor: WorkspaceActor, wid: string, shopId: string) { return scoped(actor, wid, (tx, at) => grants(tx, actor, wid, shopId, at)); },
    grant(actor: WorkspaceActor, wid: string, shopId: string, value: unknown) {
      const input = fields(value, ["userId", "expiresAt", "reason", "confirmed", "requestKey"]), userId = text(input.userId, "userId", 200), expiresAt = time(input.expiresAt, "expiresAt"), reason = text(input.reason, "reason", 2000), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ shopId, ...input }); if (input.confirmed !== true) throw new TransactionError("confirmed", "Explicitly authorise this named Operator for this shop's financial records and reconciliation only.");
      return scoped(actor, wid, async (tx, at) => { const current = await grants(tx, actor, wid, shopId, at), person = await getVerifiedWorkspaceActor(tx, actor); if (await transactionRetry(tx, wid, requestKey, "grant_created", fingerprint)) return current; if (!current.people.some((person) => person.id === userId) || expiresAt <= at || expiresAt.getTime() > at.getTime() + 31 * 86_400_000) throw new TransactionError("userId", "Choose a current verified Operator and a future expiry within 31 days."); await tx.transactionFinanceGrant.updateMany({ where: { workspaceId: wid, shopId, userId, revokedAt: null }, data: { revokedAt: at, revokedById: person.id } }); const grant = await tx.transactionFinanceGrant.create({ data: { workspaceId: wid, shopId, userId, expiresAt, reason, grantedById: person.id, grantedByName: person.name, requestKey, createdAt: at } }); await transactionEvent(tx, { workspaceId: wid, shopId, event: "grant_created", actor: person, at, requestKey, fingerprint, data: { grantId: grant.id, userId, reason, expiresAt: expiresAt.toISOString(), financialExecutionAuthority: false } }); return grants(tx, actor, wid, shopId, at); });
    },
    revoke(actor: WorkspaceActor, wid: string, shopId: string, value: unknown) {
      const input = fields(value, ["grantId", "reason", "requestKey"]), grantId = uuid(input.grantId, "grantId"), reason = text(input.reason, "reason", 2000), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ shopId, ...input });
      return scoped(actor, wid, async (tx, at) => { const current = await grants(tx, actor, wid, shopId, at), person = await getVerifiedWorkspaceActor(tx, actor); if (await transactionRetry(tx, wid, requestKey, "grant_revoked", fingerprint)) return current; const grant = await tx.transactionFinanceGrant.findFirst({ where: { id: grantId, workspaceId: wid, shopId } }); if (!grant) throw new WorkspaceAccessError(404, "Finance reconciliation grant not found."); if (!grant.revokedAt) await tx.transactionFinanceGrant.update({ where: { id: grantId }, data: { revokedAt: at, revokedById: person.id } }); await transactionEvent(tx, { workspaceId: wid, shopId, event: "grant_revoked", actor: person, at, requestKey, fingerprint, data: { grantId, userId: grant.userId, reason } }); return grants(tx, actor, wid, shopId, at); });
    },
  };
}
export type TransactionService = ReturnType<typeof createTransactionService>;
