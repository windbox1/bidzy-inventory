CREATE TABLE IF NOT EXISTS sync_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  branch_id INTEGER,
  device_id TEXT NOT NULL,
  event_created_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cloud_sales (
  event_id TEXT PRIMARY KEY REFERENCES sync_events(id),
  local_sale_id TEXT NOT NULL,
  invoice_no TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  subtotal REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  payment_method TEXT NOT NULL,
  sold_at TEXT NOT NULL,
  device_id TEXT NOT NULL,
  items_json TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cloud_products (
  event_id TEXT NOT NULL,
  local_product_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  stock INTEGER NOT NULL,
  reorder_level INTEGER NOT NULL,
  cost_price REAL NOT NULL,
  selling_price REAL NOT NULL,
  created_by TEXT NOT NULL,
  device_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(branch_name,sku)
);

CREATE TABLE IF NOT EXISTS cloud_stock_movements (
  movement_id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES sync_events(id),
  branch_name TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity_change INTEGER NOT NULL,
  reason TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  device_id TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS device_registry (
  device_id TEXT PRIMARY KEY,
  device_name TEXT NOT NULL DEFAULT '',
  branch_name TEXT NOT NULL DEFAULT 'Unassigned',
  architecture TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL DEFAULT '',
  credential_hash TEXT,
  activation_code TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','disabled')),
  first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_at TEXT,
  approved_by TEXT
);

CREATE TABLE IF NOT EXISTS cloud_users (
  login TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('manager','sales')),
  branch_name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cloud_owner (
  id INTEGER PRIMARY KEY CHECK(id=1),
  login TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cloud_debts (
  branch_name TEXT NOT NULL,
  local_debt_id TEXT NOT NULL,
  debtor_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL,
  created_by TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  debt_date TEXT NOT NULL,
  paid_at TEXT,
  paid_by TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(branch_name,local_debt_id)
);

INSERT OR IGNORE INTO device_registry(device_id,status,first_seen,last_seen)
SELECT device_id,'approved',MIN(received_at),MAX(received_at) FROM sync_events GROUP BY device_id;

CREATE INDEX IF NOT EXISTS idx_sync_events_device_received ON sync_events(device_id,received_at);
CREATE INDEX IF NOT EXISTS idx_cloud_sales_sold_at ON cloud_sales(sold_at);
CREATE INDEX IF NOT EXISTS idx_cloud_sales_branch_sold ON cloud_sales(branch_name,sold_at);
CREATE INDEX IF NOT EXISTS idx_cloud_products_branch ON cloud_products(branch_name,name);
CREATE INDEX IF NOT EXISTS idx_cloud_stock_branch_sku ON cloud_stock_movements(branch_name,sku);
CREATE INDEX IF NOT EXISTS idx_device_registry_status ON device_registry(status,last_seen);
CREATE INDEX IF NOT EXISTS idx_cloud_users_branch_active ON cloud_users(branch_name,active);
CREATE INDEX IF NOT EXISTS idx_cloud_debts_branch_status ON cloud_debts(branch_name,paid_at,debt_date);

CREATE TABLE IF NOT EXISTS sync_control (id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO sync_control(id,generation) VALUES(1,0);

CREATE TABLE IF NOT EXISTS cloud_user_removals (
 login TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 role TEXT NOT NULL,
 branch_name TEXT NOT NULL,
 removed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
