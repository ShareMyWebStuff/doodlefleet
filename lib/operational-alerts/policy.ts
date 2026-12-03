export const OPERATIONAL_ALERT_TYPES = ["render_failed", "sync_failed", "connection_expired", "approval_overdue", "fulfilment_hold"] as const;
export type AlertType = typeof OPERATIONAL_ALERT_TYPES[number];
export const ALERT_LABELS: Record<AlertType, string> = { render_failed: "Failed render", sync_failed: "Sync needs attention", connection_expired: "Connection needs attention", approval_overdue: "Overdue approval", fulfilment_hold: "Fulfilment hold" };
export type OperationalAlertSource = {
  sourceKey: string; type: AlertType; subjectType: string; subjectId: string; version: string | null;
  shopId: string | null; orderId: string | null; lineId: string | null; ownerId: string | null;
  lastAttemptAt: Date | null; actionLabel: string; href: string; state: "open" | "recovering" | "resolved";
};
export type OperationalAlertView = {
  id: string; type: AlertType; status: "open" | "resolved"; source: OperationalAlertSource;
  openedAt: Date; lastSeenAt: Date; resolvedAt: Date | null; ownerName: string;
  currentSourceHref: string; actionLabel: string;
};
export type OperationalDeliveryView = { id: string; channel: "email"; status: string; recipientId: string; recipientName: string; attempts: number; lastAttemptAt: Date | null; sentAt: Date | null; outcome: string | null; lastError: string | null };
export type OperationalAlertRecord = OperationalAlertView;
export type OperationalAlertDetail = { access: import("@/lib/workspaces/access").WorkspaceAccess; alert: OperationalAlertRecord; deliveries: OperationalDeliveryView[] };
export type OperationalAlertList = { access: import("@/lib/workspaces/access").WorkspaceAccess; records: OperationalAlertRecord[]; total: number; page: number; pageSize: number };
export type OperationalAlertPreferences = { access: import("@/lib/workspaces/access").WorkspaceAccess; emailTypes: AlertType[]; supportedChannels: ["email"] };
export type OperationalNotification = { idempotencyKey: string; recipient: { id: string; email: string }; workspaceId: string; alertId: string; type: AlertType; subject: string; text: string; href: string };
export type OperationalNotificationAdapter = { send(message: OperationalNotification): Promise<{ outcome: "sent" | "failed" | "unknown" }> };
export const DELIVERY_OUTCOMES = { failed: "The transactional notification was not delivered. The operational issue remains visible in Jobs and alerts.", unknown: "The delivery outcome needs checking. It will not be sent again automatically.", suppressed: "Current access, preferences or source state no longer permits this notification." } as const;
