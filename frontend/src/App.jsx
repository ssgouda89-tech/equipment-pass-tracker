import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import {
  Home,
  Package,
  History,
  User,
  Plus,
  QrCode,
  Bell,
  LogOut,
  ArrowLeftRight,
  RotateCcw,
  Check,
  X,
  Search,
  Trash2,
  Edit3,
  ScanLine,
  Download,
  Printer,
  Copy,
  AlertTriangle,
  Clock,
  CheckCheck,
  ChevronRight,
} from "lucide-react";
import api, { setUnauthorizedHandler } from "./api";
import Auth from "./components/Auth";
import Scanner from "./components/Scanner";

const formatDate = (s) => {
  if (!s) return "";
  const iso = s.includes("T") ? s : `${s.replace(" ", "T")}${s.includes("Z") ? "" : "Z"}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

const initials = (s = "") =>
  s
    .trim()
    .split(/\s+/)
    .map((x) => x[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "?";

const statusInfo = (item) => {
  if (item.pending_return_id) return { label: "Return pending", cls: "pending" };
  if (item.pending_transfer_id) return { label: "Transfer pending", cls: "pending" };
  if (item.current_holder_id === item.owner_id) return { label: "With owner", cls: "owner" };
  return { label: "With user", cls: "user" };
};

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [page, setPage] = useState("home");
  const [historyTab, setHistoryTab] = useState("incoming");
  const [equipment, setEquipment] = useState([]);
  const [inbox, setInbox] = useState([]);
  const [outbox, setOutbox] = useState([]);
  const [returnsInbox, setReturnsInbox] = useState([]);
  const [returnsOutbox, setReturnsOutbox] = useState([]);
  const [activity, setActivity] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [selected, setSelected] = useState(null);
  const [itemHistory, setItemHistory] = useState([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [modal, setModal] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);

  const [itemForm, setItemForm] = useState({ name: "", category: "", description: "" });
  const [transferForm, setTransferForm] = useState({ recipientEmail: "", note: "" });
  const [returnNote, setReturnNote] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [profileName, setProfileName] = useState("");

  const toastTimer = useRef(null);
  const qrWrapRef = useRef(null);
  const handledDeepLink = useRef(false);

  const flash = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3000);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("ept_token");
    setUser(null);
    setEquipment([]);
    setInbox([]);
    setOutbox([]);
    setReturnsInbox([]);
    setReturnsOutbox([]);
    setActivity([]);
    setNotifications([]);
    setSelected(null);
    setItemHistory([]);
    setPage("home");
    setError("");
    handledDeepLink.current = false;
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout();
      setError("Your session expired. Please sign in again.");
    });
    const token = localStorage.getItem("ept_token");
    if (!token) {
      setBooting(false);
      return;
    }
    api
      .get("/auth/me")
      .then((r) => {
        setUser(r.data.user);
        setProfileName(r.data.user.name);
      })
      .catch(() => localStorage.removeItem("ept_token"))
      .finally(() => setBooting(false));
  }, [logout]);

  const load = useCallback(async () => {
    try {
      const [eq, tIn, tOut, rIn, rOut, act, notes] = await Promise.all([
        api.get("/equipment"),
        api.get("/transfers/inbox"),
        api.get("/transfers/outbox"),
        api.get("/returns/inbox"),
        api.get("/returns/outbox"),
        api.get("/activity"),
        api.get("/notifications"),
      ]);
      setEquipment(eq.data.equipment);
      setInbox(tIn.data.transfers);
      setOutbox(tOut.data.transfers);
      setReturnsInbox(rIn.data.returns);
      setReturnsOutbox(rOut.data.returns);
      setActivity(act.data.activity);
      setNotifications(notes.data.notifications);
      return eq.data.equipment;
    } catch (err) {
      setError(err.response?.data?.error || "Could not load workspace data.");
      return null;
    }
  }, []);

  useEffect(() => {
    if (user) {
      setProfileName(user.name);
      load();
    }
  }, [user, load]);

  const openItem = useCallback(async (itemOrId) => {
    const id = typeof itemOrId === "string" ? itemOrId : itemOrId.id;
    setError("");
    try {
      const [detailRes, histRes] = await Promise.all([
        api.get(`/equipment/${encodeURIComponent(id)}`),
        api.get(`/equipment/${encodeURIComponent(id)}/history`),
      ]);
      setSelected(detailRes.data.equipment);
      setItemHistory(histRes.data.history);
      setPage("details");
    } catch (err) {
      setError(err.response?.data?.error || "Equipment not found or you do not have access.");
    }
  }, []);

  // Keep selected item synchronized after load()
  useEffect(() => {
    if (selected && equipment.length) {
      const fresh = equipment.find((x) => x.id === selected.id);
      if (fresh) setSelected((prev) => (prev ? { ...prev, ...fresh } : fresh));
    }
  }, [equipment]);

  // Handle ?equipment=EQ-... deep link once after login
  useEffect(() => {
    if (user && !handledDeepLink.current) {
      const id = new URLSearchParams(window.location.search).get("equipment");
      if (id) {
        handledDeepLink.current = true;
        openItem(id);
      }
    }
  }, [user, openItem]);

  async function action(fn, successMsg, options = {}) {
    setError("");
    setBusy(true);
    try {
      const result = await fn();
      await load();
      if (!options.keepModal) setModal("");
      if (successMsg) flash(successMsg);
      return result;
    } catch (err) {
      setError(err.response?.data?.error || "Something went wrong.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function scanFound(raw) {
    const code = decodeURIComponent(String(raw || "")).trim().toUpperCase();
    if (!code) {
      setError("Enter a valid equipment code.");
      return;
    }
    await openItem(code);
  }

  function downloadQr() {
    const canvas = qrWrapRef.current?.querySelector("canvas");
    if (!canvas || !selected) return;
    const link = document.createElement("a");
    link.download = `${selected.id}-qr.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    flash("QR label downloaded as PNG.");
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return equipment.filter((x) => {
      if (filter === "with_me" && x.current_holder_id !== user?.id) return false;
      if (filter === "owned" && x.owner_id !== user?.id) return false;
      if (filter === "pending" && !x.pending_transfer_id && !x.pending_return_id) return false;
      if (!q) return true;
      return `${x.name} ${x.id} ${x.category} ${x.holder_name} ${x.owner_name}`
        .toLowerCase()
        .includes(q);
    });
  }, [equipment, query, filter, user]);

  const pendingIncomingTransfers = inbox.filter((x) => x.status === "pending").length;
  const pendingIncomingReturns = returnsInbox.filter((x) => x.status === "pending").length;
  const pendingCount = pendingIncomingTransfers + pendingIncomingReturns;
  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const holdingCount = equipment.filter((x) => x.current_holder_id === user?.id).length;
  const ownedCount = equipment.filter((x) => x.owner_id === user?.id).length;

  if (booting) {
    return (
      <div className="boot-screen">
        <div className="brand-mark"><Package size={24} /></div>
        <p className="muted">Loading Equipment Pass Tracker…</p>
      </div>
    );
  }

  if (!user) return <Auth onLogin={(u) => { setUser(u); setProfileName(u.name); }} />;

  const nav = [
    ["home", "Home", Home],
    ["equipment", "Equipment", Package],
    ["scan", "Scan QR", QrCode],
    ["history", "Pass history", History],
    ["profile", "Profile", User],
  ];

  const pageTitle =
    page === "home"
      ? "Dashboard"
      : page === "equipment"
      ? "My equipment"
      : page === "scan"
      ? "Scan & lookup"
      : page === "history"
      ? "Pass history"
      : page === "profile"
      ? "Profile"
      : page === "details"
      ? "Equipment details"
      : "Dashboard";

  const qrUrl = selected
    ? `${window.location.origin}/?equipment=${encodeURIComponent(selected.id)}`
    : "";

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <button className="brand" onClick={() => setPage("home")} type="button">
          <div className="brand-mark">
            <Package size={22} />
          </div>
          <div>
            <b>Equipment Pass</b>
            <small>Custody Tracker</small>
          </div>
        </button>

        <div className="user-chip">
          <div className="avatar">{initials(user.name)}</div>
          <div>
            <b>{user.name}</b>
            <small>{user.email}</small>
          </div>
        </div>

        <nav>
          {nav.map(([id, label, Icon]) => {
            const active = page === id || (page === "details" && id === "equipment");
            return (
              <button
                key={id}
                id={`nav-${id}`}
                type="button"
                className={active ? "nav-active" : ""}
                onClick={() => setPage(id)}
              >
                <Icon size={19} />
                <span>{label}</span>
                {id === "history" && pendingCount > 0 && (
                  <span className="nav-count" aria-label={`${pendingCount} pending requests`}>
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <button id="btn-signout" className="logout" type="button" onClick={logout}>
          <LogOut size={18} />
          <span>Sign out</span>
        </button>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <span className="eyebrow">EQUIPMENT MANAGEMENT</span>
            <h1>{pageTitle}</h1>
          </div>
          <div className="topbar-actions">
            {page !== "details" && page !== "equipment" && (
              <button
                id="btn-topbar-add"
                type="button"
                className="primary hide-mobile"
                onClick={() => {
                  setError("");
                  setItemForm({ name: "", category: "", description: "" });
                  setModal("add");
                }}
              >
                <Plus size={17} /> Add equipment
              </button>
            )}
            <button
              id="btn-notifications"
              type="button"
              className="icon-btn"
              onClick={() => {
                setHistoryTab("notifications");
                setPage("history");
              }}
              title="Notifications"
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
            >
              <Bell size={19} />
              {unreadCount > 0 && <span className="dot" />}
            </button>
          </div>
        </header>

        {error && !modal && (
          <div className="alert" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
              <X size={16} />
            </button>
          </div>
        )}

        {page === "home" && (
          <>
            <section className="hero">
              <div>
                <p className="hero-kicker">WELCOME BACK</p>
                <h2>Hello, {user.name.split(" ")[0]}</h2>
                <p>Track equipment, print QR codes, and confirm handovers in real time.</p>
              </div>
              <div className="hero-badge" aria-hidden="true">
                <QrCode size={62} />
              </div>
            </section>

            <div className="stats">
              <Stat label="Total equipment" value={equipment.length} icon={<Package size={20} />} />
              <Stat label="Currently with me" value={holdingCount} icon={<User size={20} />} />
              <Stat
                label="Pending requests"
                value={pendingCount}
                highlight={pendingCount > 0}
                icon={<Clock size={20} />}
              />
            </div>

            <div className="section-head">
              <div>
                <h3>Quick actions</h3>
                <p className="muted">Common workflows in one click</p>
              </div>
            </div>

            <div className="quick-grid">
              <Quick
                icon={<Plus size={20} />}
                title="Add equipment"
                sub="Register & generate QR"
                onClick={() => {
                  setItemForm({ name: "", category: "", description: "" });
                  setModal("add");
                }}
              />
              <Quick
                icon={<ScanLine size={20} />}
                title="Scan QR"
                sub="Camera or manual lookup"
                onClick={() => setPage("scan")}
              />
              <Quick
                icon={<ArrowLeftRight size={20} />}
                title="Review inbox"
                sub={`${pendingCount} waiting for action`}
                onClick={() => {
                  setHistoryTab(pendingIncomingReturns > 0 && pendingIncomingTransfers === 0 ? "returns" : "incoming");
                  setPage("history");
                }}
              />
              <Quick
                icon={<History size={20} />}
                title="Activity ledger"
                sub="Audit recent handovers"
                onClick={() => {
                  setHistoryTab("activity");
                  setPage("history");
                }}
              />
            </div>

            <div className="section-head">
              <h3>Recent equipment</h3>
              <button className="text-btn" type="button" onClick={() => setPage("equipment")}>
                View all <ChevronRight size={15} />
              </button>
            </div>
            {equipment.length ? (
              <EquipmentGrid items={equipment.slice(0, 6)} onOpen={openItem} />
            ) : (
              <Empty text="No equipment yet. Register your first item to generate its QR code." />
            )}
          </>
        )}

        {page === "equipment" && (
          <>
            <div className="toolbar">
              <div className="search">
                <Search size={18} />
                <input
                  id="search-equipment"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, ID, category, or holder…"
                />
                {query && (
                  <button
                    type="button"
                    className="clear-search"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <button
                id="btn-add-equipment"
                type="button"
                className="primary"
                onClick={() => {
                  setItemForm({ name: "", category: "", description: "" });
                  setModal("add");
                }}
              >
                <Plus size={17} /> Add equipment
              </button>
            </div>

            <div className="filter-row" role="group" aria-label="Filter equipment">
              {[
                ["all", `All (${equipment.length})`],
                ["with_me", `With me (${holdingCount})`],
                ["owned", `Owned by me (${ownedCount})`],
                ["pending", `Pending (${equipment.filter((x) => x.pending_transfer_id || x.pending_return_id).length})`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`chip ${filter === key ? "active" : ""}`}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {filtered.length ? (
              <EquipmentGrid items={filtered} onOpen={openItem} />
            ) : (
              <Empty text="No matching equipment found. Try adjusting your search or filter." />
            )}
          </>
        )}

        {page === "scan" && (
          <div className="scan-layout">
            <div className="panel scan-panel">
              <div className="panel-title">
                <QrCode size={22} />
                <div>
                  <h3>Scan equipment QR</h3>
                  <p className="muted">Point your camera at a printed equipment pass sticker.</p>
                </div>
              </div>
              <Scanner onFound={scanFound} />
            </div>

            <div className="panel">
              <h3>Look up by code</h3>
              <p className="muted small-desc">
                Enter the equipment ID printed below the QR code (for example <code>EQ-CAM2048FX</code>).
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  scanFound(manualCode);
                }}
              >
                <label htmlFor="manual-code">
                  Equipment code
                  <input
                    id="manual-code"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="EQ-XXXXXXXXXX"
                    autoCapitalize="characters"
                    required
                  />
                </label>
                <button id="btn-find-code" className="primary full" type="submit">
                  Find equipment
                </button>
              </form>

              {equipment.length > 0 && (
                <div className="quick-codes">
                  <span className="demo-label">Your recent codes</span>
                  <div className="code-pills">
                    {equipment.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="code-pill"
                        onClick={() => openItem(item)}
                      >
                        {item.id}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {page === "details" && selected && (
          <>
            <button className="back-btn" type="button" onClick={() => setPage("equipment")}>
              ← Back to equipment
            </button>

            {(selected.pending_transfer_id || selected.pending_return_id) && (
              <div className="pending-banner">
                <AlertTriangle size={18} />
                <span>
                  {selected.pending_transfer_id
                    ? "A transfer request is currently pending for this item."
                    : "A return confirmation request is currently pending for this item."}
                </span>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    setHistoryTab(selected.pending_return_id ? "returns" : "sent");
                    setPage("history");
                  }}
                >
                  Open requests
                </button>
              </div>
            )}

            <div className="detail-grid">
              <div className="panel print-card">
                <div className="detail-top">
                  <div className="item-icon large">
                    <Package size={32} />
                  </div>
                  <div className="detail-head-text">
                    <span className={`status ${statusInfo(selected).cls}`}>
                      {statusInfo(selected).label}
                    </span>
                    <h2>{selected.name}</h2>
                    <p className="muted mono">{selected.id}</p>
                  </div>
                </div>

                <div className="qr-area" ref={qrWrapRef}>
                  <div className="qr-frame">
                    <QRCodeCanvas value={qrUrl} size={196} level="H" includeMargin />
                  </div>
                  <p className="muted tiny">Scan to open this equipment record</p>
                  <p className="print-only print-owner">Owner: {selected.owner_name}</p>
                </div>

                <div className="button-row no-print">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      navigator.clipboard?.writeText(selected.id);
                      flash("Equipment code copied.");
                    }}
                  >
                    <Copy size={15} /> Copy
                  </button>
                  <button type="button" className="secondary" onClick={downloadQr}>
                    <Download size={15} /> PNG
                  </button>
                  <button type="button" className="secondary" onClick={() => window.print()}>
                    <Printer size={15} /> Print
                  </button>
                </div>
              </div>

              <div className="panel no-print">
                <div className="panel-head-row">
                  <h3>Equipment details</h3>
                  {selected.owner_id === user.id && (
                    <button
                      id="btn-edit-equipment"
                      type="button"
                      className="secondary compact-btn"
                      onClick={() => {
                        setItemForm({
                          name: selected.name,
                          category: selected.category || "",
                          description: selected.description || "",
                        });
                        setModal("edit");
                      }}
                    >
                      <Edit3 size={14} /> Edit
                    </button>
                  )}
                </div>

                <Info label="Equipment ID" value={selected.id} mono />
                <Info label="Owner" value={selected.owner_name} />
                <Info label="Current holder" value={selected.holder_name} />
                <Info label="Category" value={selected.category || "Not specified"} />
                <Info label="Description" value={selected.description || "No description"} />
                <Info label="Registered" value={formatDate(selected.created_at)} />

                <div className="divider" />
                <h3>Custody actions</h3>

                <div className="action-stack">
                  {selected.current_holder_id === user.id &&
                    selected.owner_id !== user.id && (
                      <button
                        id="btn-request-return"
                        type="button"
                        className="primary full"
                        disabled={Boolean(selected.pending_transfer_id || selected.pending_return_id)}
                        onClick={() => {
                          setReturnNote("");
                          setModal("return");
                        }}
                      >
                        <RotateCcw size={17} /> Request return to owner
                      </button>
                    )}

                  {selected.current_holder_id === user.id && (
                    <button
                      id="btn-pass-equipment"
                      type="button"
                      className={selected.owner_id === user.id ? "primary full" : "secondary full"}
                      disabled={Boolean(selected.pending_transfer_id || selected.pending_return_id)}
                      onClick={() => {
                        setTransferForm({ recipientEmail: "", note: "" });
                        setModal("pass");
                      }}
                    >
                      <ArrowLeftRight size={17} /> Pass to another person
                    </button>
                  )}

                  {selected.current_holder_id !== user.id && (
                    <p className="muted tiny">
                      Currently held by <b>{selected.holder_name}</b>. Only the current holder can initiate a pass or return.
                    </p>
                  )}

                  {selected.owner_id === user.id &&
                    selected.current_holder_id === user.id && (
                      <button
                        id="btn-delete-equipment"
                        type="button"
                        className="danger-outline full"
                        disabled={Boolean(selected.pending_transfer_id || selected.pending_return_id)}
                        onClick={() => setModal("delete")}
                      >
                        <Trash2 size={16} /> Delete equipment
                      </button>
                    )}
                </div>
              </div>
            </div>

            <div className="panel mt-lg no-print">
              <h3>Custody timeline</h3>
              <Timeline rows={itemHistory} />
            </div>
          </>
        )}

        {page === "history" && (
          <>
            <div className="subtabs" role="tablist" aria-label="History sections">
              {[
                ["incoming", "Incoming", pendingIncomingTransfers],
                ["returns", "Returns", pendingIncomingReturns],
                ["sent", "Sent", outbox.filter((x) => x.status === "pending").length],
                ["activity", "Activity", 0],
                ["notifications", "Notifications", unreadCount],
              ].map(([id, label, count]) => (
                <button
                  key={id}
                  id={`htab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={historyTab === id}
                  className={historyTab === id ? "active" : ""}
                  onClick={() => setHistoryTab(id)}
                >
                  <span>{label}</span>
                  {count > 0 && <span className="tab-badge">{count}</span>}
                </button>
              ))}
            </div>

            {historyTab === "incoming" && (
              <>
                <h4 className="subheading">Incoming transfer requests</h4>
                <RequestList
                  rows={inbox}
                  kind="transfer"
                  busy={busy}
                  onRespond={(id, decision) =>
                    action(
                      () => api.post(`/transfers/${id}/respond`, { decision }),
                      `Transfer ${decision === "accept" ? "accepted" : "declined"}.`
                    )
                  }
                />
              </>
            )}

            {historyTab === "returns" && (
              <>
                <h4 className="subheading">Returns awaiting your confirmation</h4>
                <RequestList
                  rows={returnsInbox}
                  kind="return_in"
                  busy={busy}
                  onRespond={(id, decision) =>
                    action(
                      () => api.post(`/returns/${id}/respond`, { decision }),
                      `Return ${decision === "confirm" ? "confirmed" : "rejected"}.`
                    )
                  }
                />
                <h4 className="subheading mt-lg">Return requests you sent</h4>
                <RequestList
                  rows={returnsOutbox}
                  kind="return_out"
                  busy={busy}
                  onCancel={(id) =>
                    action(() => api.post(`/returns/${id}/cancel`), "Return request cancelled.")
                  }
                />
              </>
            )}

            {historyTab === "sent" && (
              <>
                <h4 className="subheading">Transfers you sent</h4>
                <RequestList
                  rows={outbox}
                  kind="outbox"
                  busy={busy}
                  onCancel={(id) =>
                    action(() => api.post(`/transfers/${id}/cancel`), "Transfer request cancelled.")
                  }
                />
              </>
            )}

            {historyTab === "activity" && (
              <div className="panel">
                <h3>Recent custody activity</h3>
                <Timeline rows={activity} showEquipment onOpenEquipment={openItem} />
              </div>
            )}

            {historyTab === "notifications" && (
              <div className="panel">
                <div className="panel-head-row">
                  <h3>Notifications</h3>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      className="secondary compact-btn"
                      onClick={() =>
                        action(() => api.post("/notifications/read-all"), "All notifications marked read.")
                      }
                    >
                      <CheckCheck size={14} /> Mark all read
                    </button>
                  )}
                </div>
                {notifications.length ? (
                  notifications.map((n) => (
                    <div className={`notification ${n.is_read ? "read" : ""}`} key={n.id}>
                      <div>
                        <b>{n.title}</b>
                        <p>{n.body}</p>
                        <small>{formatDate(n.created_at)}</small>
                      </div>
                      {!n.is_read && (
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() =>
                            action(() => api.post(`/notifications/${n.id}/read`), "Marked as read.")
                          }
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))
                ) : (
                  <Empty text="No notifications yet." />
                )}
              </div>
            )}
          </>
        )}

        {page === "profile" && (
          <div className="profile-grid">
            <div className="panel profile-panel">
              <div className="avatar big">{initials(user.name)}</div>
              <h2>{user.name}</h2>
              <p className="muted">{user.email}</p>
              <div className="divider" />
              <Info label="Equipment owned" value={ownedCount} />
              <Info label="Currently holding" value={holdingCount} />
              <Info label="Pending requests" value={pendingCount} />
              <button className="danger-outline full mt-lg" type="button" onClick={logout}>
                <LogOut size={17} /> Sign out
              </button>
            </div>

            <div className="panel">
              <h3>Update profile</h3>
              <p className="muted small-desc">
                Your display name is shown to owners and recipients on QR passes and handover history.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  action(async () => {
                    const r = await api.patch("/auth/me", { name: profileName });
                    setUser(r.data.user);
                  }, "Profile updated.");
                }}
              >
                <label htmlFor="profile-name">
                  Display name
                  <input
                    id="profile-name"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    required
                    maxLength={80}
                  />
                </label>
                <label htmlFor="profile-email">
                  Email address
                  <input id="profile-email" value={user.email} disabled />
                </label>
                <button className="primary" type="submit" disabled={busy}>
                  Save changes
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModal("");
          }}
        >
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-head">
              <h3>
                {modal === "add"
                  ? "Add equipment"
                  : modal === "edit"
                  ? "Edit equipment"
                  : modal === "pass"
                  ? "Pass equipment"
                  : modal === "return"
                  ? "Request return"
                  : "Delete equipment"}
              </h3>
              <button
                type="button"
                className="icon-btn small"
                onClick={() => { setError(""); setModal(""); }}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>
            {error && <p className="error modal-error" role="alert">{error}</p>}

            {modal === "add" && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const created = await action(async () => {
                    const r = await api.post("/equipment", itemForm);
                    return r.data.equipment;
                  }, "Equipment registered and QR code ready.");
                  if (created) openItem(created);
                }}
              >
                <label htmlFor="eq-name">
                  Equipment name
                  <input
                    id="eq-name"
                    required
                    maxLength={120}
                    value={itemForm.name}
                    onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                    placeholder="e.g. Canon EOS R6 Kit"
                  />
                </label>
                <label htmlFor="eq-category">
                  Category
                  <input
                    id="eq-category"
                    maxLength={60}
                    value={itemForm.category}
                    onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                    placeholder="Camera, laptop, tools, audio…"
                  />
                </label>
                <label htmlFor="eq-desc">
                  Description
                  <textarea
                    id="eq-desc"
                    maxLength={1000}
                    value={itemForm.description}
                    onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                    placeholder="Accessories, serial number, condition notes…"
                  />
                </label>
                <button className="primary full" type="submit" disabled={busy}>
                  {busy ? "Creating…" : "Create equipment & QR"}
                </button>
              </form>
            )}

            {modal === "edit" && selected && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const updated = await action(async () => {
                    const r = await api.patch(`/equipment/${selected.id}`, itemForm);
                    return r.data.equipment;
                  }, "Equipment details updated.");
                  if (updated) openItem(updated);
                }}
              >
                <label htmlFor="edit-name">
                  Equipment name
                  <input
                    id="edit-name"
                    required
                    maxLength={120}
                    value={itemForm.name}
                    onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  />
                </label>
                <label htmlFor="edit-category">
                  Category
                  <input
                    id="edit-category"
                    maxLength={60}
                    value={itemForm.category}
                    onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                  />
                </label>
                <label htmlFor="edit-desc">
                  Description
                  <textarea
                    id="edit-desc"
                    maxLength={1000}
                    value={itemForm.description}
                    onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                  />
                </label>
                <button className="primary full" type="submit" disabled={busy}>
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </form>
            )}

            {modal === "pass" && selected && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await action(
                    () => api.post("/transfers", { equipmentId: selected.id, ...transferForm }),
                    "Transfer request sent. Awaiting recipient confirmation."
                  );
                  if (ok !== null) openItem(selected.id);
                }}
              >
                <p className="muted small-desc">
                  Passing <b>{selected.name}</b>. The recipient must have an account and accept before custody changes.
                </p>
                <label htmlFor="pass-email">
                  Recipient email
                  <input
                    id="pass-email"
                    type="email"
                    required
                    value={transferForm.recipientEmail}
                    onChange={(e) =>
                      setTransferForm({ ...transferForm, recipientEmail: e.target.value })
                    }
                    placeholder="recipient@example.com"
                  />
                </label>
                <label htmlFor="pass-note">
                  Note (optional)
                  <textarea
                    id="pass-note"
                    maxLength={500}
                    value={transferForm.note}
                    onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })}
                    placeholder="Project, location, or expected return date…"
                  />
                </label>
                <button className="primary full" type="submit" disabled={busy}>
                  {busy ? "Sending…" : "Send transfer request"}
                </button>
              </form>
            )}

            {modal === "return" && selected && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await action(
                    () => api.post("/returns", { equipmentId: selected.id, note: returnNote }),
                    "Return request sent to the owner."
                  );
                  if (ok !== null) openItem(selected.id);
                }}
              >
                <p className="muted small-desc">
                  Notify <b>{selected.owner_name}</b> that <b>{selected.name}</b> is ready to be returned. Custody transfers back once the owner confirms receipt.
                </p>
                <label htmlFor="return-note">
                  Note (optional)
                  <textarea
                    id="return-note"
                    maxLength={500}
                    value={returnNote}
                    onChange={(e) => setReturnNote(e.target.value)}
                    placeholder="Where and when you handed it back…"
                  />
                </label>
                <button className="primary full" type="submit" disabled={busy}>
                  {busy ? "Sending…" : "Send return request"}
                </button>
              </form>
            )}

            {modal === "delete" && selected && (
              <div>
                <p className="muted small-desc">
                  Are you sure you want to permanently delete <b>{selected.name}</b> ({selected.id}) and all of its custody history?
                </p>
                <div className="button-row mt-lg">
                  <button type="button" className="secondary" onClick={() => setModal("")}>
                    Cancel
                  </button>
                  <button
                    id="btn-confirm-delete"
                    type="button"
                    className="danger-solid"
                    disabled={busy}
                    onClick={async () => {
                      await action(
                        () => api.delete(`/equipment/${selected.id}`),
                        "Equipment deleted."
                      );
                      setSelected(null);
                      setItemHistory([]);
                      setPage("equipment");
                    }}
                  >
                    {busy ? "Deleting…" : "Delete permanently"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <Check size={17} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, icon, highlight }) {
  return (
    <div className={`stat-card ${highlight ? "stat-highlight" : ""}`}>
      <div className="stat-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <b className="tabular">{value}</b>
      </div>
    </div>
  );
}

function Quick({ icon, title, sub, onClick }) {
  return (
    <button className="quick-card" type="button" onClick={onClick}>
      <div className="quick-icon">{icon}</div>
      <b>{title}</b>
      <small>{sub}</small>
    </button>
  );
}

function EquipmentGrid({ items, onOpen }) {
  return (
    <div className="equipment-grid">
      {items.map((item) => {
        const st = statusInfo(item);
        return (
          <button
            className="equipment-card"
            key={item.id}
            type="button"
            onClick={() => onOpen(item)}
          >
            <div className="item-icon">
              <Package size={21} />
            </div>
            <div className="equipment-card-text">
              <b>{item.name}</b>
              <small className="mono">{item.id}{item.category ? ` · ${item.category}` : ""}</small>
              <small>Holder: {item.holder_name}</small>
            </div>
            <span className={`status ${st.cls}`}>{st.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Empty({ text }) {
  return (
    <div className="empty">
      <Package size={28} />
      <p>{text}</p>
    </div>
  );
}

function Info({ label, value, mono }) {
  return (
    <div className="info-row">
      <span>{label}</span>
      <b className={mono ? "mono" : ""}>{value}</b>
    </div>
  );
}

function Timeline({ rows, showEquipment, onOpenEquipment }) {
  if (!rows.length) return <Empty text="No pass history yet." />;
  return (
    <div className="timeline">
      {rows.map((r) => {
        const label =
          r.event_type === "registered"
            ? "Equipment registered"
            : r.event_type === "passed"
            ? `Passed to ${r.to_name}`
            : r.event_type === "returned"
            ? "Returned to owner"
            : r.event_type === "updated"
            ? "Details updated"
            : r.event_type;
        return (
          <div className="timeline-row" key={r.id}>
            <div className={`timeline-dot ${r.event_type}`} />
            <div className="timeline-body">
              <div className="timeline-head">
                <b>{label}</b>
                {showEquipment && r.equipment_name && (
                  <button
                    type="button"
                    className="inline-link"
                    onClick={() => onOpenEquipment?.(r.equipment_id)}
                  >
                    {r.equipment_name}
                  </button>
                )}
              </div>
              <p className="muted">
                {r.from_name && r.to_name
                  ? `${r.from_name} → ${r.to_name}`
                  : r.actor_name}
                {r.note ? ` · ${r.note}` : ""}
              </p>
              <small>{formatDate(r.created_at)}</small>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RequestList({ rows, kind, busy, onRespond, onCancel }) {
  if (!rows.length) return <div className="empty compact">No requests here.</div>;
  return (
    <div className="request-list">
      {rows.map((r) => (
        <div className="request-row" key={r.id}>
          <div className="item-icon">
            {kind.startsWith("return") ? <RotateCcw size={19} /> : <ArrowLeftRight size={19} />}
          </div>
          <div className="request-main">
            <b>{r.equipment_name}</b>
            <p>
              {kind === "transfer" && `From ${r.from_name} (${r.from_email})`}
              {kind === "return_in" && `${r.requester_name} (${r.requester_email}) requests return`}
              {kind === "return_out" && `To owner ${r.owner_name}`}
              {kind === "outbox" && `To ${r.to_name} (${r.to_email})`}
            </p>
            {r.note && <small className="req-note">“{r.note}”</small>}
            <small>{formatDate(r.created_at)}</small>
          </div>
          <div className="request-actions">
            <span className={`pill ${r.status}`}>{r.status}</span>
            {kind === "transfer" && r.status === "pending" && (
              <>
                <button
                  type="button"
                  className="accept"
                  disabled={busy}
                  onClick={() => onRespond(r.id, "accept")}
                >
                  <Check size={14} /> Accept
                </button>
                <button
                  type="button"
                  className="reject"
                  disabled={busy}
                  onClick={() => onRespond(r.id, "reject")}
                >
                  <X size={14} /> Reject
                </button>
              </>
            )}
            {kind === "return_in" && r.status === "pending" && (
              <>
                <button
                  type="button"
                  className="accept"
                  disabled={busy}
                  onClick={() => onRespond(r.id, "confirm")}
                >
                  <Check size={14} /> Confirm
                </button>
                <button
                  type="button"
                  className="reject"
                  disabled={busy}
                  onClick={() => onRespond(r.id, "reject")}
                >
                  <X size={14} /> Reject
                </button>
              </>
            )}
            {(kind === "outbox" || kind === "return_out") && r.status === "pending" && (
              <button
                type="button"
                className="reject"
                disabled={busy}
                onClick={() => onCancel(r.id)}
              >
                <X size={14} /> Cancel
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
