import json
import os
import hashlib
import sqlite3
import struct
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from uuid import uuid4
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal

import bcrypt
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile, status
from fastapi.background import BackgroundTasks
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from jose import JWTError, jwt
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, create_engine, func, inspect, select, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker

PROJECT_DIR=Path(getattr(sys,"_MEIPASS",Path(__file__).resolve().parent.parent))
DATA_DIR=Path(os.getenv("BIDZY_DATA_DIR",Path(__file__).resolve().parent.parent));DATA_DIR.mkdir(parents=True,exist_ok=True)
default_database_url="sqlite:////tmp/bidzy-demo.db" if os.getenv("VERCEL") else f"sqlite:///{(DATA_DIR/'novastock.db').as_posix()}"
DATABASE_URL=os.getenv("DATABASE_URL",default_database_url).replace("postgres://","postgresql+psycopg://",1)
SECRET=os.getenv("JWT_SECRET","local-development-secret-change-me")
APP_VERSION=os.getenv("BIDZY_APP_VERSION","2.5.8")
UPLOAD_DIR=Path("/tmp/bidzy-uploads") if os.getenv("VERCEL") else DATA_DIR/"uploads"
UPLOAD_DIR.mkdir(parents=True,exist_ok=True)
engine=create_engine(DATABASE_URL,connect_args={"check_same_thread":False} if DATABASE_URL.startswith("sqlite") else {},pool_pre_ping=True)
SessionLocal=sessionmaker(bind=engine,expire_on_commit=False)
class Passwords:
    @staticmethod
    def hash(value:str)->str:
        return bcrypt.hashpw(value.encode("utf-8"),bcrypt.gensalt()).decode("utf-8")

    @staticmethod
    def verify(value:str,hashed:str)->bool:
        try:
            return bcrypt.checkpw(value.encode("utf-8"),hashed.encode("utf-8"))
        except (ValueError,TypeError):
            return False

pwd=Passwords()
bearer=HTTPBearer()
cloud_admin_tokens:dict[int,str]={}

class Base(DeclarativeBase): pass
class Branch(Base):
    __tablename__="branches"
    id:Mapped[int]=mapped_column(primary_key=True)
    name:Mapped[str]=mapped_column(String(120),unique=True)
    address:Mapped[str]=mapped_column(String(255))
    active:Mapped[bool]=mapped_column(Boolean,default=True)
class User(Base):
    __tablename__="users"
    id:Mapped[int]=mapped_column(primary_key=True)
    name:Mapped[str]=mapped_column(String(100))
    email:Mapped[str]=mapped_column(String(150),unique=True,index=True)
    password_hash:Mapped[str]=mapped_column(String(255))
    role:Mapped[str]=mapped_column(String(20),default="sales")
    branch_id:Mapped[int|None]=mapped_column(ForeignKey("branches.id"),nullable=True,index=True)
    photo_url:Mapped[str|None]=mapped_column(String(255),nullable=True)
    active:Mapped[bool]=mapped_column(Boolean,default=True)
    must_change_password:Mapped[bool]=mapped_column(Boolean,default=True)
    created_at:Mapped[datetime]=mapped_column(DateTime,default=datetime.utcnow)
    deleted_at:Mapped[datetime|None]=mapped_column(DateTime,nullable=True)
class Product(Base):
    __tablename__="products"
    __table_args__=(UniqueConstraint("branch_id","sku",name="uq_product_branch_sku"),)
    id:Mapped[int]=mapped_column(primary_key=True)
    name:Mapped[str]=mapped_column(String(160),index=True)
    sku:Mapped[str]=mapped_column(String(80),index=True)
    category:Mapped[str]=mapped_column(String(80))
    branch_id:Mapped[int|None]=mapped_column(ForeignKey("branches.id"),nullable=True,index=True)
    stock:Mapped[int]=mapped_column(Integer,default=0)
    reorder_level:Mapped[int]=mapped_column(Integer,default=5)
    cost_price:Mapped[Decimal]=mapped_column(Numeric(14,2))
    selling_price:Mapped[Decimal]=mapped_column(Numeric(14,2))
    active:Mapped[bool]=mapped_column(Boolean,default=True)
class Customer(Base):
    __tablename__="customers"
    id:Mapped[int]=mapped_column(primary_key=True)
    name:Mapped[str]=mapped_column(String(120),index=True)
    phone:Mapped[str|None]=mapped_column(String(30),nullable=True)
    email:Mapped[str|None]=mapped_column(String(150),nullable=True)
class Sale(Base):
    __tablename__="sales"
    id:Mapped[int]=mapped_column(primary_key=True)
    receipt_no:Mapped[str]=mapped_column(String(40),unique=True,index=True)
    user_id:Mapped[int]=mapped_column(ForeignKey("users.id"))
    customer_id:Mapped[int|None]=mapped_column(ForeignKey("customers.id"),nullable=True)
    branch_id:Mapped[int|None]=mapped_column(ForeignKey("branches.id"),nullable=True,index=True)
    subtotal:Mapped[Decimal]=mapped_column(Numeric(14,2))
    discount:Mapped[Decimal]=mapped_column(Numeric(14,2),default=0)
    total:Mapped[Decimal]=mapped_column(Numeric(14,2))
    payment_method:Mapped[str]=mapped_column(String(30),default="cash")
    created_at:Mapped[datetime]=mapped_column(DateTime,default=datetime.utcnow,index=True)
    items:Mapped[list["SaleItem"]]=relationship(cascade="all, delete-orphan")
class SaleItem(Base):
    __tablename__="sale_items"
    id:Mapped[int]=mapped_column(primary_key=True)
    sale_id:Mapped[int]=mapped_column(ForeignKey("sales.id"))
    product_id:Mapped[int]=mapped_column(ForeignKey("products.id"))
    quantity:Mapped[int]=mapped_column(Integer)
    unit_price:Mapped[Decimal]=mapped_column(Numeric(14,2))
    unit_cost:Mapped[Decimal]=mapped_column(Numeric(14,2))
class StockAdjustment(Base):
    __tablename__="stock_adjustments"
    id:Mapped[int]=mapped_column(primary_key=True)
    product_id:Mapped[int]=mapped_column(ForeignKey("products.id"))
    user_id:Mapped[int]=mapped_column(ForeignKey("users.id"))
    quantity_change:Mapped[int]=mapped_column(Integer)
    reason:Mapped[str]=mapped_column(String(40))
    note:Mapped[str]=mapped_column(String(255),default="")
    photo_url:Mapped[str|None]=mapped_column(String(255),nullable=True)
    created_at:Mapped[datetime]=mapped_column(DateTime,default=datetime.utcnow)
class Debt(Base):
    __tablename__="debts"
    id:Mapped[int]=mapped_column(primary_key=True)
    debtor_name:Mapped[str]=mapped_column(String(140),index=True)
    phone:Mapped[str]=mapped_column(String(30),default="")
    amount:Mapped[Decimal]=mapped_column(Numeric(14,2))
    branch_id:Mapped[int|None]=mapped_column(ForeignKey("branches.id"),nullable=True,index=True)
    created_by:Mapped[int]=mapped_column(ForeignKey("users.id"))
    note:Mapped[str]=mapped_column(String(255),default="")
    debt_date:Mapped[datetime]=mapped_column(DateTime,default=datetime.utcnow,index=True)
    paid_at:Mapped[datetime|None]=mapped_column(DateTime,nullable=True,index=True)
    paid_by:Mapped[int|None]=mapped_column(ForeignKey("users.id"),nullable=True)
class AuditLog(Base):
    __tablename__="audit_logs"
    id:Mapped[int]=mapped_column(primary_key=True)
    user_id:Mapped[int]=mapped_column(ForeignKey("users.id"))
    action:Mapped[str]=mapped_column(String(80))
    detail:Mapped[str]=mapped_column(String(255))
    created_at:Mapped[datetime]=mapped_column(DateTime,default=datetime.utcnow,index=True)
class SyncOutbox(Base):
    __tablename__="sync_outbox"
    id:Mapped[str]=mapped_column(String(36),primary_key=True,default=lambda:str(uuid4()))
    event_type:Mapped[str]=mapped_column(String(60),index=True)
    entity_id:Mapped[str]=mapped_column(String(80),index=True)
    branch_id:Mapped[int|None]=mapped_column(ForeignKey("branches.id"),nullable=True,index=True)
    user_id:Mapped[int]=mapped_column(ForeignKey("users.id"),index=True)
    payload:Mapped[str]=mapped_column(Text)
    status:Mapped[str]=mapped_column(String(20),default="pending",index=True)
    attempts:Mapped[int]=mapped_column(Integer,default=0)
    last_error:Mapped[str]=mapped_column(String(255),default="")
    created_at:Mapped[datetime]=mapped_column(DateTime,default=datetime.utcnow,index=True)
    synced_at:Mapped[datetime|None]=mapped_column(DateTime,nullable=True)
class SyncControl(Base):
    __tablename__="sync_control"
    id:Mapped[int]=mapped_column(primary_key=True,default=1)
    generation:Mapped[int]=mapped_column(Integer,default=0)

class CompanySettings(Base):
    __tablename__="company_settings"
    id:Mapped[int]=mapped_column(primary_key=True,default=1)
    company_name:Mapped[str]=mapped_column(String(160),default="Bidzy Computers Limited")
    owner_name:Mapped[str]=mapped_column(String(120),default="")
    address:Mapped[str]=mapped_column(String(255),default="15, Oremeta Street, Computer Village, Ikeja, Lagos.\n8, Ebinpeju Street, Obanikoro Estate, Obanikoro, Lagos.")
    phone:Mapped[str]=mapped_column(String(40),default="")
    email:Mapped[str]=mapped_column(String(150),default="")
    receipt_footer:Mapped[str]=mapped_column(String(255),default="Thank you for your purchase.")
    low_stock_email:Mapped[bool]=mapped_column(Boolean,default=True)

def migrate_branch_skus():
    if not DATABASE_URL.startswith("sqlite") or "products" not in inspect(engine).get_table_names():return
    unique=inspect(engine).get_unique_constraints("products")
    if not any(item["column_names"]==["sku"] for item in unique):return
    from sqlalchemy.schema import CreateTable
    with engine.connect() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF");connection.commit()
        transaction=connection.begin()
        try:
            ddl=str(CreateTable(Product.__table__).compile(engine)).replace("CREATE TABLE products", "CREATE TABLE products_branch_migration",1)
            connection.exec_driver_sql(ddl)
            columns=",".join(column.name for column in Product.__table__.columns)
            connection.exec_driver_sql(f"INSERT INTO products_branch_migration ({columns}) SELECT {columns} FROM products")
            connection.exec_driver_sql("DROP TABLE products")
            connection.exec_driver_sql("ALTER TABLE products_branch_migration RENAME TO products")
            for index in Product.__table__.indexes:index.create(connection)
            transaction.commit()
        except Exception:
            transaction.rollback();raise
        finally:connection.exec_driver_sql("PRAGMA foreign_keys=ON")

migrate_branch_skus()
Base.metadata.create_all(engine)
for table_name in ("users","products","sales"):
    if table_name in inspect(engine).get_table_names() and "branch_id" not in {c["name"] for c in inspect(engine).get_columns(table_name)}:
        with engine.begin() as connection:
            connection.execute(text(f"ALTER TABLE {table_name} ADD COLUMN branch_id INTEGER REFERENCES branches(id)"))
for table_name in ("users","stock_adjustments"):
    if table_name in inspect(engine).get_table_names() and "photo_url" not in {c["name"] for c in inspect(engine).get_columns(table_name)}:
        with engine.begin() as connection:
            connection.execute(text(f"ALTER TABLE {table_name} ADD COLUMN photo_url VARCHAR(255)"))
with SessionLocal() as db:
    first_branch_id=db.scalar(select(Branch.id).order_by(Branch.id))
if first_branch_id:
    with engine.begin() as connection:
        connection.execute(text("UPDATE products SET branch_id=:branch_id WHERE branch_id IS NULL"),{"branch_id":first_branch_id})
        connection.execute(text("UPDATE sales SET branch_id=:branch_id WHERE branch_id IS NULL"),{"branch_id":first_branch_id})
        connection.execute(text("UPDATE users SET branch_id=:branch_id WHERE branch_id IS NULL AND role!='admin'"),{"branch_id":first_branch_id})
if "users" in inspect(engine).get_table_names() and "deleted_at" not in {c["name"] for c in inspect(engine).get_columns("users")}:
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE users ADD COLUMN deleted_at DATETIME"))
if "company_settings" in inspect(engine).get_table_names() and "owner_name" not in {c["name"] for c in inspect(engine).get_columns("company_settings")}:
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE company_settings ADD COLUMN owner_name VARCHAR(120) DEFAULT ''"))
with SessionLocal() as db:
    default_branches=(
        ("ItemDA","ItemDA Branch"),
        ("Obanikoro","8, Ebinpeju Street, Obanikoro Estate, Obanikoro, Lagos."),
        ("Computer Village, Ikeja","15, Oremeta Street, Computer Village, Ikeja, Lagos."),
    )
    existing_branch_names=set(db.scalars(select(Branch.name)).all())
    for branch_name,branch_address in default_branches:
        if branch_name not in existing_branch_names:
            db.add(Branch(name=branch_name,address=branch_address))
    db.commit()
    if not db.scalar(select(User).where(User.email==os.getenv("ADMIN_EMAIL","admin@bidzy.com.ng"))):
        initial_admin_password=os.getenv("ADMIN_PASSWORD")
        if not initial_admin_password: raise RuntimeError("Set ADMIN_PASSWORD before initializing a new database")
        db.add(User(name="Company Owner",email=os.getenv("ADMIN_EMAIL","admin@bidzy.com.ng"),password_hash=pwd.hash(initial_admin_password),role="admin",must_change_password=True))
        db.commit()
    if os.getenv("SEED_SAMPLE_DATA")=="1" and not db.scalar(select(func.count(Product.id))):
        db.add_all([
            Product(name="MacBook Air M3 13-inch",sku="LAP-APL-M3-256",category="Laptops",stock=8,reorder_level=4,cost_price=1620000,selling_price=1850000),
            Product(name="HP EliteBook 840 G10",sku="LAP-HP-840G10",category="Laptops",stock=4,reorder_level=5,cost_price=990000,selling_price=1125000),
            Product(name="Samsung Galaxy A55 5G",sku="PHN-SAM-A55",category="Phones",stock=14,reorder_level=5,cost_price=570000,selling_price=635000),
            Product(name="Logitech MX Master 3S",sku="ACC-LOG-MX3S",category="Accessories",stock=6,reorder_level=5,cost_price=129000,selling_price=165000),
            Product(name="Oraimo PowerBox 500",sku="GAD-ORA-PB500",category="Gadgets",stock=3,reorder_level=5,cost_price=44000,selling_price=58500),
            Product(name="Kingston 16GB DDR4 RAM",sku="PRT-KNG-16D4",category="Computer Parts",stock=22,reorder_level=8,cost_price=48000,selling_price=62000),
        ])
        db.commit()

app=FastAPI(title="Bidzy API",version="1.0.0")
app.mount("/uploads",StaticFiles(directory=str(UPLOAD_DIR)),name="uploads")
app.add_middleware(CORSMiddleware,allow_origins=["http://localhost:5173"],allow_credentials=True,allow_methods=["*"],allow_headers=["*"])
def get_db():
    db=SessionLocal()
    try: yield db
    finally: db.close()
def token(user:User): return jwt.encode({"sub":str(user.id),"role":user.role,"branch_id":user.branch_id,"cloud_token":cloud_admin_tokens.get(user.id,"") if user.role=="admin" else "","exp":datetime.now(timezone.utc)+timedelta(hours=8)},SECRET,algorithm="HS256")
def current_user(c:HTTPAuthorizationCredentials=Depends(bearer),db:Session=Depends(get_db)):
    try:
        claims=jwt.decode(c.credentials,SECRET,algorithms=["HS256"]);uid=int(claims["sub"])
    except (JWTError,KeyError,ValueError): raise HTTPException(status_code=401,detail="Invalid or expired session")
    user=db.get(User,uid)
    if not user or not user.active: raise HTTPException(status_code=401,detail="Account is unavailable")
    if user.role=="admin" and claims.get("cloud_token"):cloud_admin_tokens[user.id]=str(claims["cloud_token"])
    return user
def admin(user:User=Depends(current_user)):
    if user.role!="admin": raise HTTPException(status_code=403,detail="Administrator access required")
    return user
def manager_or_admin(user:User=Depends(current_user)):
    if user.role not in ("admin","manager"): raise HTTPException(status_code=403,detail="Branch Manager or Administrator access required")
    return user
def sales_or_admin(user:User=Depends(current_user)):
    if user.role not in ("admin","sales"): raise HTTPException(status_code=403,detail="This account has view-only access")
    return user
async def save_image(upload:UploadFile,prefix:str)->str:
    if upload.content_type not in ("image/jpeg","image/png","image/webp"): raise HTTPException(status_code=400,detail="Use a JPG, PNG, or WebP image")
    data=await upload.read()
    if len(data)>5*1024*1024: raise HTTPException(status_code=400,detail="Image must not exceed 5 MB")
    suffix={"image/jpeg":".jpg","image/png":".png","image/webp":".webp"}[upload.content_type]
    filename=f"{prefix}-{uuid4().hex}{suffix}";(UPLOAD_DIR/filename).write_bytes(data);return f"/uploads/{filename}"
def audit(db:Session,user_id:int,action:str,detail:str): db.add(AuditLog(user_id=user_id,action=action,detail=detail))
def queue_sync(db:Session,event_type:str,entity_id:str,branch_id:int|None,user_id:int,payload:dict):
    db.add(SyncOutbox(event_type=event_type,entity_id=entity_id,branch_id=branch_id,user_id=user_id,payload=json.dumps(payload,default=str,separators=(",",":"))))

def queue_user_sync(db:Session,user:User,actor_id:int):
    branch=db.get(Branch,user.branch_id) if user.branch_id else None
    queue_sync(db,"user.upserted",user.email,user.branch_id,actor_id,{"login":user.email,"name":user.name,"password_hash":user.password_hash,"role":user.role,"branch":branch.name if branch else "Unassigned","active":bool(user.active and user.deleted_at is None),"must_change_password":user.must_change_password})

def device_identity():
    return {"device_id":os.getenv("DEVICE_ID","LOCAL-DEVICE"),"device_credential":os.getenv("DEVICE_CREDENTIAL",""),"activation_code":os.getenv("DEVICE_ACTIVATION_CODE",""),"device_name":os.getenv("COMPUTERNAME","Bidzy laptop"),"architecture":"x86" if struct.calcsize("P")==4 else "x64","app_version":APP_VERSION}

def device_headers(device:dict,api_key:str=""):
    return {"X-Sync-Key":api_key,"X-Device-Credential":device.get("device_credential",""),"X-Device-Id":device["device_id"],"X-Device-Name":device["device_name"],"X-Architecture":device["architecture"],"X-App-Version":APP_VERSION,"User-Agent":f"BidzyInventory/{APP_VERSION}"}

def register_login_device():
    cloud_url=os.getenv("CLOUD_SYNC_URL","").rstrip("/");api_key=os.getenv("SYNC_API_KEY","")
    if not cloud_url or not (api_key or os.getenv("DEVICE_CREDENTIAL")):return None
    device=device_identity();headers=device_headers(device,api_key)
    registration=urllib.request.Request(f"{cloud_url}/api/device/register",data=json.dumps({**device,"branch":""}).encode(),headers={**headers,"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(registration,timeout=12) as response:status_result=json.loads(response.read().decode())
    except (urllib.error.URLError,TimeoutError,ValueError,OSError) as exc:
        raise cloud_login_error(exc) from exc
    os.environ["DEVICE_APPROVAL_STATUS"]=str(status_result.get("status","unknown"))
    if status_result.get("status")!="approved":raise HTTPException(status_code=403,detail="This laptop has been disabled by the CEO" if status_result.get("status")=="disabled" else f"This laptop is awaiting CEO approval. Activation code: {device.get('activation_code','')}")
    return cloud_url,headers


def fetch_cloud_account(login:str):
    connection=register_login_device()
    if not connection:return None
    cloud_url,headers=connection
    request_data=urllib.request.Request(f"{cloud_url}/api/sync/account?login={urllib.parse.quote(login)}",headers=headers)
    with urllib.request.urlopen(request_data,timeout=12) as response:return json.loads(response.read().decode()).get("account")


def authenticate_cloud_owner(login:str,password:str):
    connection=register_login_device()
    if not connection:return None
    cloud_url,headers=connection
    request_data=urllib.request.Request(f"{cloud_url}/api/sync/owner/authenticate",data=json.dumps({"login":login,"password":password}).encode(),headers={**headers,"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(request_data,timeout=12) as response:return json.loads(response.read().decode()).get("account")
    except urllib.error.HTTPError as exc:
        if exc.code==409:
            raise HTTPException(status_code=409,detail="The cloud administrator account has not been set up. The administrator must configure it before signing in on a new computer.") from exc
        raise


def change_cloud_owner_password(login:str,name:str,current_password:str,password_hash:str):
    cloud_url=os.getenv("CLOUD_SYNC_URL","").rstrip("/");api_key=os.getenv("SYNC_API_KEY","")
    if not cloud_url:raise HTTPException(status_code=400,detail="Cloud synchronization is not configured")
    device=device_identity();headers={**device_headers(device,api_key),"Content-Type":"application/json"}
    request_data=urllib.request.Request(f"{cloud_url}/api/sync/owner/change-password",data=json.dumps({"login":login,"name":name,"current_password":current_password,"password_hash":password_hash}).encode(),headers=headers,method="POST")
    try:
        with urllib.request.urlopen(request_data,timeout=15) as response:return json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        try:detail=json.loads(exc.read().decode()).get("detail","Cloud password update was rejected")
        except Exception:detail="Cloud password update was rejected"
        raise HTTPException(status_code=exc.code,detail=detail) from exc

def cloud_login_error(exc:Exception):
    if isinstance(exc,urllib.error.HTTPError):
        if exc.code==403:
            try:detail=json.loads(exc.read().decode()).get("detail")
            except (ValueError,OSError):detail=None
            return HTTPException(status_code=403,detail=detail or "This laptop is not approved for cloud access. Contact the CEO.")
        if exc.code==404:
            return HTTPException(status_code=409,detail="This account is not available for this laptop's branch yet. Ask the administrator to synchronize the staff account and check this laptop's branch assignment.")
        if exc.code==401:
            return HTTPException(status_code=503,detail="This laptop's cloud connection credentials were rejected. Contact the administrator to check device registration.")
    return HTTPException(status_code=503,detail="Cannot reach the cloud account service. Check this computer's internet connection and try again. First sign-in on a new computer requires an internet connection.")


def normalize_login(value:str):
    value=value.strip().lower()
    return value if '@' in value else value.replace(' ', '').replace('-', '').replace('(', '').replace(')', '')

def staff_phone(value:str):
    phone=normalize_login(value)
    digits=phone.removeprefix('+')
    if not digits.isascii() or not digits.isdigit() or not 7<=len(digits)<=15:
        raise HTTPException(status_code=422,detail="Enter a valid phone number (7–15 digits)")
    return phone

# Keep the existing unique login column for compatibility with accounts and backups.
class LoginIn(BaseModel): email:str; password:str
class ProfileIn(BaseModel): name:str=Field(min_length=2,max_length=100)
class BranchIn(BaseModel): name:str=Field(min_length=2,max_length=120); address:str=Field(min_length=4,max_length=255)
class UserIn(BaseModel): name:str; phone:str; temporary_password:str=Field(min_length=8); role:Literal["manager","sales"]="sales"; branch_id:int
class PasswordIn(BaseModel): current_password:str; new_password:str=Field(min_length=8)
class ProductIn(BaseModel): name:str; sku:str; category:str; branch_id:int|None=None; stock:int=Field(ge=0); reorder_level:int=Field(ge=0,default=5); cost_price:Decimal|None=None; selling_price:Decimal|None=None
class ProductPriceIn(BaseModel): cost_price:Decimal|None=Field(default=None,ge=0); selling_price:Decimal=Field(gt=0)
class SaleLine(BaseModel): product_id:int; quantity:int=Field(gt=0)
class SaleIn(BaseModel): customer_id:int|None=None; customer_name:str=Field(default="",max_length=120); discount:Decimal=Field(ge=0,default=0); payment_method:Literal["cash","transfer","card"]="cash"; items:list[SaleLine]=Field(min_length=1)
class AdjustmentIn(BaseModel): product_id:int; quantity_change:int; reason:Literal["received","damaged","returned","correction"]; note:str=""
class CustomerIn(BaseModel): name:str=Field(min_length=2); phone:str=""; email:str=""
class DebtIn(BaseModel): debtor_name:str=Field(min_length=2,max_length=140); phone:str=""; amount:Decimal=Field(gt=0); branch_id:int|None=None; note:str=Field(default="",max_length=255); debt_date:datetime
class SettingsIn(BaseModel): company_name:str=Field(min_length=2); owner_name:str=""; address:str=""; phone:str=""; email:str=""; receipt_footer:str="Thank you for your patronage."; low_stock_email:bool=True
class DeviceStatusIn(BaseModel): status:Literal["approved","disabled"]; branch:str|None=None

@app.get("/api/health")
def health(): return {"status":"ok","service":"Bidzy"}
@app.post("/api/auth/login")
def login(data:LoginIn,db:Session=Depends(get_db)):
    login_value=normalize_login(data.email)
    cloud_error=None
    user=db.scalar(select(User).where(func.lower(User.email)==login_value))
    if not user or user.role=="admin" or not pwd.verify(data.password,user.password_hash):
        try:
            owner=authenticate_cloud_owner(login_value,data.password)
            if owner:
                user=user if user and user.role=="admin" else db.scalar(select(User).where(User.role=="admin"))
                if not user:
                    user=User(name=str(owner.get("name","Company Owner")),email=login_value,password_hash=pwd.hash(data.password),role="admin",must_change_password=False);db.add(user)
                if user:
                    user.name=str(owner.get("name",user.name));user.email=login_value;user.password_hash=pwd.hash(data.password);user.active=True;user.deleted_at=None;user.must_change_password=False;db.commit();db.refresh(user)
                    if owner.get("cloud_token"):cloud_admin_tokens[user.id]=str(owner["cloud_token"])
        except HTTPException as exc:
            if exc.status_code==403:raise
            cloud_error=exc
        except urllib.error.HTTPError as exc:
            if exc.code!=401:cloud_error=cloud_login_error(exc)
        except (urllib.error.URLError,TimeoutError,ValueError,OSError) as exc:
            cloud_error=cloud_login_error(exc)
    if not user or user.role!="admin":
        try:
            remote=fetch_cloud_account(login_value)
            if remote:
                branch_name=str(remote.get("branch","Unassigned"));branch=db.scalar(select(Branch).where(func.lower(Branch.name)==branch_name.lower()))
                if not branch:branch=Branch(name=branch_name,address="");db.add(branch);db.flush()
                if not user:user=User(name=str(remote.get("name","Staff member")),email=login_value,password_hash=str(remote["password_hash"]),role=str(remote.get("role","sales")),branch_id=branch.id);db.add(user)
                user.name=str(remote.get("name",user.name));user.password_hash=str(remote["password_hash"]);user.role=str(remote.get("role",user.role));user.branch_id=branch.id;user.active=bool(remote.get("active"));user.must_change_password=bool(remote.get("must_change_password"));user.deleted_at=None if user.active else datetime.utcnow();db.commit();db.refresh(user)
                if not pwd.verify(data.password,user.password_hash):raise HTTPException(status_code=401,detail="Invalid phone number, email or password")
        except HTTPException:raise
        except urllib.error.HTTPError as exc:
            error=cloud_login_error(exc)
            if exc.code==403:raise error from exc
            if cloud_error is None or exc.code!=404:cloud_error=error
        except (urllib.error.URLError,TimeoutError,ValueError,OSError) as exc:
            cloud_error=cloud_login_error(exc)
    if not user or not pwd.verify(data.password,user.password_hash):
        if cloud_error:raise cloud_error
        raise HTTPException(status_code=401,detail="Invalid phone number, email or password")
    if not user.active or user.deleted_at is not None:raise HTTPException(status_code=403,detail="This staff account has been deactivated")
    audit(db,user.id,"login","Signed in");db.commit()
    branch=db.get(Branch,user.branch_id) if user.branch_id else None
    return {"access_token":token(user),"user":{"id":user.id,"name":user.name,"role":user.role,"branch_id":user.branch_id,"branch_name":branch.name if branch else "All branches","photo_url":user.photo_url,"must_change_password":user.must_change_password}}
@app.get("/api/auth/me")
def me(user:User=Depends(current_user),db:Session=Depends(get_db)):
    branch=db.get(Branch,user.branch_id) if user.branch_id else None
    return {"id":user.id,"name":user.name,"email":user.email,"role":user.role,"branch_id":user.branch_id,"branch_name":branch.name if branch else "All branches","photo_url":user.photo_url,"active":user.active,"must_change_password":user.must_change_password}
@app.patch("/api/auth/profile")
def update_profile(data:ProfileIn,user:User=Depends(current_user),db:Session=Depends(get_db)):
    previous=user.name
    user.name=data.name.strip()
    audit(db,user.id,"profile_updated",f"Display name changed from {previous} to {user.name}")
    db.commit()
    branch=db.get(Branch,user.branch_id) if user.branch_id else None
    return {"id":user.id,"name":user.name,"email":user.email,"role":user.role,"branch_id":user.branch_id,"branch_name":branch.name if branch else "All branches","photo_url":user.photo_url,"active":user.active,"must_change_password":user.must_change_password}
@app.post("/api/auth/photo")
async def upload_profile_photo(photo:UploadFile=File(...),user:User=Depends(current_user),db:Session=Depends(get_db)):
    user.photo_url=await save_image(photo,f"profile-{user.id}");audit(db,user.id,"profile_photo_updated","Profile picture updated");db.commit()
    return {"photo_url":user.photo_url}
@app.post("/api/auth/change-password")
def change_password(data:PasswordIn,user:User=Depends(current_user),db:Session=Depends(get_db)):
    if not pwd.verify(data.current_password,user.password_hash): raise HTTPException(status_code=400,detail="Current password is incorrect")
    new_hash=pwd.hash(data.new_password)
    if user.role=="admin":change_cloud_owner_password(user.email,user.name,data.current_password,new_hash)
    user.password_hash=new_hash;user.must_change_password=False
    if user.role!="admin":queue_user_sync(db,user,user.id)
    audit(db,user.id,"password_change","Password changed");db.commit()
    return {"ok":True}
@app.post("/api/users",status_code=201)
def create_user(data:UserIn,owner:User=Depends(admin),db:Session=Depends(get_db)):
    phone=staff_phone(data.phone)
    if db.scalar(select(User).where(User.email==phone)): raise HTTPException(status_code=409,detail="Phone number already exists")
    branch=db.get(Branch,data.branch_id)
    if not branch or not branch.active: raise HTTPException(status_code=400,detail="Select an active branch")
    user=User(name=data.name,email=phone,password_hash=pwd.hash(data.temporary_password),role=data.role,branch_id=data.branch_id,must_change_password=True)
    db.add(user);db.flush();queue_user_sync(db,user,owner.id);audit(db,owner.id,"staff_created",f"Created {data.role} account for {phone}");db.commit();db.refresh(user)
    return {"id":user.id,"name":user.name,"email":user.email,"role":user.role,"branch_id":user.branch_id,"branch_name":branch.name,"must_change_password":True}
@app.get("/api/users")
def list_users(_:User=Depends(admin),db:Session=Depends(get_db)):
    users=db.scalars(select(User).where(User.deleted_at.is_(None)).order_by(User.created_at.desc())).all()
    branches={b.id:b.name for b in db.scalars(select(Branch)).all()}
    return [{"id":u.id,"name":u.name,"email":u.email,"role":u.role,"branch_id":u.branch_id,"branch_name":branches.get(u.branch_id,"All branches"),"active":u.active,"must_change_password":u.must_change_password,"created_at":u.created_at} for u in users]
@app.get("/api/branches")
def list_branches(db:Session=Depends(get_db),_:User=Depends(current_user)):
    rows=db.scalars(select(Branch).where(Branch.active.is_(True)).order_by(Branch.name)).all()
    return [{"id":b.id,"name":b.name,"address":b.address} for b in rows]
@app.post("/api/branches",status_code=201)
def create_branch(data:BranchIn,owner:User=Depends(admin),db:Session=Depends(get_db)):
    name=data.name.strip()
    if db.scalar(select(Branch).where(func.lower(Branch.name)==name.lower())): raise HTTPException(status_code=409,detail="A branch with this name already exists")
    branch=Branch(name=name,address=data.address.strip());db.add(branch);audit(db,owner.id,"branch_created",name);db.commit();db.refresh(branch)
    return {"id":branch.id,"name":branch.name,"address":branch.address}
@app.put("/api/branches/{branch_id}")
def update_branch(branch_id:int,data:BranchIn,owner:User=Depends(admin),db:Session=Depends(get_db)):
    branch=db.get(Branch,branch_id)
    if not branch or not branch.active: raise HTTPException(status_code=404,detail="Branch not found")
    duplicate=db.scalar(select(Branch).where(func.lower(Branch.name)==data.name.strip().lower(),Branch.id!=branch_id))
    if duplicate: raise HTTPException(status_code=409,detail="A branch with this name already exists")
    branch.name=data.name.strip();branch.address=data.address.strip();audit(db,owner.id,"branch_updated",branch.name);db.commit()
    return {"id":branch.id,"name":branch.name,"address":branch.address}
@app.delete("/api/branches/{branch_id}")
def delete_branch(branch_id:int,owner:User=Depends(admin),db:Session=Depends(get_db)):
    branch=db.get(Branch,branch_id)
    if not branch or not branch.active: raise HTTPException(status_code=404,detail="Branch not found")
    assigned_users=db.scalar(select(func.count(User.id)).where(User.branch_id==branch_id,User.deleted_at.is_(None))) or 0
    active_products=db.scalar(select(func.count(Product.id)).where(Product.branch_id==branch_id,Product.active.is_(True))) or 0
    if assigned_users or active_products: raise HTTPException(status_code=409,detail="Move or remove this branch's active staff and products before deleting it")
    branch.active=False;audit(db,owner.id,"branch_archived",branch.name);db.commit();return {"ok":True}
@app.patch("/api/users/{user_id}/status")
def set_user_status(user_id:int,active:bool,owner:User=Depends(admin),db:Session=Depends(get_db)):
    user=db.get(User,user_id)
    if not user or user.id==owner.id: raise HTTPException(status_code=400,detail="This account cannot be changed")
    user.active=active;queue_user_sync(db,user,owner.id);audit(db,owner.id,"staff_status_changed",f"{user.email}: active={active}");db.commit()
    return {"ok":True,"active":user.active}
@app.delete("/api/users/{user_id}")
def delete_user(user_id:int,owner:User=Depends(admin),db:Session=Depends(get_db)):
    user=db.get(User,user_id)
    if not user or user.deleted_at is not None: raise HTTPException(status_code=404,detail="Staff account not found")
    if user.id==owner.id: raise HTTPException(status_code=400,detail="You cannot delete your own signed-in account")
    user.active=False
    user.deleted_at=datetime.utcnow()
    queue_user_sync(db,user,owner.id)
    audit(db,owner.id,"staff_archived",f"Archived {user.name} ({user.email}); historical sales retained")
    db.commit()
    return {"ok":True,"message":"Staff account deleted; historical sales and receipt attribution retained"}
@app.get("/api/products")
def list_products(q:str="",branch_id:int|None=None,db:Session=Depends(get_db),user:User=Depends(current_user)):
    stmt=select(Product).where(Product.active.is_(True))
    if user.role!="admin": stmt=stmt.where(Product.branch_id==user.branch_id)
    elif branch_id: stmt=stmt.where(Product.branch_id==branch_id)
    if q: stmt=stmt.where(Product.name.ilike(f"%{q}%"))
    rows=db.scalars(stmt.order_by(Product.name)).all()
    branches={b.id:b.name for b in db.scalars(select(Branch)).all()}
    return [{"id":p.id,"name":p.name,"sku":p.sku,"category":p.category,"branch_id":p.branch_id,"branch_name":branches.get(p.branch_id,"Unassigned"),"stock":p.stock,"reorder_level":p.reorder_level,"cost_price":p.cost_price,"selling_price":p.selling_price,"unit_value":p.selling_price,"total_value":p.selling_price*p.stock,"active":p.active} for p in rows]
@app.post("/api/products",status_code=201)
def create_product(data:ProductIn,owner:User=Depends(manager_or_admin),db:Session=Depends(get_db)):
    if db.scalar(select(Product).where(Product.sku==data.sku.upper(),Product.branch_id==(owner.branch_id if owner.role=="manager" else data.branch_id))): raise HTTPException(status_code=409,detail="SKU already exists")
    values=data.model_dump();values["sku"]=data.sku.upper();values["branch_id"]=owner.branch_id if owner.role=="manager" else data.branch_id
    if owner.role=="manager":
        if values["cost_price"] is not None:raise HTTPException(status_code=403,detail="Only the CEO can set purchase cost")
        values["cost_price"]=Decimal("0")
    if values["selling_price"] is None or values["selling_price"]<=0 or (owner.role=="admin" and values["cost_price"] is None): raise HTTPException(status_code=422,detail="CEO must enter a valid selling price")
    if not values["branch_id"] or not db.get(Branch,values["branch_id"]): raise HTTPException(status_code=400,detail="Select a valid branch")
    product=Product(**values);db.add(product);db.flush();branch=db.get(Branch,product.branch_id);queue_sync(db,"product.created",str(product.id),product.branch_id,owner.id,{"product_id":product.id,"name":product.name,"sku":product.sku,"category":product.category,"branch":branch.name if branch else "Unassigned","stock":product.stock,"reorder_level":product.reorder_level,"cost_price":product.cost_price,"selling_price":product.selling_price,"created_by":owner.name});audit(db,owner.id,"product_created",product.sku);db.commit();db.refresh(product)
    return {"id":product.id,"name":product.name,"sku":product.sku,"category":product.category,"branch_id":product.branch_id,"stock":product.stock,"reorder_level":product.reorder_level,"cost_price":product.cost_price,"selling_price":product.selling_price}
@app.patch("/api/products/{product_id}/price")
def price_product(product_id:int,data:ProductPriceIn,owner:User=Depends(manager_or_admin),db:Session=Depends(get_db)):
    product=db.get(Product,product_id)
    if not product or not product.active: raise HTTPException(status_code=404,detail="Product not found")
    if owner.role=="manager" and product.branch_id!=owner.branch_id:raise HTTPException(status_code=403,detail="You can price products only in your branch")
    if owner.role=="manager" and data.cost_price is not None:raise HTTPException(status_code=403,detail="Only the CEO can set purchase cost")
    if data.cost_price is not None:product.cost_price=data.cost_price
    product.selling_price=data.selling_price;branch=db.get(Branch,product.branch_id)
    payload={"sku":product.sku,"branch":branch.name,"selling_price":product.selling_price}
    if data.cost_price is not None:payload["cost_price"]=product.cost_price
    queue_sync(db,"product.priced",str(product.id),product.branch_id,owner.id,payload)
    audit(db,owner.id,"product_price_set",f"{product.sku}: {product.selling_price}");db.commit();return {"ok":True}
@app.put("/api/products/{product_id}")
def update_product(product_id:int,data:ProductIn,owner:User=Depends(admin),db:Session=Depends(get_db)):
    product=db.get(Product,product_id)
    if not product or (owner.role=="manager" and product.branch_id!=owner.branch_id): raise HTTPException(status_code=404,detail="Product not found")
    duplicate=db.scalar(select(Product).where(Product.sku==data.sku.upper(),Product.branch_id==data.branch_id,Product.id!=product_id))
    if duplicate: raise HTTPException(status_code=409,detail="SKU already exists")
    for key,value in data.model_dump().items():
        if key=="branch_id" and owner.role=="manager": continue
        setattr(product,key,data.sku.upper() if key=="sku" else value)
    audit(db,owner.id,"product_updated",product.sku);db.commit()
    return {"ok":True}
@app.delete("/api/products/{product_id}")
def delete_product(product_id:int,owner:User=Depends(admin),db:Session=Depends(get_db)):
    product=db.get(Product,product_id)
    if not product or not product.active or (owner.role=="manager" and product.branch_id!=owner.branch_id): raise HTTPException(status_code=404,detail="Product not found")
    product.active=False
    audit(db,owner.id,"product_archived",f"{product.name} ({product.sku})")
    db.commit()
    return {"ok":True,"message":"Product removed from active inventory"}
@app.post("/api/sales",status_code=201)
def create_sale(data:SaleIn,user:User=Depends(current_user),db:Session=Depends(get_db)):
    products_by_id={p.id:p for p in db.scalars(select(Product).where(Product.id.in_([x.product_id for x in data.items])).with_for_update())}
    subtotal=Decimal("0");lines=[]
    for item in data.items:
        product=products_by_id.get(item.product_id)
        if not product or product.stock<item.quantity: raise HTTPException(status_code=409,detail=f"Insufficient stock for product {item.product_id}")
        if product.selling_price<=0: raise HTTPException(status_code=409,detail=f"{product.name} is awaiting CEO pricing")
        if user.role!="admin" and product.branch_id!=user.branch_id: raise HTTPException(status_code=403,detail="Product belongs to another branch")
        subtotal+=product.selling_price*item.quantity;lines.append((product,item))
    branch_ids={product.branch_id for product,item in lines}
    if len(branch_ids)!=1: raise HTTPException(status_code=400,detail="A sale cannot contain products from different branches")
    if data.discount>subtotal: raise HTTPException(status_code=400,detail="Discount cannot exceed subtotal")
    sale_branch_id=next(iter(branch_ids));customer=None
    if data.customer_id:
        customer=db.get(Customer,data.customer_id)
        if not customer:raise HTTPException(status_code=400,detail="Selected customer was not found")
    elif data.customer_name.strip():
        customer_name=data.customer_name.strip()
        customer=db.scalar(select(Customer).where(func.lower(Customer.name)==customer_name.lower()).limit(1))
        if not customer:customer=Customer(name=customer_name);db.add(customer);db.flush()
    sale=Sale(receipt_no=f"INV-B{sale_branch_id}-{datetime.utcnow():%Y%m%d-%H%M%S%f}",user_id=user.id,customer_id=customer.id if customer else None,branch_id=sale_branch_id,subtotal=subtotal,discount=data.discount,total=subtotal-data.discount,payment_method=data.payment_method)
    db.add(sale);db.flush()
    for product,item in lines:
        product.stock-=item.quantity;db.add(SaleItem(sale_id=sale.id,product_id=product.id,quantity=item.quantity,unit_price=product.selling_price,unit_cost=product.cost_price))
    branch=db.get(Branch,sale.branch_id)
    queue_sync(db,"sale.completed",str(sale.id),sale.branch_id,user.id,{"sale_id":sale.id,"invoice_no":sale.receipt_no,"branch":branch.name if branch else "Unassigned","customer":customer.name if customer else "Walk-in customer","user":user.name,"role":user.role,"subtotal":sale.subtotal,"discount":sale.discount,"total":sale.total,"payment_method":sale.payment_method,"created_at":sale.created_at.isoformat(),"items":[{"product_id":product.id,"sku":product.sku,"name":product.name,"quantity":item.quantity,"unit_price":product.selling_price,"stock_after":product.stock} for product,item in lines]})
    audit(db,user.id,"sale_completed",f"{sale.receipt_no} total {sale.total}");db.commit();db.refresh(sale)
    return {"id":sale.id,"receipt_no":sale.receipt_no,"total":sale.total,"created_at":sale.created_at}
@app.get("/api/sales")
def list_sales(start_date:str|None=None,end_date:str|None=None,own:bool=False,db:Session=Depends(get_db),user:User=Depends(current_user)):
    stmt=select(Sale,User.name,User.role,Customer.name,Branch.name).join(User,Sale.user_id==User.id).outerjoin(Customer,Sale.customer_id==Customer.id).outerjoin(Branch,Sale.branch_id==Branch.id)
    if user.role=="manager": stmt=stmt.where(Sale.user_id==user.id if own else Sale.branch_id==user.branch_id)
    elif user.role=="sales": stmt=stmt.where(Sale.user_id==user.id)
    if start_date: stmt=stmt.where(func.date(Sale.created_at)>=start_date)
    if end_date: stmt=stmt.where(func.date(Sale.created_at)<=end_date)
    rows=db.execute(stmt.order_by(Sale.created_at.desc()).limit(500)).all()
    return [{"id":s.id,"receipt_no":s.receipt_no,"sales_rep":rep,"sales_role":"CEO / Administrator" if role=="admin" else "Branch Manager" if role=="manager" else "Sales Representative","branch":branch or "Unassigned","customer":customer or "Walk-in customer","subtotal":s.subtotal,"discount":s.discount,"total":s.total,"payment_method":s.payment_method,"created_at":s.created_at} for s,rep,role,customer,branch in rows]
@app.get("/api/sales/{sale_id}")
def sale_detail(sale_id:int,db:Session=Depends(get_db),user:User=Depends(current_user)):
    sale=db.get(Sale,sale_id)
    if not sale: raise HTTPException(status_code=404,detail="Sale not found")
    if user.role=="manager" and sale.branch_id!=user.branch_id: raise HTTPException(status_code=404,detail="Sale not found")
    if user.role=="sales" and sale.user_id!=user.id: raise HTTPException(status_code=404,detail="Sale not found")
    rows=db.execute(select(SaleItem,Product.name).join(Product,SaleItem.product_id==Product.id).where(SaleItem.sale_id==sale_id)).all()
    rep=db.get(User,sale.user_id);customer=db.get(Customer,sale.customer_id) if sale.customer_id else None
    return {"id":sale.id,"receipt_no":sale.receipt_no,"subtotal":sale.subtotal,"discount":sale.discount,"total":sale.total,"payment_method":sale.payment_method,"created_at":sale.created_at,"customer":customer.name if customer else "Walk-in customer","sales_rep":rep.name if rep else "Unknown","items":[{"name":name,"quantity":item.quantity,"unit_price":item.unit_price} for item,name in rows]}
@app.post("/api/stock-adjustments",status_code=201)
def adjust(data:AdjustmentIn,owner:User=Depends(current_user),db:Session=Depends(get_db)):
    product=db.scalar(select(Product).where(Product.id==data.product_id).with_for_update())
    if not product or (owner.role!="admin" and product.branch_id!=owner.branch_id) or product.stock+data.quantity_change<0: raise HTTPException(status_code=400,detail="Invalid stock adjustment")
    product.stock+=data.quantity_change;row=StockAdjustment(**data.model_dump(),user_id=owner.id);db.add(row);db.flush();branch=db.get(Branch,product.branch_id);queue_sync(db,"stock.adjusted",str(row.id),product.branch_id,owner.id,{"adjustment_id":row.id,"sku":product.sku,"name":product.name,"branch":branch.name if branch else "Unassigned","quantity_change":data.quantity_change,"stock_after":product.stock,"reason":data.reason,"user":owner.name,"created_at":row.created_at.isoformat()});audit(db,owner.id,"stock_adjusted",f"{product.sku}: {data.quantity_change:+d}");db.commit();return {"ok":True,"id":row.id,"new_stock":product.stock}
@app.post("/api/stock-adjustments/{adjustment_id}/photo")
async def upload_adjustment_photo(adjustment_id:int,photo:UploadFile=File(...),owner:User=Depends(current_user),db:Session=Depends(get_db)):
    row=db.get(StockAdjustment,adjustment_id)
    product=db.get(Product,row.product_id) if row else None
    if not row or not product or (owner.role!="admin" and product.branch_id!=owner.branch_id): raise HTTPException(status_code=404,detail="Stock adjustment not found")
    row.photo_url=await save_image(photo,f"adjustment-{adjustment_id}");audit(db,owner.id,"adjustment_photo_added",str(adjustment_id));db.commit();return {"photo_url":row.photo_url}
@app.get("/api/stock-adjustments")
def list_adjustments(user:User=Depends(current_user),db:Session=Depends(get_db)):
    stmt=select(StockAdjustment,Product.name,User.name).join(Product,StockAdjustment.product_id==Product.id).join(User,StockAdjustment.user_id==User.id)
    if user.role!="admin": stmt=stmt.where(Product.branch_id==user.branch_id)
    rows=db.execute(stmt.order_by(StockAdjustment.created_at.desc()).limit(200)).all()
    return [{"id":a.id,"product":product,"user":user,"quantity_change":a.quantity_change,"reason":a.reason,"note":a.note,"photo_url":a.photo_url,"created_at":a.created_at} for a,product,user in rows]
@app.get("/api/customers")
def list_customers(db:Session=Depends(get_db),_:User=Depends(current_user)):
    rows=db.scalars(select(Customer).order_by(Customer.name)).all()
    return [{"id":c.id,"name":c.name,"phone":c.phone or "","email":c.email or ""} for c in rows]
@app.get("/api/debts")
def list_debts(user:User=Depends(current_user),db:Session=Depends(get_db)):
    stmt=select(Debt,Branch.name,User.name).outerjoin(Branch,Debt.branch_id==Branch.id).join(User,Debt.created_by==User.id)
    if user.role!="admin": stmt=stmt.where(Debt.branch_id==user.branch_id)
    rows=db.execute(stmt.order_by(Debt.paid_at.is_not(None),Debt.debt_date.desc())).all()
    return [{"id":d.id,"debtor_name":d.debtor_name,"phone":d.phone,"amount":d.amount,"branch_id":d.branch_id,"branch":branch or "Unassigned","created_by":creator,"note":d.note,"debt_date":d.debt_date,"paid_at":d.paid_at,"status":"paid" if d.paid_at else "outstanding"} for d,branch,creator in rows]
@app.post("/api/debts",status_code=201)
def create_debt(data:DebtIn,user:User=Depends(current_user),db:Session=Depends(get_db)):
    branch_id=data.branch_id if user.role=="admin" else user.branch_id;branch=db.get(Branch,branch_id) if branch_id else None
    if not branch: raise HTTPException(status_code=400,detail="Select a valid branch")
    debt=Debt(**data.model_dump(exclude={"branch_id"}),branch_id=branch_id,created_by=user.id);db.add(debt);db.flush()
    queue_sync(db,"debt.upserted",str(debt.id),branch_id,user.id,{"debt_id":debt.id,"debtor_name":debt.debtor_name,"phone":debt.phone,"amount":debt.amount,"branch":branch.name,"created_by":user.name,"note":debt.note,"debt_date":debt.debt_date.isoformat(),"paid_at":None})
    audit(db,user.id,"debt_created",f"{debt.debtor_name}: {debt.amount}");db.commit();db.refresh(debt);return {"id":debt.id}
@app.patch("/api/debts/{debt_id}/paid")
def pay_debt(debt_id:int,user:User=Depends(current_user),db:Session=Depends(get_db)):
    debt=db.get(Debt,debt_id)
    if not debt or (user.role!="admin" and debt.branch_id!=user.branch_id): raise HTTPException(status_code=404,detail="Debt not found")
    if debt.paid_at: raise HTTPException(status_code=409,detail="Debt is already marked as paid")
    debt.paid_at=datetime.utcnow();debt.paid_by=user.id;branch=db.get(Branch,debt.branch_id);creator=db.get(User,debt.created_by)
    queue_sync(db,"debt.upserted",str(debt.id),debt.branch_id,user.id,{"debt_id":debt.id,"debtor_name":debt.debtor_name,"phone":debt.phone,"amount":debt.amount,"branch":branch.name if branch else "Unassigned","created_by":creator.name if creator else "Unknown","note":debt.note,"debt_date":debt.debt_date.isoformat(),"paid_at":debt.paid_at.isoformat(),"paid_by":user.name})
    audit(db,user.id,"debt_paid",f"{debt.debtor_name}: {debt.amount}");db.commit();return {"ok":True,"paid_at":debt.paid_at}
@app.post("/api/customers",status_code=201)
def create_customer(data:CustomerIn,user:User=Depends(sales_or_admin),db:Session=Depends(get_db)):
    customer=Customer(**data.model_dump());db.add(customer);audit(db,user.id,"customer_created",data.name);db.commit();db.refresh(customer)
    return {"id":customer.id,"name":customer.name,"phone":customer.phone,"email":customer.email}
@app.put("/api/customers/{customer_id}")
def update_customer(customer_id:int,data:CustomerIn,user:User=Depends(sales_or_admin),db:Session=Depends(get_db)):
    customer=db.get(Customer,customer_id)
    if not customer: raise HTTPException(status_code=404,detail="Customer not found")
    for key,value in data.model_dump().items(): setattr(customer,key,value)
    audit(db,user.id,"customer_updated",data.name);db.commit();return {"ok":True}
@app.get("/api/reports/summary")
def report(owner:User=Depends(manager_or_admin),db:Session=Depends(get_db)):
    today=datetime.utcnow().date()
    stmt=select(Sale).where(func.date(Sale.created_at)==today)
    if owner.role=="manager": stmt=stmt.where(Sale.branch_id==owner.branch_id)
    elif owner.role=="sales": stmt=stmt.where(Sale.user_id==owner.id)
    sales=db.scalars(stmt).all()
    return {"date":str(today),"transactions":len(sales),"revenue":sum((s.total for s in sales),Decimal("0")),"discounts":sum((s.discount for s in sales),Decimal("0")),"generated_for":owner.name}
@app.get("/api/sync/status")
def sync_status(user:User=Depends(current_user),db:Session=Depends(get_db)):
    stmt=select(SyncOutbox)
    if user.role!="admin": stmt=stmt.where(SyncOutbox.branch_id==user.branch_id)
    rows=db.scalars(stmt).all();pending=[row for row in rows if row.status!="synced"]
    last_synced=max((row.synced_at for row in rows if row.synced_at),default=None)
    return {"configured":bool(os.getenv("CLOUD_SYNC_URL") and (os.getenv("DEVICE_CREDENTIAL") or os.getenv("SYNC_API_KEY"))),"device_id":os.getenv("DEVICE_ID","LOCAL-DEVICE"),"activation_code":os.getenv("DEVICE_ACTIVATION_CODE",""),"device_status":os.getenv("DEVICE_APPROVAL_STATUS","unknown"),"pending":len(pending),"failed":sum(1 for row in pending if row.attempts>0),"last_synced":last_synced}
def apply_business_reset(db:Session,generation:int):
    control=db.get(SyncControl,1)
    current=control.generation if control else 0
    if generation<=current:return False
    # Keep a recoverable snapshot before removing local operational records.
    if DATABASE_URL.startswith("sqlite:///"):
        folder=DATA_DIR/"reset-backups";folder.mkdir(exist_ok=True)
        source=sqlite3.connect(sqlite_database_path());target=sqlite3.connect(folder/f"before-reset-{generation}-{datetime.now():%Y%m%d-%H%M%S}.db")
        try:source.backup(target)
        finally:target.close();source.close()
    for model in (SaleItem,Sale,StockAdjustment,Debt,Customer,Product,AuditLog,SyncOutbox):
        db.execute(model.__table__.delete())
    if not control:control=SyncControl(id=1,generation=generation);db.add(control)
    else:control.generation=generation
    db.commit()
    for instance in list(db.identity_map.values()):
        if isinstance(instance,(SaleItem,Sale,StockAdjustment,Debt,Customer,Product,AuditLog,SyncOutbox)):db.expunge(instance)
    return True


@app.post("/api/sync/run")
def run_sync(user:User=Depends(current_user),db:Session=Depends(get_db)):
    cloud_url=os.getenv("CLOUD_SYNC_URL","").rstrip("/");api_key=os.getenv("SYNC_API_KEY","")
    if not cloud_url or not (os.getenv("DEVICE_CREDENTIAL") or api_key): raise HTTPException(status_code=400,detail="Cloud synchronization is not configured yet")
    if user.role=="admin":
        for staff in db.scalars(select(User).where(User.role.in_(("manager","sales")))).all():
            exists=db.scalar(select(SyncOutbox.id).where(SyncOutbox.event_type=="user.upserted",SyncOutbox.entity_id==staff.email).limit(1))
            if not exists:queue_user_sync(db,staff,user.id)
        db.flush()
    stmt=select(SyncOutbox).where(SyncOutbox.status!="synced")
    if user.role!="admin": stmt=stmt.where(SyncOutbox.branch_id==user.branch_id)
    rows=db.scalars(stmt.order_by(SyncOutbox.created_at).limit(100)).all()
    accepted:set[str]=set()
    try:
        device_id=os.getenv("DEVICE_ID","LOCAL-DEVICE")
        branch=db.get(Branch,user.branch_id) if user.branch_id else None
        branch_name=branch.name if branch else os.getenv("DEVICE_BRANCH","").strip()
        device_details={**device_identity(),"branch":branch_name}
        registration=urllib.request.Request(f"{cloud_url}/api/device/register",data=json.dumps(device_details).encode(),headers={**device_headers(device_details,api_key),"Content-Type":"application/json"},method="POST")
        with urllib.request.urlopen(registration,timeout=20) as response: registration_result=json.loads(response.read().decode())
        os.environ["DEVICE_APPROVAL_STATUS"]=str(registration_result.get("status","unknown"))
        if registration_result.get("status")!="approved": raise HTTPException(status_code=403,detail=f"This laptop is awaiting CEO approval. Activation code: {device_details.get('activation_code','')}" if registration_result.get("status")!="disabled" else "This laptop has been disabled by the CEO")
        if not branch_name:
            branch_name=str(registration_result.get("branch",""))
            branch=db.scalar(select(Branch).where(Branch.name==branch_name))
            if branch_name and not branch:
                branch=Branch(name=branch_name,address="");db.add(branch);db.flush()
        generation=int(registration_result.get("generation",0))
        if apply_business_reset(db,generation):rows=[]
        sync_headers={**device_headers(device_details,api_key),"Content-Type":"application/json","X-Owner-Token":cloud_admin_tokens.get(user.id,"")}
        if rows:
            events=[{"id":row.id,"type":row.event_type,"entity_id":row.entity_id,"branch_id":row.branch_id,"device_id":device_id,"created_at":row.created_at.isoformat(),"payload":json.loads(row.payload)} for row in rows]
            request_data=urllib.request.Request(f"{cloud_url}/api/sync/push",data=json.dumps({"events":events,"generation":generation}).encode(),headers=sync_headers,method="POST")
            with urllib.request.urlopen(request_data,timeout=20) as response: result=json.loads(response.read().decode())
            accepted=set(result.get("accepted",[]))
        products=[];cloud_accounts=[]
        if user.role=="admin" and cloud_admin_tokens.get(user.id):
            product_request=urllib.request.Request(f"{cloud_url}/api/ceo/inventory",headers=sync_headers)
            with urllib.request.urlopen(product_request,timeout=20) as response:products=json.loads(response.read().decode()).get("products",[])
        elif branch_name:
            product_request=urllib.request.Request(f"{cloud_url}/api/sync/products?branch={urllib.parse.quote(branch_name)}",headers=sync_headers)
            with urllib.request.urlopen(product_request,timeout=20) as response: products=json.loads(response.read().decode()).get("products",[])
        if branch_name:
            account_request=urllib.request.Request(f"{cloud_url}/api/sync/accounts",headers=sync_headers)
            with urllib.request.urlopen(account_request,timeout=20) as response: cloud_accounts=json.loads(response.read().decode()).get("accounts",[])
    except HTTPException: raise
    except urllib.error.HTTPError as exc:
        try: detail=json.loads(exc.read().decode()).get("detail","Cloud synchronization was rejected")
        except Exception: detail="Cloud synchronization was rejected"
        if exc.code==403: os.environ["DEVICE_APPROVAL_STATUS"]="disabled" if "disabled" in detail.lower() else "pending"
        raise HTTPException(status_code=exc.code,detail=detail) from exc
    except (urllib.error.URLError,TimeoutError,ValueError) as exc:
        for row in rows: row.attempts+=1;row.last_error=str(exc)[:255]
        db.commit();raise HTTPException(status_code=503,detail="Cloud synchronization is temporarily unavailable")
    now=datetime.utcnow()
    for row in rows:
        row.attempts+=1
        if row.id in accepted: row.status="synced";row.synced_at=now;row.last_error=""
        else: row.last_error="Cloud did not acknowledge this event"
    pulled=0
    for remote in products:
        remote_branch=str(remote.get("branch",branch_name))
        target=db.scalar(select(Branch).where(Branch.name==remote_branch))
        if not target:target=Branch(name=remote_branch,address="");db.add(target);db.flush()
        product=db.scalar(select(Product).where(Product.sku==str(remote.get("sku","")),Product.branch_id==target.id))
        if not product:
            product=Product(name=str(remote.get("name","")),sku=str(remote.get("sku","")),category=str(remote.get("category","Uncategorized")),branch_id=target.id,stock=0,reorder_level=0,cost_price=0,selling_price=0,active=True);db.add(product);pulled+=1
        product.name=str(remote.get("name",product.name));product.category=str(remote.get("category",product.category));product.reorder_level=max(0,int(remote.get("reorder_level",0)));product.cost_price=Decimal(str(remote.get("cost_price",0)));product.selling_price=Decimal(str(remote.get("selling_price",0)))
        pending=db.scalar(select(SyncOutbox.id).where(SyncOutbox.status!="synced",SyncOutbox.branch_id==target.id).limit(1))
        if not pending:product.stock=max(0,int(remote.get("stock",0)))
    if branch_name and branch:
        for remote in cloud_accounts:
            login_value=str(remote.get("login",""));staff=db.scalar(select(User).where(User.email==login_value))
            if not staff:staff=User(name=str(remote.get("name","Staff member")),email=login_value,password_hash=str(remote.get("password_hash","")),role=str(remote.get("role","sales")),branch_id=branch.id);db.add(staff)
            staff.name=str(remote.get("name",staff.name));staff.password_hash=str(remote.get("password_hash",staff.password_hash));staff.role=str(remote.get("role",staff.role));staff.branch_id=branch.id;staff.active=bool(remote.get("active"));staff.must_change_password=bool(remote.get("must_change_password"));staff.deleted_at=None if staff.active else datetime.utcnow()
    db.commit();remaining=db.scalar(select(func.count(SyncOutbox.id)).where(SyncOutbox.status!="synced")) or 0
    return {"ok":True,"synced":len(accepted),"products_received":pulled,"accounts_received":len(cloud_accounts),"pending":remaining}

def cloud_ceo_request(path:str,owner:User|None=None):
    cloud_url=os.getenv("CLOUD_SYNC_URL","").rstrip("/");ceo_key=os.getenv("CEO_API_KEY","")
    owner_token=cloud_admin_tokens.get(owner.id,"") if owner else ""
    if not cloud_url or not (ceo_key or owner_token): raise HTTPException(status_code=400,detail="Sign out and sign in online with the CEO account to load cloud inventory")
    request_data=urllib.request.Request(f"{cloud_url}{path}",headers={**device_headers(device_identity()),"X-CEO-Key":ceo_key,"X-Owner-Token":owner_token})
    try:
        with urllib.request.urlopen(request_data,timeout=20) as response: return json.loads(response.read().decode())
    except urllib.error.HTTPError as exc: raise HTTPException(status_code=502,detail="Cloud reporting credentials were rejected") from exc
    except (urllib.error.URLError,TimeoutError,ValueError) as exc: raise HTTPException(status_code=503,detail="Cloud reporting is temporarily unavailable") from exc

def cloud_ceo_write(path:str,payload:dict,owner:User):
    cloud_url=os.getenv("CLOUD_SYNC_URL","").rstrip("/");ceo_key=os.getenv("CEO_API_KEY","")
    owner_token=cloud_admin_tokens.get(owner.id,"")
    if not cloud_url or not (ceo_key or owner_token):raise HTTPException(status_code=400,detail="Sign in online with the CEO account to manage cloud devices")
    request_data=urllib.request.Request(f"{cloud_url}{path}",data=json.dumps(payload).encode(),headers={**device_headers(device_identity()),"Content-Type":"application/json","X-CEO-Key":ceo_key,"X-Owner-Token":owner_token,"User-Agent":f"BidzyInventory/{APP_VERSION}"},method="PATCH")
    try:
        with urllib.request.urlopen(request_data,timeout=20) as response:return json.loads(response.read().decode())
    except urllib.error.HTTPError as exc: raise HTTPException(status_code=exc.code,detail="Cloud device update was rejected") from exc
    except (urllib.error.URLError,TimeoutError,ValueError) as exc: raise HTTPException(status_code=503,detail="Cloud device management is temporarily unavailable") from exc

@app.get("/api/cloud/overview")
def cloud_overview(start_date:str,end_date:str,owner:User=Depends(admin)):
    query=f"start={urllib.parse.quote(start_date)}&end={urllib.parse.quote(end_date)}"
    return {"summary":cloud_ceo_request(f"/api/ceo/summary?{query}",owner),"sales":cloud_ceo_request(f"/api/ceo/sales?{query}",owner).get("sales",[]),"inventory":cloud_ceo_request("/api/ceo/inventory",owner).get("products",[]),"devices":cloud_ceo_request("/api/ceo/devices",owner).get("devices",[])}
@app.get("/api/cloud/devices")
def cloud_devices(owner:User=Depends(admin)): return cloud_ceo_request("/api/ceo/devices",owner)
@app.get("/api/cloud/inventory")
def cloud_inventory(owner:User=Depends(admin)): return cloud_ceo_request("/api/ceo/inventory",owner)
@app.patch("/api/cloud/devices/{device_id}")
def cloud_device_status(device_id:str,data:DeviceStatusIn,owner:User=Depends(admin),db:Session=Depends(get_db)):
    result=cloud_ceo_write(f"/api/ceo/devices/{urllib.parse.quote(device_id,safe='')}",data.model_dump(),owner);audit(db,owner.id,"device_status_changed",f"{device_id}: {data.status}");db.commit();return result

def version_tuple(value:str): return tuple(int(part) if part.isdigit() else 0 for part in value.split(".")[:4])
@app.get("/api/update/status")
def update_status(_:User=Depends(current_user)):
    cloud_url=os.getenv("CLOUD_SYNC_URL","").rstrip("/")
    if not cloud_url:return {"current_version":APP_VERSION,"available":False,"configured":False}
    try:
        request_data=urllib.request.Request(f"{cloud_url}/api/app/version",headers={"User-Agent":f"BidzyInventory/{APP_VERSION}"})
        with urllib.request.urlopen(request_data,timeout=12) as response:manifest=json.loads(response.read().decode())
        architecture="x86" if struct.calcsize("P")==4 else "x64";package=manifest.get(architecture,{})
        return {"current_version":APP_VERSION,"latest_version":str(manifest.get("version",APP_VERSION)),"architecture":architecture,"available":version_tuple(str(manifest.get("version",APP_VERSION)))>version_tuple(APP_VERSION) and bool(package.get("url") and package.get("sha256")),"configured":bool(package.get("url") and package.get("sha256"))}
    except Exception:return {"current_version":APP_VERSION,"available":False,"configured":False}
@app.post("/api/update/install")
def install_update(tasks:BackgroundTasks,_:User=Depends(current_user)):
    cloud_url=os.getenv("CLOUD_SYNC_URL","").rstrip("/");architecture="x86" if struct.calcsize("P")==4 else "x64"
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{cloud_url}/api/app/version",headers={"User-Agent":f"BidzyInventory/{APP_VERSION}"}),timeout=12) as response:manifest=json.loads(response.read().decode())
        package=manifest[architecture];url=str(package["url"]);expected=str(package["sha256"]).upper()
        if not url.startswith("https://"):raise ValueError("Update URL must use HTTPS")
        destination=DATA_DIR/f"BidzyInventory-Update-{architecture}.exe"
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":f"BidzyInventory/{APP_VERSION}"}),timeout=120) as response:destination.write_bytes(response.read())
        if hashlib.sha256(destination.read_bytes()).hexdigest().upper()!=expected:destination.unlink(missing_ok=True);raise ValueError("Update verification failed")
        tasks.add_task(lambda:subprocess.Popen([str(destination),"/VERYSILENT","/CLOSEAPPLICATIONS","/RESTARTAPPLICATIONS"],close_fds=True))
        return {"ok":True,"message":"The verified update installer is starting. Approve the Windows prompt if it appears."}
    except Exception as exc:raise HTTPException(status_code=503,detail=f"The update could not be installed: {exc}") from exc
@app.get("/api/reports/range")
def range_report(start_date:str,end_date:str,own:bool=False,owner:User=Depends(manager_or_admin),db:Session=Depends(get_db)):
    stmt=select(Sale).where(func.date(Sale.created_at)>=start_date,func.date(Sale.created_at)<=end_date)
    if owner.role=="manager": stmt=stmt.where(Sale.user_id==owner.id if own else Sale.branch_id==owner.branch_id)
    sales=db.scalars(stmt).all()
    ids=[s.id for s in sales]
    items=db.scalars(select(SaleItem).where(SaleItem.sale_id.in_(ids))).all() if ids else []
    revenue=sum((s.total for s in sales),Decimal("0"));cost=sum((i.unit_cost*i.quantity for i in items),Decimal("0"))
    return {"start_date":start_date,"end_date":end_date,"transactions":len(sales),"revenue":revenue,"discounts":sum((s.discount for s in sales),Decimal("0")),"cost":cost,"gross_profit":revenue-cost,"generated_for":owner.name}
@app.get("/api/settings")
def get_settings(db:Session=Depends(get_db),_:User=Depends(current_user)):
    row=db.get(CompanySettings,1)
    if not row: row=CompanySettings(id=1);db.add(row);db.commit();db.refresh(row)
    return {"company_name":row.company_name,"owner_name":row.owner_name,"address":row.address,"phone":row.phone,"email":row.email,"receipt_footer":row.receipt_footer,"low_stock_email":row.low_stock_email}
@app.put("/api/settings")
def save_settings(data:SettingsIn,owner:User=Depends(admin),db:Session=Depends(get_db)):
    row=db.get(CompanySettings,1) or CompanySettings(id=1)
    for key,value in data.model_dump().items(): setattr(row,key,value)
    db.add(row);audit(db,owner.id,"settings_updated","Company and receipt settings updated");db.commit();return {"ok":True}
@app.get("/api/audit")
def audit_log(_:User=Depends(admin),db:Session=Depends(get_db)): return db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(100)).all()

def sqlite_database_path()->Path:
    if not DATABASE_URL.startswith("sqlite:///"): raise HTTPException(status_code=400,detail="Desktop backup is available only for the local SQLite database")
    return Path(DATABASE_URL.removeprefix("sqlite:///"))

@app.get("/api/admin/backup/location")
def backup_location(_:User=Depends(admin)):
    sqlite_database_path()
    folder=DATA_DIR/"automatic-backups"
    files=sorted(folder.glob("Bidzy-Auto-*.bidzybackup"),key=lambda p:p.stat().st_mtime,reverse=True) if folder.exists() else []
    return {"folder":str(folder),"count":len(files),"latest":files[0].name if files else None}

@app.post("/api/admin/backup/open-folder")
def open_backup_folder(_:User=Depends(admin)):
    sqlite_database_path()
    if sys.platform!="win32": raise HTTPException(status_code=400,detail="Open backup folder is available in the Windows desktop app")
    folder=DATA_DIR/"automatic-backups"
    folder.mkdir(parents=True,exist_ok=True)
    subprocess.Popen(["explorer.exe",str(folder)])
    return {"ok":True,"folder":str(folder)}

@app.get("/api/admin/backup")
def download_backup(tasks:BackgroundTasks,_:User=Depends(admin)):
    source_path=sqlite_database_path();work=Path(tempfile.mkdtemp(prefix="bidzy-backup-"));snapshot=work/"bidzy.db"
    source=sqlite3.connect(source_path);target=sqlite3.connect(snapshot)
    try: source.backup(target)
    finally: target.close();source.close()
    checksum=hashlib.sha256(snapshot.read_bytes()).hexdigest();manifest={"format":"bidzy-backup-v1","created_at":datetime.now(timezone.utc).isoformat(),"database_sha256":checksum}
    archive=work/f"Bidzy-Backup-{datetime.now():%Y%m%d-%H%M%S}.bidzybackup"
    with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED) as bundle:
        bundle.write(snapshot,"database/bidzy.db");bundle.writestr("manifest.json",json.dumps(manifest,indent=2))
        if UPLOAD_DIR.exists():
            for item in UPLOAD_DIR.rglob("*"):
                if item.is_file(): bundle.write(item,f"uploads/{item.relative_to(UPLOAD_DIR).as_posix()}")
    tasks.add_task(lambda:__import__('shutil').rmtree(work,ignore_errors=True))
    return FileResponse(archive,filename=archive.name,media_type="application/octet-stream",background=tasks)

@app.post("/api/admin/restore")
async def restore_backup(backup:UploadFile=File(...),_:User=Depends(admin)):
    if not backup.filename or not backup.filename.endswith(".bidzybackup"): raise HTTPException(status_code=400,detail="Select a valid .bidzybackup file")
    raw=await backup.read()
    if len(raw)>500*1024*1024: raise HTTPException(status_code=400,detail="Backup file is too large")
    work=Path(tempfile.mkdtemp(prefix="bidzy-restore-"))
    try:
        archive=work/"restore.bidzybackup";archive.write_bytes(raw)
        with zipfile.ZipFile(archive) as bundle:
            names=set(bundle.namelist())
            if "manifest.json" not in names or "database/bidzy.db" not in names: raise HTTPException(status_code=400,detail="Backup contents are incomplete")
            manifest=json.loads(bundle.read("manifest.json"));database_bytes=bundle.read("database/bidzy.db")
            if manifest.get("format")!="bidzy-backup-v1" or hashlib.sha256(database_bytes).hexdigest()!=manifest.get("database_sha256"): raise HTTPException(status_code=400,detail="Backup verification failed")
            restored=work/"restored.db";restored.write_bytes(database_bytes)
            source=sqlite3.connect(restored);target=sqlite3.connect(sqlite_database_path())
            try: source.backup(target)
            finally: target.close();source.close()
            for name in names:
                if name.startswith("uploads/") and not name.endswith("/"):
                    relative=Path(name).relative_to("uploads");destination=UPLOAD_DIR/relative;destination.parent.mkdir(parents=True,exist_ok=True);destination.write_bytes(bundle.read(name))
        return {"ok":True,"message":"Backup restored successfully. Restart the application before continuing."}
    except (zipfile.BadZipFile,json.JSONDecodeError): raise HTTPException(status_code=400,detail="Backup file is damaged or invalid")
    finally: __import__('shutil').rmtree(work,ignore_errors=True)

DIST_DIR=PROJECT_DIR/"dist"
if DIST_DIR.exists(): app.mount("/",StaticFiles(directory=str(DIST_DIR),html=True),name="desktop-app")
