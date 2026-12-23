import { useMemo, useState } from "react";
import { formatDate, formatMoney } from "../../api.js";
import {
  Button,
  DataTable,
  ErrorState,
  InlineNotice,
  Modal,
  PageHeading,
  SearchBox,
  StatCard,
  StatusBadge,
  TableSkeleton
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function BillingPage() {
  const { data, loading, error, reload } = useResource("/api/customer/invoices");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Semua");
  const [detailInvoice, setDetailInvoice] = useState(null);

  const allInvoices = data || [];
  const unpaidInvoices = useMemo(() => allInvoices.filter((inv) => inv.status !== "Lunas"), [allInvoices]);
  const paidInvoices = useMemo(() => allInvoices.filter((inv) => inv.status === "Lunas"), [allInvoices]);
  const totalOutstanding = useMemo(
    () => unpaidInvoices.reduce((total, invoice) => total + Number(invoice.amount || 0), 0),
    [unpaidInvoices]
  );
  const totalPaid = useMemo(
    () => paidInvoices.reduce((total, invoice) => total + Number(invoice.amount || 0), 0),
    [paidInvoices]
  );

  const filteredInvoices = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allInvoices.filter((inv) => {
      if (statusFilter !== "Semua" && inv.status !== statusFilter) return false;
      if (!term) return true;
      return `${inv.id || ""} ${inv.description || ""}`.toLowerCase().includes(term);
    });
  }, [allInvoices, query, statusFilter]);

  const columns = [
    { key: "id", label: "NO. INVOICE" },
    { key: "description", label: "LAYANAN & DESKRIPSI" },
    { key: "issuedAt", label: "DITERBITKAN", render: (row) => formatDate(row.issuedAt) },
    { key: "dueDate", label: "JATUH TEMPO", render: (row) => formatDate(row.dueDate) },
    { key: "amount", label: "TOTAL", render: (row) => <strong>{formatMoney(row.amount)}</strong> },
    { key: "status", label: "STATUS", render: (row) => <StatusBadge value={row.status} /> },
    {
      key: "actions",
      label: "DOKUMEN & AKSI",
      render: (row) => (
        <div className="button-row">
          <Button type="button" variant="secondary" onClick={() => setDetailInvoice(row)}>
            Detail
          </Button>
          <a
            className="download-link"
            href={`/api/customer/invoices/${encodeURIComponent(row.id)}/pdf`}
            target="_blank"
            rel="noreferrer"
          >
            PDF ↓
          </a>
        </div>
      )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow="CUSTOMER / BILLING"
        title="Invoice & tagihan"
        description="Tinjau rincian tagihan layanan Data Center perusahaan Anda, tanggal jatuh tempo, status pembayaran, dan unduh dokumen PDF resmi."
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard
            label="Tagihan terbuka"
            value={formatMoney(totalOutstanding)}
            note={`${unpaidInvoices.length} invoice belum lunas`}
            icon="alert"
            tone="amber"
          />
          <StatCard
            label="Total terbayar"
            value={formatMoney(totalPaid)}
            note={`${paidInvoices.length} invoice telah lunas`}
            icon="check"
            tone="green"
          />
          <StatCard
            label="Total invoice"
            value={allInvoices.length}
            note="Seluruh riwayat tagihan perusahaan"
            icon="invoice"
            tone="blue"
          />
        </div>
      )}

      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>
          Dokumen PDF invoice dilindungi otorisasi akun perusahaan Anda. Hubungi tim WPT apabila memerlukan pembaruan data penagihan.
        </InlineNotice>
      </div>

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Riwayat invoice</h2>
            <p>
              Menampilkan {filteredInvoices.length} dari {allInvoices.length} invoice perusahaan Anda.
            </p>
          </div>
          <div className="toolbar-controls">
            <div className="filter-buttons" role="group" aria-label="Filter status invoice">
              {["Semua", "Belum dibayar", "Lunas"].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={statusFilter === value ? "filter-active" : ""}
                  onClick={() => setStatusFilter(value)}
                >
                  {value}
                </button>
              ))}
            </div>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari nomor invoice atau layanan..." />
          </div>
        </div>

        {error ? (
          <ErrorState title="Gagal memuat daftar invoice" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={4} columns={columns.length} />
        ) : (
          <DataTable
            columns={columns}
            rows={filteredInvoices}
            empty="Belum ada invoice. Invoice layanan akan muncul di sini setelah diterbitkan WPT."
          />
        )}
      </section>

      {detailInvoice && (
        <Modal title={`Detail Invoice — ${detailInvoice.id}`} onClose={() => setDetailInvoice(null)}>
          <div className="detail-stack">
            <div className="detail-header-row">
              <div>
                <strong>{detailInvoice.id}</strong>
                <div className="cell-sub">{detailInvoice.description}</div>
              </div>
              <StatusBadge value={detailInvoice.status} />
            </div>
            <dl className="detail-kv-grid">
              <div>
                <dt>Tanggal Diterbitkan</dt>
                <dd>{formatDate(detailInvoice.issuedAt)}</dd>
              </div>
              <div>
                <dt>Jatuh Tempo</dt>
                <dd>{formatDate(detailInvoice.dueDate)}</dd>
              </div>
              <div>
                <dt>Status Pembayaran</dt>
                <dd>{detailInvoice.status}</dd>
              </div>
              <div>
                <dt>Total Tagihan</dt>
                <dd>{formatMoney(detailInvoice.amount)}</dd>
              </div>
            </dl>
            <div className="financial-summary-box">
              <div className="financial-total-row">
                <span>Total Tagihan</span>
                <strong>{formatMoney(detailInvoice.amount)}</strong>
              </div>
            </div>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setDetailInvoice(null)}>
                Tutup
              </Button>
              <a
                className="button button-primary"
                href={`/api/customer/invoices/${encodeURIComponent(detailInvoice.id)}/pdf`}
                target="_blank"
                rel="noreferrer"
              >
                Unduh PDF Resmi ↓
              </a>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
