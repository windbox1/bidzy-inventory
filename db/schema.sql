CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('admin','sales')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS products (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  sku VARCHAR(80) UNIQUE NOT NULL,
  category VARCHAR(80) NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 5 CHECK (reorder_level >= 0),
  cost_price NUMERIC(14,2) NOT NULL CHECK (cost_price > 0),
  selling_price NUMERIC(14,2) NOT NULL CHECK (selling_price > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS customers (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(30),
  email VARCHAR(150)
);
CREATE TABLE IF NOT EXISTS sales (
  id BIGSERIAL PRIMARY KEY,
  receipt_no VARCHAR(40) UNIQUE NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(id),
  customer_id BIGINT REFERENCES customers(id),
  subtotal NUMERIC(14,2) NOT NULL,
  discount NUMERIC(14,2) NOT NULL DEFAULT 0,
  total NUMERIC(14,2) NOT NULL,
  payment_method VARCHAR(30) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sale_items (
  id BIGSERIAL PRIMARY KEY,
  sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14,2) NOT NULL,
  unit_cost NUMERIC(14,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id BIGSERIAL PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES products(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  quantity_change INTEGER NOT NULL,
  reason VARCHAR(40) NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  action VARCHAR(80) NOT NULL,
  detail VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS company_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name VARCHAR(160) NOT NULL DEFAULT 'Bidzy Computers Limited',
  owner_name VARCHAR(120) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT E'15, Oremeta Street, Computer Village, Ikeja, Lagos.\n8, Ebinpeju Street, Obanikoro Estate, Obanikoro, Lagos.',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  email VARCHAR(150) NOT NULL DEFAULT '',
  receipt_footer VARCHAR(255) NOT NULL DEFAULT 'Thank you for your patronage.',
  low_stock_email BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO company_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);

CREATE OR REPLACE FUNCTION complete_sale(
  p_user_id BIGINT,
  p_customer_id BIGINT,
  p_discount NUMERIC,
  p_payment VARCHAR,
  p_items JSONB
) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  line JSONB;
  product_row products%ROWTYPE;
  calculated_subtotal NUMERIC(14,2) := 0;
  new_sale sales%ROWTYPE;
  generated_receipt VARCHAR(40);
BEGIN
  IF jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'A sale needs at least one item'; END IF;
  FOR line IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO product_row FROM products WHERE id=(line->>'product_id')::BIGINT AND active=TRUE FOR UPDATE;
    IF NOT FOUND OR product_row.stock < (line->>'quantity')::INTEGER THEN
      RAISE EXCEPTION 'Insufficient stock for product %', line->>'product_id';
    END IF;
    calculated_subtotal := calculated_subtotal + product_row.selling_price * (line->>'quantity')::INTEGER;
  END LOOP;
  IF p_discount < 0 OR p_discount > calculated_subtotal THEN RAISE EXCEPTION 'Discount cannot exceed subtotal'; END IF;
  generated_receipt := 'BDZ-' || TO_CHAR(clock_timestamp(),'YYYYMMDDHH24MISSMS');
  INSERT INTO sales(receipt_no,user_id,customer_id,subtotal,discount,total,payment_method)
  VALUES(generated_receipt,p_user_id,p_customer_id,calculated_subtotal,p_discount,calculated_subtotal-p_discount,p_payment)
  RETURNING * INTO new_sale;
  FOR line IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO product_row FROM products WHERE id=(line->>'product_id')::BIGINT FOR UPDATE;
    UPDATE products SET stock=stock-(line->>'quantity')::INTEGER WHERE id=product_row.id;
    INSERT INTO sale_items(sale_id,product_id,quantity,unit_price,unit_cost)
    VALUES(new_sale.id,product_row.id,(line->>'quantity')::INTEGER,product_row.selling_price,product_row.cost_price);
  END LOOP;
  INSERT INTO audit_logs(user_id,action,detail) VALUES(p_user_id,'sale_completed',generated_receipt || ' total ' || (calculated_subtotal-p_discount));
  RETURN jsonb_build_object('id',new_sale.id,'receipt_no',new_sale.receipt_no,'total',new_sale.total,'created_at',new_sale.created_at);
END;
$$;
