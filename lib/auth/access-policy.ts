export type ResourceActor = {
  id: string;
  role?: string | null;
  emailVerified?: boolean;
};

export class AccessDeniedError extends Error {
  readonly status = 403;

  constructor() {
    super("Seller access is required.");
    this.name = "AccessDeniedError";
  }
}

// Platform administrators gain no implicit access to seller-owned records.
// Personal workspace ownership does not replace this verified-seller check.
// Delegated workspace access requires real memberships in a later ticket.
export function assertSellerActor(actor: ResourceActor): void {
  if (!actor.id || actor.role !== "seller" || actor.emailVerified !== true) {
    throw new AccessDeniedError();
  }
}
