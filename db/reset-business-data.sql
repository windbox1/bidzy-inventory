-- Keep owner/staff accounts, branches, sessions, and approved device registrations.
-- Deploy generation-aware synchronization before running this reset.
UPDATE sync_control SET generation=generation+1 WHERE id=1;
DELETE FROM cloud_stock_movements;
DELETE FROM cloud_sales;
DELETE FROM cloud_debts;
DELETE FROM cloud_products;
DELETE FROM sync_events;
