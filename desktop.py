import os
import socket
import sys
import threading
import time
from pathlib import Path

def app_data_dir():
    base=Path(os.getenv("LOCALAPPDATA",Path.home()/"AppData"/"Local"))/"BidzyInventory"
    base.mkdir(parents=True,exist_ok=True)
    return base

os.environ.setdefault("BIDZY_DATA_DIR",str(app_data_dir()))
os.environ.setdefault("JWT_SECRET",(app_data_dir()/"device-secret.txt").read_text().strip() if (app_data_dir()/"device-secret.txt").exists() else "")
if not os.environ["JWT_SECRET"]:
    import secrets
    secret=secrets.token_urlsafe(48);(app_data_dir()/"device-secret.txt").write_text(secret);os.environ["JWT_SECRET"]=secret
if not (app_data_dir()/"novastock.db").exists() and not os.getenv("ADMIN_PASSWORD"):
    import ctypes
    import secrets
    temporary_password=secrets.token_urlsafe(10);os.environ["ADMIN_PASSWORD"]=temporary_password
    (app_data_dir()/"Initial Login.txt").write_text(f"Email: admin@bidzy.com.ng\nTemporary password: {temporary_password}\nChange this password immediately after signing in.\n")
    ctypes.windll.user32.MessageBoxW(0,f"Initial administrator login\n\nEmail: admin@bidzy.com.ng\nTemporary password: {temporary_password}\n\nThis is also saved in the BidzyInventory application-data folder.","Bidzy Inventory — First setup",0x40)

def free_port():
    with socket.socket() as sock:sock.bind(("127.0.0.1",0));return sock.getsockname()[1]

def main():
    import uvicorn
    import webview
    from api.index import app
    port=free_port();server=uvicorn.Server(uvicorn.Config(app,host="127.0.0.1",port=port,log_level="warning"))
    threading.Thread(target=server.run,daemon=True).start()
    for _ in range(50):
        try:
            with socket.create_connection(("127.0.0.1",port),timeout=.2):break
        except OSError:time.sleep(.1)
    webview.create_window("Bidzy Inventory",f"http://127.0.0.1:{port}",width=1440,height=900,min_size=(1100,700),confirm_close=True)
    webview.start();server.should_exit=True

if __name__=="__main__":main()
