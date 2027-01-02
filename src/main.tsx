import { FormEvent, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  BarChart3,
  Boxes,
  ChevronDown,
  Download,
  HardDrive,
  Laptop,
  LayoutDashboard,
  LogOut,
  Menu,
  PackagePlus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  TriangleAlert,
  Upload,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import "./styles.css";
import { NewYearGreeting } from "./NewYearGreeting";

type Page =
  | "Dashboard"
  | "Point of Sale"
  | "Inventory"
  | "Cloud Overview"
  | "Devices"
  | "Customers"
  | "Debts"
  | "Branches"
  | "Staff & Access"
  | "Reports"
  | "Stock Adjustments"
  | "Backup & Recovery"
  | "My Profile"
  | "Settings";
type User = {
  id: number;
  name: string;
  email: string;
  role: "admin" | "manager" | "sales";
  branch_id: number | null;
  branch_name: string;
  photo_url: string | null;
  active: boolean;
  must_change_password: boolean;
};
type Branch = { id: number; name: string; address: string };
type Product = {
  id: number;
  name: string;
  sku: string;
  category: string;
  branch_id: number | null;
  branch_name: string;
  stock: number;
  reorder_level: number;
  cost_price: number;
  selling_price: number;
  unit_value: number;
  total_value: number;
};
type CartItem = Product & { qty: number };
const money = (n: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(n);
const timeGreeting = () => {
  const hour = new Date().getHours();
  return hour < 12
    ? "Good morning"
    : hour < 17
      ? "Good afternoon"
      : "Good evening";
};
async function request(path: string, token: string, options: RequestInit = {}) {
  const isForm = options.body instanceof FormData;
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const data = await response
    .json()
    .catch(() => ({ detail: "The server returned an invalid response" }));
  if (!response.ok) throw new Error(data.detail || "Request failed");
  return data;
}

function App() {
  const [token, setToken] = useState(
      sessionStorage.getItem("nova_token") || "",
    ),
    [user, setUser] = useState<User | null>(null),
    [page, setPage] = useState<Page>("Dashboard"),
    [mobile, setMobile] = useState(false),
    [loading, setLoading] = useState(!!token),
    [globalQuery, setGlobalQuery] = useState("");
  useEffect(() => {
    if (!token) return;
    request("/api/auth/me", token)
      .then((u) => {
        setUser(u);
        setPage("Dashboard");
      })
      .catch(() => {
        sessionStorage.removeItem("nova_token");
        setToken("");
      })
      .finally(() => setLoading(false));
  }, [token]);
  if (loading)
    return (
      <div className="app-loading">
        <i>N</i>
        <p>Opening your workspace…</p>
      </div>
    );
  if (!token || !user)
    return (
      <Login
        onLogin={(t, u) => {
          sessionStorage.setItem("nova_token", t);
          setToken(t);
          setUser(u);
          setPage("Dashboard");
        }}
      />
    );
  if (user.must_change_password)
    return (
      <ChangePassword
        token={token}
        user={user}
        done={() => setUser({ ...user, must_change_password: false })}
      />
    );
  const pages: Page[] =
    user.role === "admin"
      ? [
          "Dashboard",
          "Point of Sale",
          "Inventory",
          "Cloud Overview",
          "Devices",
          "Customers",
          "Debts",
          "Branches",
          "Staff & Access",
          "Reports",
          "Stock Adjustments",
          "Backup & Recovery",
          "My Profile",
          "Settings",
        ]
      : user.role === "manager"
        ? [
            "Dashboard",
            "Point of Sale",
            "Inventory",
            "Customers",
            "Debts",
            "Reports",
            "Stock Adjustments",
            "My Profile",
          ]
        : [
            "Dashboard",
            "Point of Sale",
            "Inventory",
            "Customers",
            "Debts",
            "Stock Adjustments",
            "My Profile",
          ];
  const logout = () => {
    sessionStorage.removeItem("nova_token");
    setToken("");
    setUser(null);
  };
  return (
    <div className="shell">
      <aside className={mobile ? "open" : ""}>
        <div className="brand">
          <img src="/bidzy-logo.png" alt="Bidzy Computers Limited" />
          <span>
            Bidzy Computers Limited<small>SALES SUITE</small>
          </span>
          <button onClick={() => setMobile(false)}>
            <X />
          </button>
        </div>
        <nav>
          {pages.map((p) => (
            <button
              className={page === p ? "active" : ""}
              onClick={() => {
                setPage(p);
                setMobile(false);
              }}
              key={p}
            >
              {icon(p)}
              {p}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="user">
            <i>
              {user.photo_url ? (
                <img src={user.photo_url} alt="" />
              ) : (
                user.name
                  .split(" ")
                  .map((x) => x[0])
                  .join("")
                  .slice(0, 2)
              )}
            </i>
            <span>
              <b>{user.name}</b>
              <small>
                {user.role === "admin"
                  ? "CEO / Administrator"
                  : user.role === "manager"
                    ? "Branch Manager"
                    : "Sales Representative"}
              </small>
            </span>
            <ChevronDown />
          </div>
          <button onClick={logout}>
            <LogOut />
            Sign out
          </button>
        </div>
      </aside>
      <main>
        <header>
          <button className="menu" onClick={() => setMobile(true)}>
            <Menu />
          </button>
          <div>
            <h1>{page}</h1>
            <p>
              {page === "Dashboard"
                ? "Owner overview and business performance"
                : page === "Point of Sale"
                  ? "Create a sale and generate an invoice"
                  : page === "Cloud Overview"
                    ? "Live consolidated branch activity"
                    : page === "Devices"
                      ? "Approve and protect branch laptops"
                      : user.role === "admin"
                        ? "Manage and monitor all branches"
                        : user.role === "manager"
                          ? "Manage this branch"
                          : "View branch records"}
            </p>
          </div>
          <label className="global-search">
            <Search />
            <input
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setPage("Inventory");
                }
              }}
              placeholder="Search products…"
            />
          </label>
          <UpdateStatus token={token} />
          <SyncStatus token={token} user={user} />
          <span className="header-user">{user.name}</span>
          <button className="header-logout" onClick={logout}>
            <LogOut />
            Logout
          </button>
        </header>
        {page === "Dashboard" ? (
          <Dashboard token={token} user={user} go={setPage} />
        ) : page === "Point of Sale" ? (
          <POS token={token} user={user} />
        ) : page === "Inventory" ? (
          <Inventory token={token} user={user} initialQuery={globalQuery} />
        ) : page === "Cloud Overview" ? (
          <CloudOverview token={token} />
        ) : page === "Devices" ? (
          <Devices token={token} />
        ) : page === "Branches" ? (
          <Branches token={token} />
        ) : page === "Staff & Access" ? (
          <Staff token={token} />
        ) : page === "Customers" ? (
          <Customers token={token} user={user} />
        ) : page === "Debts" ? (
          <Debts token={token} user={user} />
        ) : page === "Stock Adjustments" ? (
          <Adjustments token={token} user={user} />
        ) : page === "Reports" ? (
          <Reports token={token} user={user} />
        ) : page === "Backup & Recovery" ? (
          <BackupRecovery token={token} />
        ) : page === "My Profile" ? (
          <MyProfile token={token} user={user} updated={setUser} />
        ) : page === "Settings" ? (
          <CompanySettings token={token} user={user} updated={setUser} />
        ) : (
          <Module page={page} />
        )}
        <footer>Secured by Zenix Swiftmint Technologies Limited</footer>
      </main>
      {mobile && <div className="scrim" onClick={() => setMobile(false)} />}
    </div>
  );
}

function UpdateStatus({ token }: { token: string }) {
  const [update, setUpdate] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [dismissed, setDismissed] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    const check = () =>
      request("/api/update/status", token)
        .then(setUpdate)
        .catch(() => {});
    check();
    const timer = window.setInterval(check, 6 * 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [token]);
  if (!update?.available) return null;
  async function install() {
    setBusy(true);
    try {
      const result = await request("/api/update/install", token, {
        method: "POST",
      });
      setMessage(result.message);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button className="update-pill" onClick={() => setDismissed(false)} disabled={busy}>
      <Download />
      {busy ? "Preparing update…" : `Update ${update.latest_version}`}
    </button>
    {!dismissed && <div className="modal-back">
      <section className="modal compact">
        <small>SOFTWARE UPDATE</small>
        <h2>Bidzy Inventory {update.latest_version} is ready</h2>
        <p>This update improves live branch inventory visibility and synchronization speed. Close other Bidzy windows before installing.</p>
        {message && <div className="form-success">{message}</div>}
        <div className="modal-actions">
          <button type="button" onClick={() => setDismissed(true)}>Later</button>
          <button type="button" onClick={install} disabled={busy}>{busy ? "Preparing update..." : "Update now"}</button>
        </div>
      </section>
    </div>}
  </>;
}

function SyncStatus({ token, user }: { token: string; user: User }) {
  const [status, setStatus] = useState<{
      configured: boolean;
      device_id: string;
      device_status: string;
      pending: number;
      failed: number;
      last_synced: string | null;
    } | null>(null),
    [online, setOnline] = useState(navigator.onLine),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const load = () =>
      request("/api/sync/status", token)
        .then(setStatus)
        .catch(() => {}),
    runAuto = () =>
      navigator.onLine &&
      request("/api/sync/run", token, { method: "POST" })
        .then(() => window.dispatchEvent(new Event("bidzy-sync-complete")))
        .catch((e) => setError((e as Error).message))
        .finally(load);
  useEffect(() => {
    load();
    window.setTimeout(runAuto, 1500);
    const timer = window.setInterval(runAuto, 20000),
      connected = () => {
        setOnline(true);
        runAuto();
      },
      disconnected = () => setOnline(false);
    window.addEventListener("online", connected);
    window.addEventListener("offline", disconnected);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", connected);
      window.removeEventListener("offline", disconnected);
    };
  }, [token]);
  async function sync() {
    setBusy(true);
    setError("");
    try {
      await request("/api/sync/run", token, { method: "POST" });
      window.dispatchEvent(new Event("bidzy-sync-complete"));
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const awaiting =
      status?.device_status === "pending" ||
      status?.device_status === "disabled",
    label = !online
      ? "Offline"
      : awaiting
        ? status?.device_status === "disabled"
          ? "Device disabled"
          : "Awaiting approval"
        : status?.pending
          ? `${status.pending} waiting`
          : status?.configured
            ? "Up to date"
            : "Local only";
  return (
    <div
      className={`sync-status ${!online ? "offline" : awaiting || status?.pending ? "pending" : "ready"}`}
      title={
        error ||
        `Device: ${status?.device_id || "Local device"} · Automatic every minute`
      }
    >
      <span>
        {online ? <Wifi /> : <WifiOff />}
        <b>{label}</b>
      </span>
      {online && status?.configured && (
        <button onClick={sync} disabled={busy} aria-label="Synchronize now">
          <RefreshCw />
        </button>
      )}
    </div>
  );
}

function Login({ onLogin }: { onLogin: (token: string, user: User) => void }) {
  const [email, setEmail] = useState("admin@bidzy.com.ng"),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = await request("/api/auth/login", "", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      onLogin(d.access_token, d.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <section>
        <div className="login-logo">
          <img src="/bidzy-logo.png" alt="Bidzy Computers Limited" />
          <b>Bidzy Computers Limited</b>
        </div>
        <div>
          <small>SMART RETAIL OPERATIONS</small>
          <h1>
            Every sale.
            <br />
            Every item.
            <br />
            <em>Under control.</em>
          </h1>
        </div>
        <ul>
          <li>
            <b>Fast and Secure</b>Inventory
          </li>
        </ul>
      </section>
      <form onSubmit={submit}>
        <small>WELCOME BACK</small>
        <h2>Sign in to your workspace</h2>
        <p>Use the account issued by your administrator.</p>
        {error && <div className="form-error">{error}</div>}
        <label>
          Phone number or email
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="text"
            autoComplete="username"
            required
          />
        </label>
        <label>
          Password
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            required
          />
        </label>
        <button disabled={busy}>
          {busy ? "Signing in…" : "Sign in securely"}
        </button>
        <p className="hint">
          New staff members must change their temporary password after signing
          in.
        </p>
      </form>
    </div>
  );
}
function ChangePassword({
  token,
  user,
  done,
}: {
  token: string;
  user: User;
  done: () => void;
}) {
  const [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [confirm, setConfirm] = useState(""),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) return setError("New passwords do not match");
    try {
      await request("/api/auth/change-password", token, {
        method: "POST",
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      done();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="password-screen">
      <form onSubmit={submit}>
        <i>🔐</i>
        <small>ACCOUNT SECURITY</small>
        <h2>Create your private password</h2>
        <p>
          Hello {user.name}. Your administrator issued a temporary password.
          Replace it before entering the workspace.
        </p>
        {error && <div className="form-error">{error}</div>}
        <label>
          Temporary password
          <input
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </label>
        <label>
          New password
          <input
            type="password"
            minLength={8}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            required
          />
        </label>
        <label>
          Confirm new password
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </label>
        <button>Save password and continue</button>
      </form>
    </div>
  );
}

function Dashboard({
  token,
  user,
  go,
}: {
  token: string;
  user: User;
  go: (p: Page) => void;
}) {
  const [summary, setSummary] = useState({
      transactions: 0,
      revenue: 0,
      discounts: 0,
    }),
    [products, setProducts] = useState<Product[]>([]);
  useEffect(() => {
    request("/api/reports/summary", token).then(setSummary);
    request("/api/products", token).then(setProducts);
  }, [token]);
  const isSales = user.role === "sales",
    units = products.reduce((s, p) => s + p.stock, 0),
    value = products.reduce(
      (s, p) => s + (isSales ? p.selling_price : p.cost_price) * p.stock,
      0,
    );
  const scope = isSales
    ? "Your completed sales today"
    : user.role === "manager"
      ? "Your branch activity today"
      : "Company activity today";
  return (
    <div className="content">
      <div className="welcome">
        <div>
          <small>
            {isSales
              ? "SALES REPRESENTATIVE DASHBOARD"
              : user.role === "manager"
                ? "BRANCH MANAGER DASHBOARD"
                : "LIVE OWNER OVERVIEW"}
          </small>
          <h2>
            {timeGreeting()}, {user.name}.
          </h2>
          <p>
            {isSales
              ? "View your sales performance and products available at your assigned branch."
              : user.role === "manager"
                ? "Manage products and sales for your assigned branch."
                : "Monitor company sales and inventory across all branches."}
          </p>
        </div>
        <button onClick={() => go("Point of Sale")}>
          <ShoppingCart />
          Record a sale
        </button>
      </div>
      <div className="metrics">
        <Metric t="Today's revenue" v={money(summary.revenue)} n={scope} />
        <Metric t="Transactions" v={String(summary.transactions)} n={scope} />
        <Metric
          t="Discounts"
          v={money(summary.discounts)}
          n="Discount amount recorded"
        />
        <Metric
          t={isSales ? "Available stock value" : "Inventory cost value"}
          v={money(value)}
          n={`${units} units in your inventory view`}
        />
      </div>
      <div className="dash-grid">
        <section className="panel recent">
          <Title
            t="Inventory overview"
            p={
              isSales
                ? "Products available for sale at your branch"
                : "Products stored in your inventory scope"
            }
          />
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                <th>Stock</th>
                <th>{isSales ? "Selling value" : "Cost value"}</th>
              </tr>
            </thead>
            <tbody>
              {products.slice(0, 6).map((p) => (
                <tr key={p.id}>
                  <td>
                    <b>{p.name}</b>
                  </td>
                  <td>{p.category}</td>
                  <td>{p.stock}</td>
                  <td>
                    {money(
                      p.stock * (isSales ? p.selling_price : p.cost_price),
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!products.length && (
            <p className="empty-note">
              No products are currently assigned to this branch.
            </p>
          )}
        </section>
        <section className="panel alerts">
          <Title t="Stock attention" p="Items at or below reorder level" />
          {products
            .filter((p) => p.stock <= p.reorder_level)
            .map((p) => (
              <div className="alert" key={p.id}>
                <i>
                  <TriangleAlert />
                </i>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.stock} units · reorder at {p.reorder_level}
                  </small>
                </span>
              </div>
            ))}
          {!products.some((p) => p.stock <= p.reorder_level) && (
            <p className="empty-note">No low-stock alerts.</p>
          )}
          <button className="link" onClick={() => go("Inventory")}>
            {isSales ? "View all products →" : "Manage inventory →"}
          </button>
        </section>
      </div>
    </div>
  );
}
function Metric({ t, v, n }: { t: string; v: string; n: string }) {
  return (
    <div className="metric">
      <i>
        <Boxes />
      </i>
      <p>{t}</p>
      <h3>{v}</h3>
      <small>{n}</small>
    </div>
  );
}
function Title({ t, p }: { t: string; p: string }) {
  return (
    <div className="title">
      <div>
        <h3>{t}</h3>
        <p>{p}</p>
      </div>
    </div>
  );
}

function useProducts(token: string) {
  const [products, setProducts] = useState<Product[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const load = () => {
    setLoading(true);
    request("/api/products", token)
      .then(setProducts)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
    const refresh=()=>load(),timer=window.setInterval(refresh,10000);
    window.addEventListener("focus",refresh);
    window.addEventListener("bidzy-sync-complete",refresh);
    return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("bidzy-sync-complete",refresh)};
  }, [token]);
  return { products, loading, error, load };
}
function Inventory({
  token,
  user,
  initialQuery = "",
}: {
  token: string;
  user: User;
  initialQuery?: string;
}) {
  const canDelete = user.role === "admin",
    canAdd = user.role === "admin" || user.role === "manager";
  const { products, loading, error, load } = useProducts(token),
    [query, setQuery] = useState(""),
    [show, setShow] = useState(false),
    [actionError, setActionError] = useState(""),
    [cloudProducts, setCloudProducts] = useState<any[]>([]),
    [cloudError, setCloudError] = useState(""),
    [cloudLoading, setCloudLoading] = useState(false),
    [pricing, setPricing] = useState<Product | null>(null);
  useEffect(() => {
    if (user.role !== "admin") return;
    let active = true;
    const refresh = async () => {
      try {
        const data = await request("/api/cloud/inventory", token);
        if (!active) return;
        setCloudProducts(data.products || []);
        setCloudError("");
      } catch (e) {
        if (active) setCloudError((e as Error).message);
      } finally {
        if (active) setCloudLoading(false);
      }
    };
    setCloudLoading(true);
    refresh();
    const timer = window.setInterval(refresh, 15000);
    const onFocus = () => {
      refresh();
      load();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [token, user.role]);
  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);
  const rows = products.filter((p) =>
    (p.name + p.sku + p.category).toLowerCase().includes(query.toLowerCase()),
  );
  async function removeProduct(product: Product) {
    if (
      !window.confirm(
        `Remove "${product.name}" from active inventory? Past sales and receipts will be preserved.`,
      )
    )
      return;
    setActionError("");
    try {
      await request(`/api/products/${product.id}`, token, { method: "DELETE" });
      load();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }
  return (
    <div className="content">
      <div className="toolbar">
        <div>
          <button className="selected">
            All products <b>{products.length}</b>
          </button>
          <button>
            Low stock{" "}
            <b>{products.filter((p) => p.stock <= p.reorder_level).length}</b>
          </button>
          <button>
            Out of stock <b>{products.filter((p) => p.stock === 0).length}</b>
          </button>
        </div>
        {canAdd && (
          <button className="primary" onClick={() => setShow(true)}>
            <PackagePlus />
            Add product
          </button>
        )}
      </div>
      <section className="panel inventory">
        <label className="search">
          <Search />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search inventory…"
          />
        </label>
        <button className="link" onClick={load}><RefreshCw /> Refresh products</button>
        {(error || actionError) && (
          <div className="form-error">{error || actionError}</div>
        )}
        {loading ? (
          <p>Loading inventory…</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                {user.role === "admin" && <th>Branch</th>}
                <th>SKU</th>
                <th>Stock units</th>
                {user.role === "admin" && <th>Cost</th>}
                <th>Unit value</th>
                <th>Total value</th>
                <th>Margin</th>
                {canAdd && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <b>{p.name}</b>
                  </td>
                  <td>{p.category}</td>
                  {user.role === "admin" && <td>{p.branch_name}</td>}
                  <td>
                    <code>{p.sku}</code>
                  </td>
                  <td>
                    <em
                      className={
                        p.stock <= p.reorder_level ? "low-stock" : "stock"
                      }
                    >
                      {p.stock} units
                    </em>
                  </td>
                  {user.role === "admin" && <td>{money(p.cost_price)}</td>}
                  <td>
                    <b>{p.selling_price > 0 ? money(p.selling_price) : "Awaiting CEO price"}</b>
                  </td>
                  <td>
                    <strong>
                      {p.selling_price > 0 ? money(p.stock * p.selling_price) : "—"}
                    </strong>
                  </td>
                  <td>
                    {p.selling_price > 0 ? Math.round(
                      ((p.selling_price - p.cost_price) / p.selling_price) *
                        100,
                    )+"%" : "—"}
                  </td>
                  {canAdd && (
                    <td>
                      <button className="link" onClick={() => setPricing(p)}>Set price</button>
                      {canDelete && <button
                        className="delete-action"
                        onClick={() => removeProduct(p)}
                      >
                        Delete
                      </button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {user.role === "admin" && (
        <section className="panel inventory" style={{ marginTop: 20 }}>
          <div className="title">
            <div>
              <h3>All branches - synchronized inventory</h3>
              <p>Read-only cloud stock from approved branch laptops. Refreshes every 15 seconds while this page is open.</p>
            </div>
            <button className="link" onClick={() => {
              setCloudLoading(true);
              request("/api/cloud/inventory", token)
                .then((data) => { setCloudProducts(data.products || []); setCloudError(""); })
                .catch((e) => setCloudError((e as Error).message))
                .finally(() => setCloudLoading(false));
            }}>Refresh now</button>
          </div>
          {cloudError && <div className="form-error">{cloudError}</div>}
          {cloudLoading && <p>Checking branch inventory...</p>}
          <table>
            <thead><tr><th>Product</th><th>Branch</th><th>Category</th><th>SKU</th><th>Stock units</th><th>Unit value</th><th>Total value</th><th>Last update</th></tr></thead>
            <tbody>
              {cloudProducts
                .filter((p) => (String(p.name) + String(p.sku) + String(p.category) + String(p.branch)).toLowerCase().includes(query.toLowerCase()))
                .map((p) => <tr key={`${p.branch}:${p.sku}`}>
                  <td><b>{p.name}</b></td><td>{p.branch}</td><td>{p.category}</td><td><code>{p.sku}</code></td>
                  <td>{p.stock} units</td><td>{money(Number(p.selling_price))}</td>
                  <td>{money(Number(p.stock) * Number(p.selling_price))}</td>
                  <td>{p.last_update ? new Date(p.last_update).toLocaleString() : "-"}</td>
                </tr>)}
            </tbody>
          </table>
          {!cloudLoading && !cloudProducts.length && !cloudError && <p className="empty-note">No branch products have synchronized yet.</p>}
        </section>
      )}
      {show && (
        <ProductModal
          token={token}
          user={user}
          close={() => setShow(false)}
          saved={() => {
            setShow(false);
            load();
          }}
        />
      )}
      {pricing && <PriceModal token={token} user={user} product={pricing} close={() => setPricing(null)} saved={() => {setPricing(null);load();}} />}
    </div>
  );
}
function ProductModal({
  token,
  user,
  close,
  saved,
}: {
  token: string;
  user: User;
  close: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState(""),
    [branches, setBranches] = useState<Branch[]>([]);
  useEffect(() => {
    request("/api/branches", token).then(setBranches);
  }, [token]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await request("/api/products", token, {
        method: "POST",
        body: JSON.stringify({
          name: f.get("name"),
          sku: f.get("sku"),
          category: f.get("category"),
          branch_id:
            user.role === "manager" ? user.branch_id : Number(f.get("branch")),
          stock: Number(f.get("stock")),
          reorder_level: Number(f.get("reorder")),
          cost_price: user.role === "admin" ? Number(f.get("cost")) : null,
          selling_price: Number(f.get("price")),
        }),
      });
      saved();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="modal-back">
      <form className="modal" onSubmit={submit}>
        <button type="button" className="modal-x" onClick={close}>
          <X />
        </button>
        <small>NEW INVENTORY ITEM</small>
        <h2>Add product</h2>
        {error && <div className="form-error">{error}</div>}
        <div className="form-grid">
          <label>
            Product name
            <input name="name" required />
          </label>
          <label>
            SKU / Barcode
            <input name="sku" required />
          </label>
          {user.role === "admin" && (
            <label>
              Branch
              <select name="branch" required>
                <option value="">Select branch</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Category
            <input
              name="category"
              list="product-category-suggestions"
              placeholder="Type any category"
              required
            />
            <datalist id="product-category-suggestions">
              <option value="Laptops" />
              <option value="Phones" />
              <option value="Gadgets" />
              <option value="Accessories" />
              <option value="Computer Parts" />
            </datalist>
          </label>
          <label>
            Opening stock
            <input name="stock" type="number" min="0" required />
          </label>
          <label>
            Reorder level
            <input
              name="reorder"
              type="number"
              min="0"
              defaultValue="5"
              required
            />
          </label>
          {user.role === "admin" && <label>
            Cost price
            <input name="cost" type="number" min="1" required />
          </label>}
          {<label>
            Selling price
            <input name="price" type="number" min="1" required />
          </label>}
        </div>
        <div className="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button>Save product</button>
        </div>
      </form>
    </div>
  );
}

function PriceModal({token,user,product,close,saved}:{token:string;user:User;product:Product;close:()=>void;saved:()=>void}) {
  const [error,setError]=useState("");
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);try{await request(`/api/products/${product.id}/price`,token,{method:"PATCH",body:JSON.stringify({...(user.role==="admin"?{cost_price:Number(f.get("cost"))}:{}),selling_price:Number(f.get("price"))})});saved()}catch(e){setError((e as Error).message)}}
  return <div className="modal-back"><form className="modal" onSubmit={submit}><button type="button" className="modal-x" onClick={close}><X /></button><small>SELLING PRICE</small><h2>Set price for {product.name}</h2>{error&&<div className="form-error">{error}</div>}<div className="form-grid">{user.role==="admin"&&<label>Cost price<input name="cost" type="number" min="0" step="0.01" defaultValue={product.cost_price} required /></label>}<label>Selling price<input name="price" type="number" min="0.01" step="0.01" defaultValue={product.selling_price||""} required /></label></div><div className="modal-actions"><button type="button" onClick={close}>Cancel</button><button>Save price</button></div></form></div>
}

function Debts({token,user}:{token:string;user:User}) {
  const [rows,setRows]=useState<any[]>([]),[branches,setBranches]=useState<Branch[]>([]),[error,setError]=useState(""),[show,setShow]=useState(false);
  const load=()=>request("/api/debts",token).then(setRows).catch(e=>setError(e.message));
  useEffect(()=>{load();if(user.role==="admin")request("/api/branches",token).then(setBranches)},[token]);
  async function add(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);try{await request("/api/debts",token,{method:"POST",body:JSON.stringify({debtor_name:f.get("name"),phone:f.get("phone"),amount:Number(f.get("amount")),branch_id:user.role==="admin"?Number(f.get("branch")):user.branch_id,note:f.get("note"),debt_date:new Date(String(f.get("date"))+"T12:00:00").toISOString()})});setShow(false);load()}catch(e){setError((e as Error).message)}}
  async function paid(row:any){if(!window.confirm(`Mark ${row.debtor_name}'s debt of ${money(row.amount)} as fully paid?`))return;try{await request(`/api/debts/${row.id}/paid`,token,{method:"PATCH",body:"{}"});load()}catch(e){setError((e as Error).message)}}
  return <div className="content"><div className="toolbar"><div><button className="selected">Outstanding <b>{rows.filter(r=>!r.paid_at).length}</b></button><button>Paid <b>{rows.filter(r=>r.paid_at).length}</b></button></div><button className="primary" onClick={()=>setShow(true)}>Add debt record</button></div>{error&&<div className="form-error">{error}</div>}<section className="panel inventory"><table><thead><tr><th>Debtor</th><th>Branch</th><th>Amount</th><th>Date debt taken</th><th>Date paid</th><th>Status / action</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><b>{r.debtor_name}</b><small>{r.phone||r.note}</small></td><td>{r.branch}</td><td><b>{money(r.amount)}</b></td><td>{new Date(r.debt_date).toLocaleDateString()}</td><td>{r.paid_at?new Date(r.paid_at).toLocaleString():"—"}</td><td>{r.paid_at?<em className="stock">Paid</em>:<button className="primary" onClick={()=>paid(r)}>Debt paid</button>}</td></tr>)}</tbody></table>{!rows.length&&<p className="empty-note">No debt records yet.</p>}</section>{show&&<div className="modal-back"><form className="modal" onSubmit={add}><button type="button" className="modal-x" onClick={()=>setShow(false)}><X /></button><small>NEW DEBT RECORD</small><h2>Add debtor</h2><div className="form-grid"><label>Debtor name<input name="name" required /></label><label>Phone number<input name="phone" /></label><label>Amount owed<input name="amount" type="number" min="0.01" step="0.01" required /></label><label>Date debt taken<input name="date" type="date" defaultValue={new Date().toISOString().slice(0,10)} required /></label>{user.role==="admin"&&<label>Branch<select name="branch" required><option value="">Select branch</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}<label>Note<input name="note" /></label></div><div className="modal-actions"><button type="button" onClick={()=>setShow(false)}>Cancel</button><button>Save debt</button></div></form></div>}</div>
}

function Branches({ token }: { token: string }) {
  const [branches, setBranches] = useState<Branch[]>([]),
    [editing, setEditing] = useState<Branch | null>(null),
    [show, setShow] = useState(false),
    [error, setError] = useState("");
  const load = () =>
    request("/api/branches", token)
      .then(setBranches)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [token]);
  async function remove(branch: Branch) {
    if (
      !window.confirm(
        `Delete ${branch.name}? This is allowed only when it has no active staff or products.`,
      )
    )
      return;
    try {
      await request(`/api/branches/${branch.id}`, token, { method: "DELETE" });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="content">
      <div className="toolbar">
        <div>
          <button className="selected">
            Active branches <b>{branches.length}</b>
          </button>
        </div>
        <button className="primary" onClick={() => setShow(true)}>
          <PackagePlus />
          Add branch
        </button>
      </div>
      {error && <div className="form-error">{error}</div>}
      <div className="branch-grid">
        {branches.map((branch) => (
          <section className="panel branch-card" key={branch.id}>
            <small>BUSINESS BRANCH</small>
            <h3>{branch.name}</h3>
            <p>{branch.address}</p>
            <div>
              <button
                className="table-action"
                onClick={() => setEditing(branch)}
              >
                Edit
              </button>
              <button className="delete-action" onClick={() => remove(branch)}>
                Delete
              </button>
            </div>
          </section>
        ))}
      </div>
      {!branches.length && (
        <section className="panel empty-note">
          No branches have been added. Select “Add branch” to create the first
          one.
        </section>
      )}
      {(show || editing) && (
        <BranchModal
          token={token}
          branch={editing}
          close={() => {
            setShow(false);
            setEditing(null);
          }}
          saved={() => {
            setShow(false);
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}
function BranchModal({
  token,
  branch,
  close,
  saved,
}: {
  token: string;
  branch: Branch | null;
  close: () => void;
  saved: () => void;
}) {
  const [name, setName] = useState(branch?.name || ""),
    [address, setAddress] = useState(branch?.address || ""),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await request(
        branch ? `/api/branches/${branch.id}` : "/api/branches",
        token,
        {
          method: branch ? "PUT" : "POST",
          body: JSON.stringify({ name, address }),
        },
      );
      saved();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="modal-back">
      <form className="modal compact" onSubmit={submit}>
        <button type="button" className="modal-x" onClick={close}>
          <X />
        </button>
        <small>BRANCH MANAGEMENT</small>
        <h2>{branch ? "Edit branch" : "Add branch"}</h2>
        <p>
          Add the branch once. It will then appear automatically when assigning
          staff and products.
        </p>
        {error && <div className="form-error">{error}</div>}
        <label>
          Branch name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter branch name"
            required
          />
        </label>
        <label>
          Branch address
          <textarea
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Enter full branch address"
            required
          />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button>{branch ? "Save changes" : "Add branch"}</button>
        </div>
      </form>
    </div>
  );
}
function Staff({ token }: { token: string }) {
  const [users, setUsers] = useState<User[]>([]),
    [show, setShow] = useState(false),
    [error, setError] = useState("");
  const load = () =>
    request("/api/users", token)
      .then(setUsers)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [token]);
  async function toggle(u: User) {
    setError("");
    try {
      await request(`/api/users/${u.id}/status?active=${!u.active}`, token, {
        method: "PATCH",
      });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function remove(u: User) {
    if (
      !window.confirm(
        `Delete ${u.name}'s staff account? They will no longer be able to log in. All previous sales, invoices, and audit records will remain attached to their name.`,
      )
    )
      return;
    setError("");
    try {
      await request(`/api/users/${u.id}`, token, { method: "DELETE" });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="content">
      <div className="toolbar">
        <div>
          <button className="selected">
            All staff <b>{users.length}</b>
          </button>
          <button>
            Active <b>{users.filter((x) => x.active).length}</b>
          </button>
        </div>
        <button className="primary" onClick={() => setShow(true)}>
          <Users />
          Create account
        </button>
      </div>
      <section className="panel inventory">
        {error && <div className="form-error">{error}</div>}
        <table>
          <thead>
            <tr>
              <th>Staff member</th>
              <th>Phone / login</th>
              <th>Role</th>
              <th>Branch</th>
              <th>Password status</th>
              <th>Account</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.name}</b>
                </td>
                <td>{u.email}</td>
                <td>
                  {u.role === "admin"
                    ? "CEO / Administrator"
                    : u.role === "manager"
                      ? "Branch Manager"
                      : "Sales Representative"}
                </td>
                <td>{u.branch_name}</td>
                <td>
                  {u.must_change_password
                    ? "Temporary password"
                    : "Private password set"}
                </td>
                <td>
                  <em className={u.active ? "stock" : "low-stock"}>
                    {u.active ? "Active" : "Disabled"}
                  </em>
                </td>
                <td>
                  <div className="staff-actions">
                    <button className="table-action" onClick={() => toggle(u)}>
                      {u.active ? "Disable" : "Enable"}
                    </button>
                    {u.role !== "admin" && (
                      <button
                        className="delete-action"
                        onClick={() => remove(u)}
                      >
                        Delete account
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {show && (
        <StaffModal
          token={token}
          close={() => setShow(false)}
          saved={() => {
            setShow(false);
            load();
          }}
        />
      )}
    </div>
  );
}
function StaffModal({
  token,
  close,
  saved,
}: {
  token: string;
  close: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState(""),
    [branches, setBranches] = useState<Branch[]>([]);
  useEffect(() => {
    request("/api/branches", token).then(setBranches);
  }, [token]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await request("/api/users", token, {
        method: "POST",
        body: JSON.stringify({
          name: f.get("name"),
          phone: f.get("phone"),
          role: f.get("role"),
          branch_id: Number(f.get("branch")),
          temporary_password: f.get("password"),
        }),
      });
      saved();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="modal-back">
      <form className="modal" onSubmit={submit}>
        <button type="button" className="modal-x" onClick={close}>
          <X />
        </button>
        <small>STAFF ACCESS</small>
        <h2>Create staff account</h2>
        <p>
          The staff member signs in with this phone number and must change their
          temporary password after first login.
        </p>
        {error && <div className="form-error">{error}</div>}
        <label>
          Full name
          <input name="name" required />
        </label>
        <label>
          Phone number
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            pattern="[+0-9 ()-]{7,25}"
            placeholder="e.g. 08012345678"
            required
          />
        </label>
        <label>
          Role
          <select name="role">
            <option value="sales">Sales Representative</option>
            <option value="manager">Branch Manager</option>
          </select>
        </label>
        <label>
          Assigned branch
          <select name="branch" required>
            <option value="">Select branch</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Temporary password
          <input name="password" type="password" minLength={8} required />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button>Create account</button>
        </div>
      </form>
    </div>
  );
}

type ReceiptSettings = {
  company_name: string;
  owner_name: string;
  address: string;
  phone: string;
  email: string;
  receipt_footer: string;
};
const SMALL_NUMBERS = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS_WORDS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];
function amountInWords(value: number) {
  const chunk = (n: number) => {
    const words: string[] = [];
    if (n >= 100) {
      words.push(SMALL_NUMBERS[Math.floor(n / 100)], "Hundred");
      n %= 100;
    }
    if (n >= 20) {
      words.push(TENS_WORDS[Math.floor(n / 10)]);
      n %= 10;
    }
    if (n > 0) words.push(SMALL_NUMBERS[n]);
    return words.join(" ");
  };
  let n = Math.round(value);
  if (n === 0) return "Zero Naira Only";
  const parts: string[] = [];
  for (const [size, label] of [
    [1_000_000_000, "Billion"],
    [1_000_000, "Million"],
    [1_000, "Thousand"],
  ] as const) {
    if (n >= size) {
      parts.push(chunk(Math.floor(n / size)), label);
      n %= size;
    }
  }
  if (n) parts.push(chunk(n));
  return parts.join(" ") + " Naira Only";
}
function StandardReceipt({
  settings,
  receiptNo,
  date,
  payment,
  customer,
  issuedBy,
  items,
  subtotal,
  discount,
  total,
}: {
  settings: ReceiptSettings;
  receiptNo: string;
  date: string;
  payment: string;
  customer: string;
  issuedBy: string;
  items: { name: string; quantity: number; unit_price: number }[];
  subtotal: number;
  discount: number;
  total: number;
}) {
  return (
    <section className="receipt printable standard-receipt">
      <header className="invoice-header">
        <div className="invoice-logo-block">
          <img
            className="receipt-logo"
            src="/bidzy-logo.png"
            alt="Bidzy Computers Limited logo"
          />
          <div>
            <b>{settings.company_name || "Bidzy Computers Limited"}</b>
            <p>
              Laptops · Computers · Phones
              <br />
              Gadgets · Accessories · Computer Parts
            </p>
          </div>
        </div>
        <div className="invoice-title-block">
          <h2>SALES INVOICE</h2>
          <p>
            <span>Invoice No:</span> <b>{receiptNo}</b>
          </p>
          <p>
            <span>Date:</span> <b>{new Date(date).toLocaleString()}</b>
          </p>
        </div>
      </header>
      <section className="invoice-customer">
        <p>
          <span>Customer</span>
          <b>{customer || "Walk-in customer"}</b>
        </p>
        <p>
          <span>Payment method</span>
          <b>{payment}</b>
        </p>
        <p>
          <span>Issued by</span>
          <b>{issuedBy}</b>
        </p>
        {settings.owner_name && (
          <p>
            <span>Business owner</span>
            <b>{settings.owner_name}</b>
          </p>
        )}
      </section>
      <table className="invoice-table">
        <thead>
          <tr>
            <th>Qty</th>
            <th>Description</th>
            <th>Rate</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((x, i) => (
            <tr key={i}>
              <td>{x.quantity}</td>
              <td>{x.name}</td>
              <td>{money(x.unit_price)}</td>
              <td>{money(x.quantity * x.unit_price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="invoice-totals">
        <p>
          <span>Subtotal</span>
          <b>{money(subtotal)}</b>
        </p>
        {discount > 0 && (
          <p>
            <span>Discount</span>
            <b>− {money(discount)}</b>
          </p>
        )}
        <p className="invoice-grand">
          <span>TOTAL</span>
          <b>{money(total)}</b>
        </p>
      </section>
      <p className="invoice-words">
        <b>Amount in words:</b> <span>{amountInWords(total)}</span>
      </p>
      <section className="invoice-signatures">
        <div>
          <span>Customer's Signature</span>
          <i />
        </div>
        <div>
          <span>For: {settings.company_name || "Bidzy Computers Limited"}</span>
          <i />
        </div>
      </section>
      <footer className="invoice-footer">
        <div>
          <p>{settings.phone}</p>
          <p>{settings.email}</p>
        </div>
        <div>{settings.address && <p>{settings.address}</p>}</div>
      </footer>
      <p className="receipt-thanks">
        {settings.receipt_footer || "Thank you for your patronage."}
      </p>
    </section>
  );
}
function POS({ token, user }: { token: string; user: User }) {
  const { products, load } = useProducts(token),
    [customers, setCustomers] = useState<any[]>([]),
    [settings, setSettings] = useState<ReceiptSettings>({
      company_name: "Company Name",
      owner_name: "",
      address: "",
      phone: "",
      email: "",
      receipt_footer: "Thank you for your patronage.",
    }),
    [cart, setCart] = useState<CartItem[]>([]),
    [query, setQuery] = useState(""),
    [discount, setDiscount] = useState(0),
    [customerId, setCustomerId] = useState(""),
    [customerNameInput, setCustomerNameInput] = useState(""),
    [payment, setPayment] = useState("cash"),
    [receipt, setReceipt] = useState<any | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    request("/api/customers", token).then(setCustomers);
    request("/api/settings", token).then(setSettings);
  }, [token]);
  const add = (p: Product) =>
    setCart((c) => {
      const old = c.find((x) => x.id === p.id);
      return old
        ? c.map((x) =>
            x.id === p.id ? { ...x, qty: Math.min(x.qty + 1, x.stock) } : x,
          )
        : [...c, { ...p, qty: 1 }];
    });
  const subtotal = cart.reduce((s, x) => s + x.selling_price * x.qty, 0),
    total = Math.max(0, subtotal - discount);
  const customerName =
    customers.find((c) => String(c.id) === customerId)?.name ||
    customerNameInput.trim() ||
    "Walk-in customer";
  async function complete() {
    setError("");
    try {
      const result = await request("/api/sales", token, {
        method: "POST",
        body: JSON.stringify({
          customer_id: customerId ? Number(customerId) : null,
          customer_name: customerId ? "" : customerNameInput.trim(),
          discount,
          payment_method: payment,
          items: cart.map((x) => ({ product_id: x.id, quantity: x.qty })),
        }),
      });
      setReceipt(result);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (receipt)
    return (
      <div className="content complete">
        <div className="success no-print">✓</div>
        <h2 className="no-print">Sale completed</h2>
        <p className="no-print">
          {receipt.receipt_no} is saved and stock has been deducted.
        </p>
        <StandardReceipt
          settings={settings}
          receiptNo={receipt.receipt_no}
          date={receipt.created_at}
          payment={payment}
          customer={customerName}
          issuedBy={user.name}
          items={cart.map((x) => ({
            name: x.name,
            quantity: x.qty,
            unit_price: x.selling_price,
          }))}
          subtotal={subtotal}
          discount={discount}
          total={Number(receipt.total)}
        />
        <div className="receipt-buttons no-print">
          <button onClick={() => window.print()}>
            <Printer />
            Print invoice
          </button>
          <button
            onClick={() => {
              setReceipt(null);
              setCart([]);
              setDiscount(0);
              setCustomerId("");
              setCustomerNameInput("");
            }}
          >
            Start new sale
          </button>
        </div>
      </div>
    );
  return (
    <div className="content pos">
      <section className="panel catalogue">
        <Title
          t="Live product catalogue"
          p="Products and stock from the database"
        />
        <label className="search">
          <Search />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, SKU or category"
          />
        </label>
        <button className="link" onClick={load}>
          <RefreshCw /> Refresh products
        </button>
        <div className="products">
          {products
            .filter((p) =>
              (p.name + p.sku + p.category)
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .map((p) => (
              <button disabled={!p.stock || p.selling_price<=0} onClick={() => add(p)} key={p.id}>
                <i>
                  {p.category === "Laptops"
                    ? "▰"
                    : p.category === "Phones"
                      ? "▯"
                      : "◆"}
                </i>
                <span>
                  <small>{p.category}</small>
                  <b>{p.name}</b>
                  <em>{p.sku}</em>
                  <strong>{p.selling_price>0?money(p.selling_price):"Awaiting CEO price"}</strong>
                  <u className={p.stock <= p.reorder_level ? "low" : ""}>
                    {p.stock} in stock
                  </u>
                </span>
              </button>
            ))}
        </div>
      </section>
      <section className="panel cart">
        <Title t="Current sale" p={`${cart.length} product lines`} />
        {error && <div className="form-error">{error}</div>}
        <div className="sale-fields">
          <label>
            Customer
            <select
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                if (e.target.value) setCustomerNameInput("");
              }}
            >
              <option value="">Walk-in customer</option>
              {customers.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Customer name on invoice
            <input
              value={customerNameInput}
              disabled={Boolean(customerId)}
              maxLength={120}
              onChange={(e) => {
                setCustomerNameInput(e.target.value);
                if (e.target.value) setCustomerId("");
              }}
              placeholder="Type customer name or leave as walk-in"
            />
          </label>
          <label>
            Means of payment
            <select
              value={payment}
              onChange={(e) => setPayment(e.target.value)}
            >
              <option value="cash">Cash</option>
              <option value="transfer">Bank transfer</option>
              <option value="card">Card / POS</option>
            </select>
          </label>
        </div>
        <div className="cart-list">
          {cart.length === 0 ? (
            <div className="empty">
              <ShoppingCart />
              <b>Your cart is empty</b>
              <p>Choose products from the catalogue to begin.</p>
            </div>
          ) : (
            cart.map((x) => (
              <div className="cart-row" key={x.id}>
                <span>
                  <b>{x.name}</b>
                  <small>{money(x.selling_price)} each</small>
                </span>
                <div>
                  <button
                    onClick={() =>
                      setCart((c) =>
                        c.flatMap((i) =>
                          i.id === x.id
                            ? i.qty === 1
                              ? []
                              : [{ ...i, qty: i.qty - 1 }]
                            : [i],
                        ),
                      )
                    }
                  >
                    −
                  </button>
                  {x.qty}
                  <button
                    onClick={() =>
                      setCart((c) =>
                        c.map((i) =>
                          i.id === x.id
                            ? { ...i, qty: Math.min(i.stock, i.qty + 1) }
                            : i,
                        ),
                      )
                    }
                  >
                    +
                  </button>
                </div>
                <strong>{money(x.qty * x.selling_price)}</strong>
              </div>
            ))
          )}
        </div>
        <div className="totals">
          <p>
            <span>Subtotal</span>
            <b>{money(subtotal)}</b>
          </p>
          <label>
            <span>Discount amount (₦)</span>
            <input
              type="number"
              min="0"
              step="1"
              value={discount}
              onChange={(e) => setDiscount(Math.max(0, +e.target.value))}
            />
          </label>
          <p className="grand">
            <span>Total</span>
            <b>{money(total)}</b>
          </p>
        </div>
        <button
          className="checkout"
          disabled={!cart.length || discount > subtotal}
          onClick={complete}
        >
          Complete sale · {money(total)}
        </button>
      </section>
    </div>
  );
}
function Customers({ token, user }: { token: string; user: User }) {
  const canEdit = user.role !== "manager";
  const [rows, setRows] = useState<any[]>([]),
    [show, setShow] = useState(false),
    [edit, setEdit] = useState<any | null>(null),
    [query, setQuery] = useState(""),
    [error, setError] = useState("");
  const load = () =>
    request("/api/customers", token)
      .then(setRows)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [token]);
  return (
    <div className="content">
      <div className="toolbar">
        <div>
          <button className="selected">
            All customers <b>{rows.length}</b>
          </button>
        </div>
        {canEdit && (
          <button className="primary" onClick={() => setShow(true)}>
            <Users />
            Add customer
          </button>
        )}
      </div>
      <section className="panel inventory">
        <label className="search">
          <Search />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer name, phone or email…"
          />
        </label>
        {error && <div className="form-error">{error}</div>}
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th>Email</th>
              {canEdit && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((c) =>
                (c.name + c.phone + c.email)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((c) => (
                <tr key={c.id}>
                  <td>
                    <b>{c.name}</b>
                  </td>
                  <td>{c.phone || "—"}</td>
                  <td>{c.email || "—"}</td>
                  {canEdit && (
                    <td>
                      <button
                        className="table-action"
                        onClick={() => setEdit(c)}
                      >
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="empty-note">
            No customers yet. Add the first customer using the button above.
          </p>
        )}
      </section>
      {canEdit && (show || edit) && (
        <CustomerModal
          token={token}
          customer={edit}
          close={() => {
            setShow(false);
            setEdit(null);
          }}
          saved={() => {
            setShow(false);
            setEdit(null);
            load();
          }}
        />
      )}
    </div>
  );
}
function CustomerModal({
  token,
  customer,
  close,
  saved,
}: {
  token: string;
  customer: any | null;
  close: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await request(
        customer ? `/api/customers/${customer.id}` : "/api/customers",
        token,
        {
          method: customer ? "PUT" : "POST",
          body: JSON.stringify({
            name: f.get("name"),
            phone: f.get("phone"),
            email: f.get("email"),
          }),
        },
      );
      saved();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="modal-back">
      <form className="modal compact" onSubmit={submit}>
        <button type="button" className="modal-x" onClick={close}>
          <X />
        </button>
        <small>CUSTOMER RECORD</small>
        <h2>{customer ? "Edit customer" : "Add customer"}</h2>
        {error && <div className="form-error">{error}</div>}
        <label>
          Full name or company
          <input name="name" defaultValue={customer?.name || ""} required />
        </label>
        <label>
          Phone number
          <input name="phone" defaultValue={customer?.phone || ""} />
        </label>
        <label>
          Email address
          <input
            name="email"
            type="email"
            defaultValue={customer?.email || ""}
          />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button>Save customer</button>
        </div>
      </form>
    </div>
  );
}

function Adjustments({ token, user }: { token: string; user: User }) {
  const { products, load: loadProducts } = useProducts(token),
    [rows, setRows] = useState<any[]>([]),
    [show, setShow] = useState(false),
    [error, setError] = useState("");
  const load = () =>
    request("/api/stock-adjustments", token)
      .then(setRows)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [token]);
  return (
    <div className="content">
      <div className="welcome">
        <div>
          <small>CONTROLLED STOCK MOVEMENT</small>
          <h2>Stock adjustments</h2>
          <p>Record every quantity change with a reason and audit note.</p>
        </div>
        <button onClick={() => setShow(true)}>
          <Activity />
          New adjustment
        </button>
      </div>
      <section className="panel inventory">
        {error && <div className="form-error">{error}</div>}
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Product</th>
              <th>Change</th>
              <th>Reason</th>
              <th>Recorded by</th>
              <th>Note</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>{new Date(a.created_at).toLocaleString()}</td>
                <td>
                  <b>{a.product}</b>
                </td>
                <td>
                  <em
                    className={a.quantity_change >= 0 ? "stock" : "low-stock"}
                  >
                    {a.quantity_change > 0 ? "+" : ""}
                    {a.quantity_change}
                  </em>
                </td>
                <td>{a.reason}</td>
                <td>{a.user}</td>
                <td>{a.note || "—"}</td>
                <td>
                  {a.photo_url ? (
                    <a
                      className="evidence-link"
                      href={a.photo_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View photo
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="empty-note">
            No manual adjustments have been recorded.
          </p>
        )}
      </section>
      {show && (
        <AdjustmentModal
          token={token}
          products={products}
          close={() => setShow(false)}
          saved={() => {
            setShow(false);
            load();
            loadProducts();
          }}
        />
      )}
    </div>
  );
}
function AdjustmentModal({
  token,
  products,
  close,
  saved,
}: {
  token: string;
  products: Product[];
  close: () => void;
  saved: () => void;
}) {
  const [reason, setReason] = useState("received"),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    let quantity = Math.abs(Number(f.get("quantity")));
    if (reason === "damaged" || reason === "correction_remove")
      quantity = -quantity;
    const apiReason = reason === "correction_remove" ? "correction" : reason;
    try {
      const result = await request("/api/stock-adjustments", token, {
        method: "POST",
        body: JSON.stringify({
          product_id: Number(f.get("product")),
          quantity_change: quantity,
          reason: apiReason,
          note: f.get("note"),
        }),
      });
      const photo = f.get("photo") as File;
      if (photo?.size) {
        const upload = new FormData();
        upload.append("photo", photo);
        await request(`/api/stock-adjustments/${result.id}/photo`, token, {
          method: "POST",
          body: upload,
        });
      }
      saved();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="modal-back">
      <form className="modal compact" onSubmit={submit}>
        <button type="button" className="modal-x" onClick={close}>
          <X />
        </button>
        <small>INVENTORY CONTROL</small>
        <h2>Record stock adjustment</h2>
        {error && <div className="form-error">{error}</div>}
        <label>
          Product
          <select name="product" required>
            {products.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name} · {p.stock} currently
              </option>
            ))}
          </select>
        </label>
        <label>
          Reason
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="received">Stock received (+)</option>
            <option value="returned">Customer return (+)</option>
            <option value="damaged">Damaged / missing (-)</option>
            <option value="correction">Count correction add (+)</option>
            <option value="correction_remove">
              Count correction remove (-)
            </option>
          </select>
        </label>
        <label>
          Quantity
          <input name="quantity" type="number" min="1" required />
        </label>
        <label>
          Note
          <input
            name="note"
            placeholder="Invoice, reason, or explanation"
            required
          />
        </label>
        <label>
          Evidence photo (optional)
          <input
            name="photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
          />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button>Save adjustment</button>
        </div>
      </form>
    </div>
  );
}

function Reports({ token, user }: { token: string; user: User }) {
  const today = new Date().toISOString().slice(0, 10),
    [start, setStart] = useState(today),
    [end, setEnd] = useState(today),
    [report, setReport] = useState<any | null>(null),
    [sales, setSales] = useState<any[]>([]),
    [query, setQuery] = useState(""),
    [scope, setScope] = useState<"mine" | "branch">("mine"),
    [detail, setDetail] = useState<any | null>(null),
    [error, setError] = useState("");
  async function run() {
    setError("");
    try {
      const own = user.role === "manager" && scope === "mine";
      const [r, s] = await Promise.all([
        request(
          `/api/reports/range?start_date=${start}&end_date=${end}&own=${own}`,
          token,
        ),
        request(`/api/sales?start_date=${start}&end_date=${end}&own=${own}`, token),
      ]);
      setReport(r);
      setSales(s);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    run();
  }, [scope]);
  const visibleSales = sales.filter((s) =>
    [
      s.receipt_no,
      s.customer,
      s.sales_rep,
      s.sales_role,
      s.branch,
      s.payment_method,
    ].some((value) =>
      String(value || "")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    ),
  );
  async function openSale(id: number) {
    try {
      setDetail(await request(`/api/sales/${id}`, token));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function excel() {
    const rows = [
      ["BIDZY COMPUTERS LIMITED — SALES REPORT"],
      [`Period: ${start} to ${end}`],
      [],
      [
        "Invoice",
        "Date",
        "Customer",
        "Branch",
        "User",
        "Role",
        "Payment",
        "Total",
      ],
      ...visibleSales.map((s) => [
        s.receipt_no,
        new Date(s.created_at).toLocaleString(),
        s.customer,
        s.branch,
        s.sales_rep,
        s.sales_role,
        s.payment_method,
        Number(s.total),
      ]),
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = [
      { wch: 25 },
      { wch: 22 },
      { wch: 24 },
      { wch: 22 },
      { wch: 24 },
      { wch: 22 },
      { wch: 15 },
      { wch: 16 },
    ];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Sales Report");
    XLSX.writeFile(book, `bidzy-sales-${start}-to-${end}.xlsx`);
  }
  async function pdf() {
    const doc = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
      }),
      pageWidth = doc.internal.pageSize.getWidth(),
      pdfMoney = (value: number) =>
        `NGN ${Number(value || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    doc.setFillColor(11, 47, 122);
    doc.rect(0, 0, pageWidth, 38, "F");
    try {
      const logo = await new Promise<string>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) return reject(new Error("Logo unavailable"));
          context.drawImage(image, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        };
        image.onerror = () => reject(new Error("Logo unavailable"));
        image.src = "/bidzy-logo.png";
      });
      doc.addImage(logo, "PNG", 14, 7, 32, 20);
    } catch {}
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text("BIDZY COMPUTERS LIMITED", 51, 15);
    doc.setFontSize(12);
    doc.text("SALES REPORT", 51, 23);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 51, 30);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("REPORTING PERIOD", pageWidth - 14, 15, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.text(`${start}  to  ${end}`, pageWidth - 14, 23, { align: "right" });
    doc.setFillColor(244, 119, 33);
    doc.rect(0, 38, pageWidth, 2, "F");
    const cards = [
        ["REVENUE", pdfMoney(report?.revenue)],
        ["TRANSACTIONS", String(report?.transactions || 0)],
        ["GROSS PROFIT", pdfMoney(report?.gross_profit)],
        ["DISCOUNTS", pdfMoney(report?.discounts)],
      ],
      cardWidth = (pageWidth - 38) / 4;
    cards.forEach(([label, value], index) => {
      const x = 14 + index * (cardWidth + 3);
      doc.setFillColor(242, 245, 252);
      doc.roundedRect(x, 45, cardWidth, 17, 2, 2, "F");
      doc.setTextColor(90, 100, 120);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.text(label, x + 4, 51);
      doc.setTextColor(11, 47, 122);
      doc.setFontSize(10);
      doc.text(value, x + 4, 58);
    });
    autoTable(doc, {
      startY: 68,
      margin: { left: 10, right: 10, bottom: 14 },
      head: [
        [
          "Invoice",
          "Date",
          "Customer",
          "Branch",
          "User",
          "Role",
          "Payment",
          "Total",
        ],
      ],
      body: visibleSales.map((s) => [
        s.receipt_no,
        new Date(s.created_at).toLocaleString(),
        s.customer,
        s.branch,
        s.sales_rep,
        s.sales_role,
        s.payment_method,
        pdfMoney(Number(s.total)),
      ]),
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.5,
        cellPadding: 2.2,
        textColor: [38, 48, 68],
        lineColor: [215, 222, 235],
        lineWidth: 0.15,
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: [11, 47, 122],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        halign: "left",
      },
      alternateRowStyles: { fillColor: [246, 248, 252] },
      columnStyles: {
        0: { cellWidth: 37 },
        1: { cellWidth: 31 },
        2: { cellWidth: 35 },
        3: { cellWidth: 31 },
        4: { cellWidth: 33 },
        5: { cellWidth: 31 },
        6: { cellWidth: 20 },
        7: { cellWidth: 31, halign: "right" },
      },
      didDrawPage: () => {
        const height = doc.internal.pageSize.getHeight();
        doc.setDrawColor(244, 119, 33);
        doc.line(10, height - 10, pageWidth - 10, height - 10);
        doc.setFontSize(7);
        doc.setTextColor(100);
        doc.text(
          "Bidzy Computers Limited — Confidential sales report",
          10,
          height - 6,
        );
        doc.text(`Page ${doc.getNumberOfPages()}`, pageWidth - 10, height - 6, {
          align: "right",
        });
      },
    });
    doc.save(`bidzy-sales-report-${start}-to-${end}.pdf`);
  }
  return (
    <div className="content">
      <section className="panel report-filter">
        {user.role === "manager" && (
          <div className="toolbar report-scope">
            <div>
              <button
                className={scope === "mine" ? "selected" : ""}
                onClick={() => setScope("mine")}
              >
                My sales
              </button>
              <button
                className={scope === "branch" ? "selected" : ""}
                onClick={() => setScope("branch")}
              >
                All branch sales
              </button>
            </div>
          </div>
        )}
        <div>
          <label>
            From
            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <button className="primary" onClick={run}>
            Generate report
          </button>
          <button
            className="export-btn"
            onClick={excel}
            disabled={!visibleSales.length}
          >
            Download Excel
          </button>
          <button
            className="export-btn"
            onClick={pdf}
            disabled={!visibleSales.length}
          >
            Save as PDF
          </button>
        </div>
      </section>
      {error && <div className="form-error">{error}</div>}
      {report && (
        <div className="metrics report-metrics">
          <Metric
            t="Revenue"
            v={money(Number(report.revenue))}
            n="Total after discounts"
          />
          <Metric
            t="Transactions"
            v={String(report.transactions)}
            n="Completed sales"
          />
          <Metric
            t="Gross profit"
            v={money(Number(report.gross_profit))}
            n="Revenue less item cost"
          />
          <Metric
            t="Discounts"
            v={money(Number(report.discounts))}
            n="Total discounts given"
          />
        </div>
      )}
      <section className="panel inventory report-table">
        <Title
          t="Sales and invoices"
          p="Search, select, view, and reprint saved invoices"
        />
        <label className="search report-search">
          <Search />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice, customer, branch, user, role, or payment…"
          />
        </label>
        <table>
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Date</th>
              <th>Customer</th>
              <th>Branch</th>
              <th>User</th>
              <th>Role</th>
              <th>Payment</th>
              <th>Total</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {visibleSales.map((s) => (
              <tr key={s.id}>
                <td>
                  <b>{s.receipt_no}</b>
                </td>
                <td>{new Date(s.created_at).toLocaleString()}</td>
                <td>{s.customer}</td>
                <td>{s.branch}</td>
                <td>{s.sales_rep}</td>
                <td>{s.sales_role}</td>
                <td>{s.payment_method}</td>
                <td>
                  <b>{money(Number(s.total))}</b>
                </td>
                <td>
                  <button
                    className="table-action"
                    onClick={() => openSale(s.id)}
                  >
                    Invoice
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visibleSales.length && (
          <p className="empty-note">
            {query
              ? "No matching invoice was found."
              : "No sales in this date range."}
          </p>
        )}
      </section>
      {detail && (
        <ReceiptModal
          sale={detail}
          token={token}
          close={() => setDetail(null)}
        />
      )}
    </div>
  );
}
function ReceiptModal({
  sale,
  token,
  close,
}: {
  sale: any;
  token: string;
  close: () => void;
}) {
  const [settings, setSettings] = useState<ReceiptSettings>({
    company_name: "Company Name",
    owner_name: "",
    address: "",
    phone: "",
    email: "",
    receipt_footer: "Thank you for your patronage.",
  });
  useEffect(() => {
    request("/api/settings", token).then(setSettings);
  }, [token]);
  return (
    <div className="modal-back receipt-modal">
      <section className="modal">
        <button className="modal-x no-print" onClick={close}>
          <X />
        </button>
        <StandardReceipt
          settings={settings}
          receiptNo={sale.receipt_no}
          date={sale.created_at}
          payment={sale.payment_method}
          customer={sale.customer}
          issuedBy={sale.sales_rep}
          items={sale.items.map((x: any) => ({
            name: x.name,
            quantity: x.quantity,
            unit_price: Number(x.unit_price),
          }))}
          subtotal={Number(sale.subtotal)}
          discount={Number(sale.discount)}
          total={Number(sale.total)}
        />
        <div className="receipt-buttons no-print">
          <button onClick={() => window.print()}>
            <Printer />
            Print invoice
          </button>
          <button onClick={close}>Close</button>
        </div>
      </section>
    </div>
  );
}
function BackupRecovery({ token }: { token: string }) {
  const [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [location, setLocation] = useState<{folder: string; count: number; latest: string | null} | null>(null);
  useEffect(() => {
    request("/api/admin/backup/location", token).then(setLocation).catch(() => {});
  }, [token]);
  async function openFolder() {
    setError("");
    try {
      await request("/api/admin/backup/open-folder", token, { method: "POST" });
      setLocation(await request("/api/admin/backup/location", token));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function download() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/backup", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || "Backup failed");
      }
      const blob = await response.blob(),
        disposition = response.headers.get("content-disposition") || "",
        name =
          disposition.match(/filename="?([^";]+)"?/)?.[1] ||
          `Bidzy-Backup-${new Date().toISOString().slice(0, 10)}.bidzybackup`,
        url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      setMessage(
        "Backup downloaded successfully. Keep it in a safe external location.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    if (!file) return setError("Select a .bidzybackup file first.");
    if (
      !confirm("Restore this backup? Current local records will be replaced.")
    )
      return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("backup", file);
      const result = await request("/api/admin/restore", token, {
        method: "POST",
        body,
      });
      setMessage(result.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="content backup-page">
      <div className="welcome">
        <div>
          <small>CEO ONLY</small>
          <h2>Backup and recovery</h2>
          <p>
            Save the complete local database and uploaded evidence as one
            verified backup file.
          </p>
        </div>
      </div>
      {message && <div className="form-success">{message}</div>}
      {error && <div className="form-error">{error}</div>}
      <div className="backup-grid">
        <section className="panel backup-card">
          <i><HardDrive /></i>
          <h3>Find automatic backups</h3>
          <p>Open the actual folder on this laptop in Windows File Explorer. No need to find hidden AppData folders.</p>
          <button className="primary" onClick={openFolder}>Open backup folder</button>
          {location && <p>{location.count} automatic backup{location.count === 1 ? "" : "s"} on this laptop. {location.latest ? "Latest: " + location.latest : "None created yet."}</p>}
        </section>
        <section className="panel backup-card">
          <i>
            <Download />
          </i>
          <h3>Create a full backup</h3>
          <p>
            Download products, sales, customers, staff records, settings, and
            uploaded images.
          </p>
          <button className="primary" onClick={download} disabled={busy}>
            {busy ? "Working…" : "Download backup"}
          </button>
        </section>
        <section className="panel backup-card danger">
          <i>
            <Upload />
          </i>
          <h3>Restore a backup</h3>
          <p>
            Use only a trusted Bidzy backup file. Restart the application after
            restoration.
          </p>
          <input
            type="file"
            accept=".bidzybackup"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          <button
            className="export-btn"
            onClick={restore}
            disabled={busy || !file}
          >
            Restore selected backup
          </button>
        </section>
      </div>
    </div>
  );
}
function MyProfile({
  token,
  user,
  updated,
}: {
  token: string;
  user: User;
  updated: (user: User) => void;
}) {
  const [error, setError] = useState(""),
    [message, setMessage] = useState("");
  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const photo = form.get("photo") as File;
    if (!photo?.size) return setError("Choose a picture first.");
    try {
      const result = await request("/api/auth/photo", token, {
        method: "POST",
        body: form,
      });
      updated({ ...user, photo_url: result.photo_url });
      setMessage("Profile picture updated successfully.");
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form=e.currentTarget,data=new FormData(form),current=String(data.get("current_password")||""),next=String(data.get("new_password")||""),confirm=String(data.get("confirm_password")||"");
    if(next.length<8)return setError("New password must contain at least 8 characters.");
    if(next!==confirm)return setError("New passwords do not match.");
    try {
      await request("/api/auth/change-password",token,{method:"POST",body:JSON.stringify({current_password:current,new_password:next})});
      form.reset();setError("");setMessage("CEO password changed and saved securely to the company cloud.");
    } catch(e) {setError((e as Error).message);}
  }
  return (
    <div className="content profile-page">
      <section className="panel profile-card">
        <div className="profile-photo">
          {user.photo_url ? (
            <img src={user.photo_url} alt={`${user.name} profile`} />
          ) : (
            <span>
              {user.name
                .split(" ")
                .map((x) => x[0])
                .join("")
                .slice(0, 2)}
            </span>
          )}
        </div>
        <div>
          <small>MY ACCOUNT</small>
          <h2>{user.name}</h2>
          <p>
            {user.role === "admin"
              ? "CEO / Administrator"
              : user.role === "manager"
                ? "Branch Manager"
                : "Sales Representative"}{" "}
            · {user.branch_name}
          </p>
        </div>
      </section>
      <form className="panel profile-upload" onSubmit={upload}>
        <h3>Profile picture</h3>
        <p>Upload a clear JPG, PNG, or WebP image up to 5 MB.</p>
        {message && <div className="form-success">{message}</div>}
        {error && <div className="form-error">{error}</div>}
        <input
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          required
        />
        <button className="primary">Upload picture</button>
      </form>
      {user.role==="admin" && <form className="panel profile-upload" onSubmit={changePassword}>
        <h3>Change CEO password</h3>
        <p>The password is saved as a secure hash in Cloudflare so an approved new owner laptop can sign in during ownership transfer.</p>
        <label>Current password<input name="current_password" type="password" autoComplete="current-password" required /></label>
        <label>New password<input name="new_password" type="password" minLength={8} autoComplete="new-password" required /></label>
        <label>Confirm new password<input name="confirm_password" type="password" minLength={8} autoComplete="new-password" required /></label>
        <button className="primary">Change and synchronize password</button>
      </form>}
    </div>
  );
}
function CompanySettings({
  token,
  user,
  updated,
}: {
  token: string;
  user: User;
  updated: (user: User) => void;
}) {
  const [data, setData] = useState<any | null>(null),
    [profileName, setProfileName] = useState(user.name),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    request("/api/settings", token)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [token]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    try {
      await request("/api/settings", token, {
        method: "PUT",
        body: JSON.stringify(data),
      });
      const profile = await request("/api/auth/profile", token, {
        method: "PATCH",
        body: JSON.stringify({ name: profileName }),
      });
      updated(profile);
      setMessage("Profile, company, and invoice settings saved successfully.");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!data)
    return (
      <div className="content">
        <p>Loading settings…</p>
      </div>
    );
  return (
    <div className="content settings-page">
      <div className="welcome">
        <div>
          <small>PROFILE AND COMPANY DETAILS</small>
          <h2>Account, company and invoice settings</h2>
          <p>
            Your account name controls the greeting and shows who is currently
            signed in.
          </p>
        </div>
      </div>
      <form className="panel settings-form" onSubmit={submit}>
        <div className="settings-brand">
          <img src="/bidzy-logo.png" alt="Current company logo" />
          <span>
            <b>Current invoice logo</b>
            <small>This logo appears on all new and reprinted invoices.</small>
          </span>
        </div>
        {message && <div className="form-success">{message}</div>}
        {error && <div className="form-error">{error}</div>}
        <section className="settings-section">
          <h3>Signed-in account</h3>
          <p>
            Change this name to update the time-based greeting, header, sidebar,
            and invoices issued by this account.
          </p>
          <label>
            Admin display name
            <input
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              required
            />
          </label>
          <label>
            Login phone or email
            <input value={user.email} disabled />
          </label>
        </section>
        <section className="settings-section">
          <h3>Company and invoice identity</h3>
          <div className="form-grid">
            <label>
              Company name
              <input
                value={data.company_name}
                onChange={(e) =>
                  setData({ ...data, company_name: e.target.value })
                }
                required
              />
            </label>
            <label>
              Owner name
              <input
                value={data.owner_name || ""}
                onChange={(e) =>
                  setData({ ...data, owner_name: e.target.value })
                }
                placeholder="Name of the business owner"
              />
            </label>
            <label>
              Business phone
              <input
                value={data.phone}
                onChange={(e) => setData({ ...data, phone: e.target.value })}
              />
            </label>
            <label>
              Business email
              <input
                type="email"
                value={data.email}
                onChange={(e) => setData({ ...data, email: e.target.value })}
              />
            </label>
            <label>
              Business address
              <input
                value={data.address}
                onChange={(e) => setData({ ...data, address: e.target.value })}
              />
            </label>
          </div>
          <label>
            Invoice footer
            <textarea
              value={data.receipt_footer}
              onChange={(e) =>
                setData({ ...data, receipt_footer: e.target.value })
              }
            />
          </label>
          <label className="check-setting">
            <input
              type="checkbox"
              checked={data.low_stock_email}
              onChange={(e) =>
                setData({ ...data, low_stock_email: e.target.checked })
              }
            />
            <span>
              <b>Low-stock notifications</b>
              <small>
                Keep alerts enabled for products at their reorder level.
              </small>
            </span>
          </label>
        </section>
        <button className="primary">Save profile and settings</button>
      </form>
    </div>
  );
}
function Devices({ token }: { token: string }) {
  const [devices, setDevices] = useState<any[]>([]),
    [branches, setBranches] = useState<Branch[]>([]),
    [assigned, setAssigned] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  async function load() {
    try {
      const [cloud, branchRows] = await Promise.all([
        request("/api/cloud/devices", token),
        request("/api/branches", token),
      ]);
      setDevices(cloud.devices);
      setBranches(branchRows);
      setAssigned((current) =>
        Object.fromEntries(
          cloud.devices.map((d: any) => [
            d.device_id,
            current[d.device_id] || (d.branch !== "Unassigned" ? d.branch : ""),
          ]),
        ),
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [token]);
  async function change(deviceId: string, status: "approved" | "disabled") {
    const branch = assigned[deviceId] || "";
    if (status === "approved" && !branch)
      return setError("Select the laptop branch before approval.");
    setBusy(deviceId);
    try {
      await request(
        `/api/cloud/devices/${encodeURIComponent(deviceId)}`,
        token,
        { method: "PATCH", body: JSON.stringify({ status, branch }) },
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="content devices-page">
      <div className="welcome">
        <div>
          <small>CEO SECURITY CONTROL</small>
          <h2>Registered laptops</h2>
          <p>
            Match the six-digit activation code, assign a branch, and approve
            the installation.
          </p>
        </div>
      </div>
      {error && <div className="form-error">{error}</div>}
      <section className="panel inventory device-table">
        <Title
          t="Device approvals"
          p="New installations remain blocked until the CEO approves them"
        />
        <table>
          <thead>
            <tr>
              <th>Computer</th>
              <th>Activation code</th>
              <th>Branch</th>
              <th>System</th>
              <th>Version</th>
              <th>Last seen</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.device_id}>
                <td>
                  <b>{d.device_name || "Unnamed laptop"}</b>
                  <small className="device-id">{d.device_id}</small>
                </td>
                <td>
                  <strong className="activation-code">
                    {d.activation_code || "Legacy device"}
                  </strong>
                </td>
                <td>
                  {d.status === "pending" ? (
                    <select
                      value={assigned[d.device_id] || ""}
                      onChange={(e) =>
                        setAssigned({
                          ...assigned,
                          [d.device_id]: e.target.value,
                        })
                      }
                    >
                      <option value="">Select branch</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.name}>
                          {branch.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    d.branch || "Unassigned"
                  )}
                </td>
                <td>{d.architecture || "Unknown"}</td>
                <td>{d.app_version || "—"}</td>
                <td>
                  {d.last_seen
                    ? new Date(d.last_seen + "Z").toLocaleString()
                    : "—"}
                </td>
                <td>
                  <span className={`device-state ${d.status}`}>{d.status}</span>
                </td>
                <td>
                  <div className="device-actions">
                    {d.status === "approved" ? (
                      <button
                        className="device-disable"
                        disabled={busy === d.device_id}
                        onClick={() => change(d.device_id, "disabled")}
                      >
                        Disable
                      </button>
                    ) : (
                      <>
                        <button
                          className="device-approve"
                          disabled={
                            busy === d.device_id || !assigned[d.device_id]
                          }
                          onClick={() => change(d.device_id, "approved")}
                        >
                          <ShieldCheck />
                          Approve
                        </button>
                        {d.status === "pending" && (
                          <button
                            className="device-disable"
                            disabled={busy === d.device_id}
                            onClick={() => change(d.device_id, "disabled")}
                          >
                            Reject
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!devices.length && (
          <p className="empty-note">No laptop has requested access yet.</p>
        )}
      </section>
    </div>
  );
}
function Module({ page }: { page: Page }) {
  return (
    <div className="content">
      <section className="panel module">
        <i>{icon(page)}</i>
        <h2>{page}</h2>
        <p>This module is available from the navigation.</p>
      </section>
    </div>
  );
}
function icon(p: Page) {
  return {
    Dashboard: <LayoutDashboard />,
    "Point of Sale": <ShoppingCart />,
    Inventory: <Boxes />,
    "Cloud Overview": <Activity />,
    Devices: <Laptop />,
    Customers: <Users />,
    Debts: <Activity />,
    Branches: <Boxes />,
    "Staff & Access": <Users />,
    Reports: <BarChart3 />,
    "Stock Adjustments": <Activity />,
    "Backup & Recovery": <HardDrive />,
    "My Profile": <Users />,
    Settings: <Settings />,
  }[p];
}
function CloudOverview({ token }: { token: string }) {
  const today = new Date().toISOString().slice(0, 10),
    month = `${today.slice(0, 8)}01`,
    [start, setStart] = useState(month),
    [end, setEnd] = useState(today),
    [data, setData] = useState<any | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError("");
    try {
      setData(
        await request(
          `/api/cloud/overview?start_date=${start}&end_date=${end}`,
          token,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 60000);
    return () => window.clearInterval(timer);
  }, []);
  function excel() {
    if (!data) return;
    const book = XLSX.utils.book_new(),
      sales = XLSX.utils.json_to_sheet(data.sales),
      inventory = XLSX.utils.json_to_sheet(data.inventory),
      devices = XLSX.utils.json_to_sheet(data.devices);
    XLSX.utils.book_append_sheet(book, sales, "Branch Sales");
    XLSX.utils.book_append_sheet(book, inventory, "Consolidated Inventory");
    XLSX.utils.book_append_sheet(book, devices, "Devices");
    XLSX.writeFile(book, `bidzy-cloud-report-${start}-to-${end}.xlsx`);
  }
  const inventoryValue = (data?.inventory || []).reduce(
    (sum: number, p: any) => sum + Number(p.stock) * Number(p.selling_price),
    0,
  );
  return (
    <div className="content cloud-page">
      <section className="panel report-filter">
        <div>
          <label>
            From
            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <button className="primary" onClick={load} disabled={busy}>
            {busy ? "Refreshing…" : "Refresh cloud data"}
          </button>
          <button className="export-btn" onClick={excel} disabled={!data}>
            Download Excel
          </button>
        </div>
      </section>
      {error && <div className="form-error">{error}</div>}
      {data && (
        <>
          <div className="metrics report-metrics">
            <Metric
              t="Cloud revenue"
              v={money(Number(data.summary.revenue))}
              n={`${data.summary.transactions} transactions`}
            />
            <Metric
              t="Stock value"
              v={money(inventoryValue)}
              n="All synchronized branches"
            />
            <Metric
              t="Product lines"
              v={String(data.inventory.length)}
              n="Branch-specific records"
            />
            <Metric
              t="Connected devices"
              v={String(data.devices.length)}
              n="Laptops reporting activity"
            />
          </div>
          <section className="panel inventory cloud-table">
            <Title
              t="Consolidated branch inventory"
              p="Automatically calculated from opening stock, sales, returns and adjustments"
            />
            <table>
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>Product</th>
                  <th>SKU</th>
                  <th>Category</th>
                  <th>Stock</th>
                  <th>Unit value</th>
                  <th>Total value</th>
                  <th>Last update</th>
                </tr>
              </thead>
              <tbody>
                {data.inventory.map((p: any) => (
                  <tr key={`${p.branch}-${p.sku}`}>
                    <td>
                      <b>{p.branch}</b>
                    </td>
                    <td>{p.name}</td>
                    <td>
                      <code>{p.sku}</code>
                    </td>
                    <td>{p.category}</td>
                    <td>
                      <em
                        className={
                          Number(p.stock) <= Number(p.reorder_level)
                            ? "low-stock"
                            : "stock"
                        }
                      >
                        {p.stock} units
                      </em>
                    </td>
                    <td>{money(Number(p.selling_price))}</td>
                    <td>
                      <b>{money(Number(p.stock) * Number(p.selling_price))}</b>
                    </td>
                    <td>
                      {p.last_update
                        ? new Date(p.last_update + "Z").toLocaleString()
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.inventory.length && (
              <p className="empty-note">
                No branch products have synchronized yet.
              </p>
            )}
          </section>
          <section className="panel inventory cloud-table">
            <Title
              t="Recent synchronized sales"
              p="Issued by branch managers and sales representatives"
            />
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Invoice</th>
                  <th>Branch</th>
                  <th>Issued by</th>
                  <th>Role</th>
                  <th>Payment</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.sales.map((s: any) => (
                  <tr key={s.event_id}>
                    <td>{new Date(s.sold_at).toLocaleString()}</td>
                    <td>{s.invoice_no}</td>
                    <td>{s.branch}</td>
                    <td>
                      <b>{s.user}</b>
                    </td>
                    <td>
                      {s.role === "manager"
                        ? "Branch Manager"
                        : s.role === "admin"
                          ? "CEO / Administrator"
                          : "Sales Representative"}
                    </td>
                    <td>{s.payment_method}</td>
                    <td>
                      <b>{money(Number(s.total))}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.sales.length && (
              <p className="empty-note">
                No sales have synchronized in this period.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
function installCheckoutGuard() {
  let bypass = false;
  document.addEventListener(
    "click",
    (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
        ".checkout",
      );
      if (!button || button.disabled || bypass) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const layer = document.createElement("div");
      layer.className = "action-layer";
      layer.innerHTML =
        '<section class="action-dialog" role="alertdialog" aria-modal="true" aria-labelledby="action-title"><small>ACTION</small><h2 id="action-title">Do you want to complete this sale?</h2><p>Stock will be deducted and an invoice will be generated.</p><div><button type="button" data-answer="no">No</button><button type="button" data-answer="yes">Yes, complete sale</button></div></section>';
      document.body.appendChild(layer);
      layer.querySelector<HTMLButtonElement>('[data-answer="no"]')?.focus();
      layer.addEventListener("click", (answer) => {
        const choice = (
          answer.target as HTMLElement
        ).closest<HTMLButtonElement>("[data-answer]");
        if (!choice) return;
        layer.remove();
        if (choice.dataset.answer === "yes") {
          bypass = true;
          button.click();
          bypass = false;
        }
      });
    },
    true,
  );
}
installCheckoutGuard();
createRoot(document.getElementById("root")!).render(
  <>
    <App />
    <NewYearGreeting />
  </>,
);
