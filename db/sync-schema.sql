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

CREATE INDEX IF NOT EXISTS idx_sync_events_device_received ON sync_events(device_id,received_at);
CREATE INDEX IF NOT EXISTS idx_cloud_sales_sold_at ON cloud_sales(sold_at);
CREATE INDEX IF NOT EXISTS idx_cloud_sales_branch_sold ON cloud_sales(branch_name,sold_at);
CREATE INDEX IF NOT EXISTS idx_cloud_products_branch ON cloud_products(branch_name,name);
CREATE INDEX IF NOT EXISTS idx_cloud_stock_branch_sku ON cloud_stock_movements(branch_name,sku);
