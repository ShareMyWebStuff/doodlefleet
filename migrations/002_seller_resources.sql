-- No accounts or workspace records existed before this migration. Ownership
-- remains attached to Better Auth user IDs; no implicit admin access is added.
CREATE TABLE shops (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
CREATE INDEX shops_owner_idx ON shops (owner_id);

CREATE TABLE listings (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
CREATE INDEX listings_owner_idx ON listings (owner_id);

CREATE TABLE orders (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  shop_id text NOT NULL,
  listing_id text,
  reference text NOT NULL CHECK (char_length(reference) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'fulfilled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, owner_id) REFERENCES shops (id, owner_id),
  FOREIGN KEY (listing_id, owner_id) REFERENCES listings (id, owner_id)
);
CREATE INDEX orders_owner_idx ON orders (owner_id);

-- Marketplace connections are separate from Better Auth's Google accounts.
-- Public CRUD records pending connection metadata only. A future marketplace
-- OAuth callback must verify authorization and store encrypted credentials in
-- a dedicated server-only store before granting any marketplace capability.
CREATE TABLE marketplace_connections (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  shop_id text NOT NULL,
  marketplace text NOT NULL CHECK (marketplace = 'etsy'),
  external_shop_id text NOT NULL CHECK (char_length(external_shop_id) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'pending' CHECK (status = 'pending'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, owner_id) REFERENCES shops (id, owner_id),
  UNIQUE (owner_id, marketplace, external_shop_id)
);
CREATE INDEX marketplace_connections_owner_idx ON marketplace_connections (owner_id);
