-- CreateTable
CREATE TABLE "shop_enquiries" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "stage" VARCHAR(16) NOT NULL,
    "shop_url" VARCHAR(2048),
    "message" TEXT NOT NULL,
    "support_area" VARCHAR(16),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiry_rate_limits" (
    "key" VARCHAR(64) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "window_started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enquiry_rate_limits_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "shop_enquiries_created_idx" ON "shop_enquiries"("created_at");

-- CreateIndex
CREATE INDEX "enquiry_rate_limits_window_idx" ON "enquiry_rate_limits"("window_started_at");

-- Keep public lead validation intact even for a future server-side caller.
ALTER TABLE "shop_enquiries" ADD CONSTRAINT "shop_enquiries_name_check" CHECK (char_length(name) BETWEEN 1 AND 100);
ALTER TABLE "shop_enquiries" ADD CONSTRAINT "shop_enquiries_email_check" CHECK (char_length(email) BETWEEN 3 AND 254);
ALTER TABLE "shop_enquiries" ADD CONSTRAINT "shop_enquiries_stage_check" CHECK (stage IN ('starting', 'existing'));
ALTER TABLE "shop_enquiries" ADD CONSTRAINT "shop_enquiries_message_check" CHECK (char_length(message) BETWEEN 20 AND 2000);
ALTER TABLE "shop_enquiries" ADD CONSTRAINT "shop_enquiries_shop_url_check" CHECK (shop_url IS NULL OR shop_url ~* '^https?://');
ALTER TABLE "shop_enquiries" ADD CONSTRAINT "shop_enquiries_support_check" CHECK (support_area IS NULL OR support_area IN ('launch', 'manage', 'grow', 'expand'));
ALTER TABLE "enquiry_rate_limits" ADD CONSTRAINT "enquiry_rate_limits_count_check" CHECK (count BETWEEN 1 AND 3);
ALTER TABLE "enquiry_rate_limits" ADD CONSTRAINT "enquiry_rate_limits_key_check" CHECK (key ~ '^[0-9a-f]{64}$');
