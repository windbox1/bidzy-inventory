"""Inventory permissions, branch identity, stock pulling and fresh-start regressions."""
import io
import json
import os
from decimal import Decimal
import unittest
from unittest.mock import patch
import test_login


class InventoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        test_login.LoginTests.setUpClass.__func__(cls)

    @classmethod
    def tearDownClass(cls):
        test_login.LoginTests.tearDownClass.__func__(cls)

    def setUp(self):
        a=self.api
        with a.SessionLocal() as db:
            for model in (a.SaleItem,a.Sale,a.StockAdjustment,a.Debt,a.Customer,a.Product,a.SyncOutbox,a.AuditLog,a.SyncControl):db.execute(model.__table__.delete())
            db.commit()
        a.cloud_admin_tokens.clear()

    def fixture(self,db):
        a=self.api
        owner=db.scalar(a.select(a.User).where(a.User.role=='admin'))
        branches=db.scalars(a.select(a.Branch).order_by(a.Branch.id)).all()
        return owner,branches

    def test_ceo_cloud_identity_survives_app_restart_in_signed_session(self):
        a=self.api
        from fastapi.security import HTTPAuthorizationCredentials
        with a.SessionLocal() as db:
            owner,_=self.fixture(db)
            a.cloud_admin_tokens[owner.id]='verified-cloud-identity'
            session=a.token(owner)
            a.cloud_admin_tokens.clear()
            recovered=a.current_user(HTTPAuthorizationCredentials(scheme='Bearer',credentials=session),db)
            self.assertEqual(recovered.id,owner.id)
            self.assertEqual(a.cloud_admin_tokens[owner.id],'verified-cloud-identity')

    def test_manager_sets_selling_price_and_ceo_alone_sets_cost(self):
        a=self.api
        with a.SessionLocal() as db:
            owner,branches=self.fixture(db)
            manager=a.User(id=999,name='Manager',email='manager@test',password_hash='',role='manager',branch_id=branches[0].id)
            product=a.Product(name='Pen',sku='PEN',category='Stationery',branch_id=branches[0].id,stock=10,reorder_level=1,cost_price=20,selling_price=25)
            db.add(product);db.commit()
            a.price_product(product.id,a.ProductPriceIn(selling_price=30),manager,db)
            self.assertEqual(product.cost_price,Decimal('20'))
            self.assertEqual(product.stock,10)
            event=db.scalar(a.select(a.SyncOutbox))
            self.assertEqual(event.event_type,'product.priced')
            self.assertNotIn('cost_price',json.loads(event.payload))
            with self.assertRaises(a.HTTPException) as caught:a.price_product(product.id,a.ProductPriceIn(cost_price=1,selling_price=30),manager,db)
            self.assertEqual(caught.exception.status_code,403)
            manager.branch_id=branches[1].id
            with self.assertRaises(a.HTTPException):a.price_product(product.id,a.ProductPriceIn(selling_price=30),manager,db)
            a.price_product(product.id,a.ProductPriceIn(cost_price=22,selling_price=28),owner,db)
            self.assertEqual(product.cost_price,Decimal('22'))
            self.assertEqual(product.selling_price,Decimal('28'))

    def test_reset_clears_business_once_and_preserves_access(self):
        a=self.api
        with a.SessionLocal() as db:
            owner,branches=self.fixture(db)
            product=a.Product(name='Old pen',sku='OLD',category='Stationery',branch_id=branches[0].id,stock=10,reorder_level=1,cost_price=20,selling_price=25)
            db.add(product);a.queue_sync(db,'product.created','1',branches[0].id,owner.id,{'sku':'OLD'});db.commit()
            self.assertTrue(a.apply_business_reset(db,1))
            self.assertEqual(db.scalar(a.select(a.func.count(a.Product.id))),0)
            self.assertEqual(db.scalar(a.select(a.func.count(a.SyncOutbox.id))),0)
            self.assertIsNotNone(db.get(a.User,owner.id))
            self.assertEqual(db.scalar(a.select(a.func.count(a.Branch.id))),len(branches))
            db.add(a.Product(name='New pen',sku='NEW',category='Stationery',branch_id=branches[0].id,stock=2,reorder_level=1,cost_price=20,selling_price=25));db.commit()
            self.assertFalse(a.apply_business_reset(db,1))
            self.assertEqual(db.scalar(a.select(a.func.count(a.Product.id))),1)
            self.assertTrue(list((a.DATA_DIR/'reset-backups').glob('*.db')))

    def test_admin_downloads_all_branches_and_updates_existing_stock(self):
        a=self.api
        with a.SessionLocal() as db:
            owner,branches=self.fixture(db)
            db.add(a.Product(name='Pen',sku='PEN',category='Stationery',branch_id=branches[0].id,stock=99,reorder_level=1,cost_price=20,selling_price=25));db.commit()
            a.cloud_admin_tokens[owner.id]='test-cloud-token'
            products=[{'name':'Pen','sku':'PEN','branch':branches[0].name,'stock':7,'cost_price':20,'selling_price':25}, {'name':'Pen','sku':'PEN','branch':branches[1].name,'stock':4,'cost_price':20,'selling_price':26}]
            def response(req,**kwargs):
                if req.full_url.endswith('/api/device/register'):result={'status':'approved','branch':branches[0].name,'generation':0}
                elif req.full_url.endswith('/api/ceo/inventory'):
                    self.assertEqual(req.get_header('X-owner-token'),'test-cloud-token');result={'products':products}
                elif req.full_url.endswith('/api/sync/accounts'):result={'accounts':[]}
                else:raise AssertionError(req.full_url)
                return io.BytesIO(json.dumps(result).encode())
            with patch.dict(os.environ,{'CLOUD_SYNC_URL':'https://test.invalid','DEVICE_CREDENTIAL':'device-test'}),patch.object(a.urllib.request,'urlopen',side_effect=response):a.run_sync(owner,db)
            stored=db.scalars(a.select(a.Product).order_by(a.Product.branch_id)).all()
            self.assertEqual([p.stock for p in stored],[7,4])
            self.assertEqual(len(stored),2)

    def test_migrates_legacy_global_sku_uniqueness_preserving_rows(self):
        a=self.api
        from sqlalchemy.schema import CreateTable
        legacy=a.create_engine('sqlite:///'+(a.DATA_DIR/'legacy.db').as_posix())
        try:
            a.Branch.__table__.create(legacy)
            ddl=str(CreateTable(a.Product.__table__).compile(legacy)).replace('CONSTRAINT uq_product_branch_sku UNIQUE (branch_id, sku)','UNIQUE (sku)')
            with legacy.begin() as connection:
                connection.exec_driver_sql(ddl)
                connection.exec_driver_sql("INSERT INTO branches(id,name,address,active) VALUES(1,'A','A',1),(2,'B','B',1)")
                connection.exec_driver_sql("INSERT INTO products(id,name,sku,category,branch_id,stock,reorder_level,cost_price,selling_price,active) VALUES(1,'Pen','PEN','Stationery',1,7,1,20,25,1)")
            with patch.object(a,'engine',legacy):a.migrate_branch_skus()
            with legacy.begin() as connection:
                self.assertEqual(connection.exec_driver_sql('SELECT stock FROM products WHERE id=1').scalar(),7)
                connection.exec_driver_sql("INSERT INTO products(id,name,sku,category,branch_id,stock,reorder_level,cost_price,selling_price,active) VALUES(2,'Pen','PEN','Stationery',2,4,1,20,25,1)")
                self.assertEqual(connection.exec_driver_sql('SELECT COUNT(*) FROM products').scalar(),2)
                self.assertEqual(connection.exec_driver_sql('PRAGMA foreign_key_check').all(),[])
        finally:legacy.dispose()

    def test_manager_can_create_item_with_sell_price_without_purchase_cost(self):
        a=self.api
        with a.SessionLocal() as db:
            owner,branches=self.fixture(db)
            manager=a.User(id=999,name='Manager',email='manager@test',password_hash='',role='manager',branch_id=branches[0].id)
            result=a.create_product(a.ProductIn(name='Pen',sku='PEN',category='Stationery',stock=10,selling_price=25),manager,db)
            self.assertEqual(result['selling_price'],25)
            self.assertEqual(result['cost_price'],0)
            with self.assertRaises(a.HTTPException):a.create_product(a.ProductIn(name='Pen',sku='PEN2',category='Stationery',stock=10,selling_price=25,cost_price=20),manager,db)


if __name__=='__main__':unittest.main()
