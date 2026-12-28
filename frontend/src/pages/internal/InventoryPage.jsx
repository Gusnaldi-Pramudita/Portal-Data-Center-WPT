import { useMemo, useState } from "react";
import { NavLink, Navigate, useParams } from "react-router-dom";
import { api, formatDate } from "../../api.js";
import { Button, DataTable, ErrorState, FormModal, InlineNotice, PageHeading, SearchBox, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";

export default function InventoryPage() {
  const { owner } = useParams();
  const isClientInventory = owner === "client";
  const validOwner = owner === "wpt" || isClientInventory;
  const { data, loading, error, reload } = useResource(`/api/internal/inventory?owner=${owner}`);
  const { data: customers, loading: customersLoading, error: customersError } = useResource("/api/internal/customers", isClientInventory);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(false);
  const { Toast, show } = useToast();
  const { t } = useT();
  const rows = useMemo(() => (data || []).filter((item) => `${item.name} ${item.serial} ${item.company} ${item.location}`.toLowerCase().includes(query.toLowerCase())), [data, query]);
  const commonFields = [
    { name: "direction", label: t("inventory.direction"), type: "select", options: [{ value: "Masuk", label: t("inventory.directionIn") }, { value: "Keluar", label: t("inventory.directionOut") }] },
    { name: "category", label: t("inventory.category"), type: "select", options: ["Server", "Jaringan", "Daya", "Penyimpanan", "Lainnya"].map((value) => ({ value, label: t(`inventory.category_${value}`) })) },
    { name: "name", label: t("inventory.nameDevice"), placeholder: t("inventory.namePlaceholder") },
    { name: "serial", label: t("inventory.serial") },
    { name: "location", label: t("inventory.location"), placeholder: t("inventory.locationPlaceholder") },
    { name: "pic", label: t("inventory.pic") }
  ];
  const fields = isClientInventory
    ? [
      ...commonFields,
      { name: "company", label: t("inventory.company") },
      { name: "clientId", label: t("inventory.ownerAccount"), type: "select", options: (customers || []).map((customer) => ({ value: customer.id, label: `${customer.name} · ${customer.email}` })) }
    ]
    : commonFields;

  async function createItem(values) {
    const result = await api("/api/internal/inventory", { method: "POST", body: { ...values, ownerType: isClientInventory ? "client" : "wpt" } });
    show(result.notification?.message || result.report.message);
    await reload();
  }

  const columns = [
    { key: "name", label: t("inventory.deviceSerial"), render: (row) => <div><strong>{row.name}</strong><small className="cell-sub">{row.category} · SN {row.serial}</small><small className="cell-sub">{t("inventory.assetId")} {row.id}</small></div> },
    { key: "direction", label: t("inventory.movement"), render: (row) => <div><strong>{row.direction === "Keluar" ? t("inventory.directionOut") : t("inventory.directionIn")}</strong><small className="cell-sub">{formatDate(row.date, true)}</small></div> },
    { key: "location", label: t("inventory.locationColumn") },
    { key: "company", label: t("inventory.ownerCompany") },
    { key: "pic", label: t("inventory.picRequester"), render: (row) => <div><strong>{row.pic}</strong><small className="cell-sub">{t("inventory.requestedBy", { name: row.requestedBy || t("inventory.adminWpt") })}</small></div> },
    { key: "audit", label: t("inventory.auditApproval"), render: (row) => <div><strong>{row.approval?.id || row.approvalId || t("inventory.directNote")}</strong><small className="cell-sub">{row.approval?.reviewer || row.reviewer ? t("inventory.reviewedBy", { name: row.approval?.reviewer || row.reviewer }) : row.status === "Menunggu approval" ? t("inventory.pendingReview") : t("inventory.notRequired")}</small>{row.approval?.reviewedAt && <small className="cell-sub">{formatDate(row.approval.reviewedAt, true)}</small>}</div> },
    { key: "status", label: t("inventory.status"), render: (row) => <StatusBadge value={row.status} /> }
  ];

  if (!validOwner) return <Navigate to="/admin/inventory/wpt" replace />;

  return <>
    <PageHeading eyebrow={t("inventory.pageEyebrow")} title={isClientInventory ? t("inventory.pageTitleClient") : t("inventory.pageTitleWpt")} description={isClientInventory ? t("inventory.pageDescClient") : t("inventory.pageDescWpt")} action={<Button icon="plus" onClick={() => setModal(true)} disabled={isClientInventory && (customersLoading || !customers?.length)}>{isClientInventory ? t("inventory.createClient") : t("inventory.createWpt")}</Button>} />
    <nav className="inventory-tabs" aria-label={t("inventory.tabsLabel")}>
      <NavLink to="/admin/inventory/wpt" className={({ isActive }) => `inventory-tab ${isActive ? "active" : ""}`}>{t("inventory.tabsWpt")}</NavLink>
      <NavLink to="/admin/inventory/client" className={({ isActive }) => `inventory-tab ${isActive ? "active" : ""}`}>{t("inventory.tabsClient")}</NavLink>
    </nav>
    {isClientInventory && customersError && <ErrorState title={t("inventory.customersLoadError")} message={customersError} />}
    {isClientInventory && customers && !customersLoading && !customersError && !customers.length && <div style={{ marginBottom: "16px" }}><InlineNotice>{t("inventory.noCustomers")}</InlineNotice></div>}
    <div className="summary-bar"><div><strong>{data?.length || 0}</strong><span>{t("inventory.summaryAll")}</span></div><div><strong>{data?.filter((item) => item.direction === "Masuk" && item.status === "Tersimpan").length || 0}</strong><span>{t("inventory.summaryStored")}</span></div><div><strong>{data?.filter((item) => item.status === "Menunggu approval").length || 0}</strong><span>{t("inventory.summaryApproval")}</span></div></div>
    <section className="panel"><div className="table-toolbar"><div><h2>{isClientInventory ? t("inventory.panelTitleClient") : t("inventory.panelTitleWpt")}</h2><p>{t("inventory.panelDesc")}</p></div><SearchBox value={query} onChange={setQuery} placeholder={t("inventory.searchPlaceholder")} /></div>{loading ? <TableSkeleton rows={5} columns={columns.length} /> : error ? <ErrorState title={t("inventory.loadError")} message={error} onRetry={reload} /> : <DataTable columns={columns} rows={rows} empty={t("inventory.empty")} />}</section>
    <Toast />
    {modal && <FormModal title={isClientInventory ? t("inventory.createClient") : t("inventory.createWpt")} fields={fields} onClose={() => setModal(false)} onSubmit={createItem} />}
  </>;
}