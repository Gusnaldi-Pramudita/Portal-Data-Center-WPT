import { useMemo, useState } from "react";
import { NavLink, Navigate, useParams } from "react-router-dom";
import { api, formatDate } from "../../api.js";
import { Button, DataTable, ErrorState, FormModal, InlineNotice, PageHeading, SearchBox, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function InventoryPage() {
  const { owner } = useParams();
  const isClientInventory = owner === "client";
  const validOwner = owner === "wpt" || isClientInventory;
  const { data, loading, error, reload } = useResource(`/api/internal/inventory?owner=${owner}`);
  const { data: customers, loading: customersLoading, error: customersError } = useResource("/api/internal/customers", isClientInventory);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(false);
  const { Toast, show } = useToast();
  const rows = useMemo(() => (data || []).filter((item) => `${item.name} ${item.serial} ${item.company} ${item.location}`.toLowerCase().includes(query.toLowerCase())), [data, query]);
  const commonFields = [
    { name: "direction", label: "Arah pergerakan", type: "select", options: [{ value: "Masuk", label: "Barang masuk" }, { value: "Keluar", label: "Barang keluar (perlu approval)" }] },
    { name: "category", label: "Kategori", type: "select", options: ["Server", "Jaringan", "Daya", "Penyimpanan", "Lainnya"].map((value) => ({ value, label: value })) },
    { name: "name", label: "Nama perangkat", placeholder: "Contoh: Server Dell PowerEdge R750" },
    { name: "serial", label: "Serial number" },
    { name: "location", label: "Lokasi / posisi rak", placeholder: "Contoh: A-03-U18" },
    { name: "pic", label: "PIC" }
  ];
  const fields = isClientInventory
    ? [
      ...commonFields,
      { name: "company", label: "Nama perusahaan customer" },
      { name: "clientId", label: "Akun pemilik", type: "select", options: (customers || []).map((customer) => ({ value: customer.id, label: `${customer.name} · ${customer.email}` })) }
    ]
    : commonFields;

  async function createItem(values) {
    const result = await api("/api/internal/inventory", { method: "POST", body: { ...values, ownerType: isClientInventory ? "client" : "wpt" } });
    show(result.notification?.message || result.report.message);
    await reload();
  }

  const columns = [
    { key: "name", label: "PERANGKAT / SERIAL", render: (row) => <div><strong>{row.name}</strong><small className="cell-sub">{row.category} · SN {row.serial}</small><small className="cell-sub">ID aset {row.id}</small></div> },
    { key: "direction", label: "PERGERAKAN", render: (row) => <div><strong>Barang {row.direction.toLowerCase()}</strong><small className="cell-sub">{formatDate(row.date, true)}</small></div> },
    { key: "location", label: "LOKASI" },
    { key: "company", label: "PEMILIK / PERUSAHAAN" },
    { key: "pic", label: "PIC / PEMOHON", render: (row) => <div><strong>{row.pic}</strong><small className="cell-sub">Diajukan oleh {row.requestedBy || "Admin WPT"}</small></div> },
    { key: "audit", label: "AUDIT APPROVAL", render: (row) => <div><strong>{row.approval?.id || row.approvalId || "Catatan langsung"}</strong><small className="cell-sub">{row.approval?.reviewer || row.reviewer ? `Direview ${row.approval?.reviewer || row.reviewer}` : row.status === "Menunggu approval" ? "Menunggu review" : "Tidak memerlukan approval"}</small>{row.approval?.reviewedAt && <small className="cell-sub">{formatDate(row.approval.reviewedAt, true)}</small>}</div> },
    { key: "status", label: "STATUS", render: (row) => <StatusBadge value={row.status} /> }
  ];

  if (!validOwner) return <Navigate to="/admin/inventory/wpt" replace />;

  return <>
    <PageHeading eyebrow="INTERNAL / ASSET MANAGEMENT" title={isClientInventory ? "Inventaris customer" : "Inventaris WPT"} description={isClientInventory ? "Kelola perangkat milik customer dan riwayat pergerakannya." : "Kelola aset yang dimiliki dan dioperasikan oleh WPT."} action={<Button icon="plus" onClick={() => setModal(true)} disabled={isClientInventory && (customersLoading || !customers?.length)}>{isClientInventory ? "Catat aset customer" : "Catat aset WPT"}</Button>} />
    <nav className="inventory-tabs" aria-label="Kategori inventaris">
      <NavLink to="/admin/inventory/wpt" className={({ isActive }) => `inventory-tab ${isActive ? "active" : ""}`}>Milik WPT</NavLink>
      <NavLink to="/admin/inventory/client" className={({ isActive }) => `inventory-tab ${isActive ? "active" : ""}`}>Milik Customer</NavLink>
    </nav>
    {isClientInventory && customersError && <ErrorState title="Gagal memuat daftar customer" message={customersError} />}
    {isClientInventory && customers && !customersLoading && !customersError && !customers.length && <div style={{ marginBottom: "16px" }}><InlineNotice>Belum ada akun customer. Buat akun customer terlebih dahulu di Pengguna &amp; akses sebelum mencatat aset customer.</InlineNotice></div>}
    <div className="summary-bar"><div><strong>{data?.length || 0}</strong><span>Semua catatan</span></div><div><strong>{data?.filter((item) => item.direction === "Masuk" && item.status === "Tersimpan").length || 0}</strong><span>Di Data Center</span></div><div><strong>{data?.filter((item) => item.status === "Menunggu approval").length || 0}</strong><span>Perlu approval</span></div></div>
    <section className="panel"><div className="table-toolbar"><div><h2>{isClientInventory ? "Aset milik customer" : "Aset milik WPT"}</h2><p>Setiap aktivitas direkam untuk audit.</p></div><SearchBox value={query} onChange={setQuery} placeholder="Cari perangkat, serial, perusahaan..." /></div>{loading ? <TableSkeleton rows={5} columns={columns.length} /> : error ? <ErrorState title="Gagal memuat data inventaris" message={error} onRetry={reload} /> : <DataTable columns={columns} rows={rows} empty="Perangkat belum tercatat." />}</section>
    <Toast />
    {modal && <FormModal title={isClientInventory ? "Catat aset customer" : "Catat aset WPT"} fields={fields} onClose={() => setModal(false)} onSubmit={createItem} />}
  </>;
}
