import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Printer,
  RotateCcw,
  XCircle,
  ArrowRightLeft,
  Search,
  MessageCircle,
  IndianRupee,
  FileDown,
  Copy,
  Truck,
  Edit2,
  MoreVertical,
  ArrowDownLeft,
  FileCode2,
} from "lucide-react";
import { api, readApiCache } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { getDatePresetRange, type DatePresetKey } from "@/lib/datePresets";
import { exportSalesInvoiceReportExcel } from "@/lib/invoiceReportExcel";
import { buildTallyInvoicePdf } from "@/lib/tallyInvoicePdf";
import { Button, Input, Select, Badge, Dialog, DataTable, Card } from "@/components/ui";
import { InvoicePrintModal, type PrintableInvoice } from "@/components/print/InvoicePrintModal";
import {
  EMPTY_TRANSPORT_DETAILS,
  extractTransportDetails,
  TransportDetailsData,
  TransportDetailsSection,
} from "@/components/TransportDetailsSection";
import type { ColumnDef } from "@tanstack/react-table";

function buildWhatsAppUrl(phone: string | null | undefined, message: string) {
  const digits = phone ? phone.replace(/\D/g, "").slice(-10) : "";
  const target = digits ? `91${digits}` : "";
  return `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
}

export function InvoicesPage() {
  const { shop } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"ALL" | "OUTSTANDING">("ALL");
  const [invoices, setInvoices] = useState<any[]>(() => readApiCache<{ invoices: any[] }>("/sales?")?.invoices || []);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [datePreset, setDatePreset] = useState<DatePresetKey>("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [printInv, setPrintInv] = useState<PrintableInvoice | null>(null);
  const [returnInv, setReturnInv] = useState<any | null>(null);
  const [returnReason, setReturnReason] = useState("Customer Return");
  const [actionMenu, setActionMenu] = useState<{
    inv: any;
    top: number;
    right: number;
  } | null>(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState<"ALL" | "FILTERED" | "SELECTED">("FILTERED");
  const [exportFrom, setExportFrom] = useState("");
  const [exportTo, setExportTo] = useState("");
  const [exportDocType, setExportDocType] = useState("");
  const [exportStatus, setExportStatus] = useState("");
  const [includeHeld, setIncludeHeld] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);

  const [ewbModal, setEwbModal] = useState<{
    inv: any;
    mode: "EWB" | "EINV_WITH_EWB" | "EINV_NO_EWB";
  } | null>(null);
  const [ewbTransport, setEwbTransport] = useState<TransportDetailsData>({
    ...EMPTY_TRANSPORT_DETAILS,
  });
  const [ewbMeta, setEwbMeta] = useState({
    ewayBillNumber: "",
    ewayBillDate: "",
    irn: "",
    ackNo: "",
    ackDate: "",
  });
  const [savingEwb, setSavingEwb] = useState(false);
  const [ewbError, setEwbError] = useState("");

  const openEwbModal = (inv: any, mode: "EWB" | "EINV_WITH_EWB" | "EINV_NO_EWB") => {
    setEwbError("");
    const baseTransport =
      inv.transportName || inv.vehicleNumber || inv.transportDocNo || inv.transportId
        ? extractTransportDetails(inv)
        : extractTransportDetails(inv.customer);
    setEwbTransport(baseTransport);
    setEwbMeta({
      ewayBillNumber: inv.ewayBillNumber || "",
      ewayBillDate: inv.ewayBillDate ? String(inv.ewayBillDate).slice(0, 10) : "",
      irn: inv.irn || "",
      ackNo: inv.ackNo || "",
      ackDate: inv.ackDate ? String(inv.ackDate).slice(0, 10) : "",
    });
    setEwbModal({ inv, mode });
  };

  const triggerJsonDownload = (data: unknown, fileName: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadEwbOrEinvJson = async (
    inv: any,
    type: "EWB" | "EINV",
    withEwb = true
  ) => {
    try {
      const safeNo = String(inv.invoiceNumber || "INV").replace(/[\\/:*?"<>|]+/g, "-");
      if (type === "EWB") {
        const json = await api<any>(`/sales/${inv.id}/ewb-json`);
        triggerJsonDownload(json, `EWB_${safeNo}.json`);
      } else {
        const json = await api<any>(
          `/sales/${inv.id}/einvoice-json?withEwb=${withEwb ? "true" : "false"}`
        );
        triggerJsonDownload(json, `EINV_${safeNo}.json`);
      }
    } catch (err: any) {
      alert(err?.message || "Failed to generate JSON");
    }
  };

  const handleSaveEwbDetails = async (downloadAfter: boolean) => {
    if (!ewbModal) return;
    setEwbError("");
    setSavingEwb(true);
    try {
      await api(`/sales/${ewbModal.inv.id}/transport-ewb`, {
        method: "PATCH",
        body: JSON.stringify({
          transportDelivery: ewbTransport.transportDelivery || null,
          transportName: ewbTransport.transportName.trim() || null,
          transportPerson: ewbTransport.transportPerson.trim() || null,
          transportPhone: ewbTransport.transportPhone.trim() || null,
          transportId: ewbTransport.transportId.trim() || null,
          vehicleNumber: ewbTransport.vehicleNumber.trim() || null,
          transportDocNo: ewbTransport.transportDocNo.trim() || null,
          transportDocDate: ewbTransport.transportDocDate || null,
          ewayDistance: ewbTransport.ewayDistance ? Number(ewbTransport.ewayDistance) : null,
          ewayBillNumber: ewbMeta.ewayBillNumber.trim() || null,
          ewayBillDate: ewbMeta.ewayBillDate || null,
          irn: ewbMeta.irn.trim() || null,
          ackNo: ewbMeta.ackNo.trim() || null,
          ackDate: ewbMeta.ackDate || null,
        }),
      });
      await load();
      if (downloadAfter) {
        if (ewbModal.mode === "EWB") {
          await handleDownloadEwbOrEinvJson(ewbModal.inv, "EWB");
        } else {
          await handleDownloadEwbOrEinvJson(
            ewbModal.inv,
            "EINV",
            ewbModal.mode === "EINV_WITH_EWB"
          );
        }
      }
      setEwbModal(null);
    } catch (err: any) {
      setEwbError(err?.message || "Failed to save transport / E-Way Bill details");
    } finally {
      setSavingEwb(false);
    }
  };

  const openExportModal = () => {
    setExportDocType(typeFilter);
    setExportScope(selectedInvoiceIds.length > 0 ? "SELECTED" : "FILTERED");
    setExportModalOpen(true);
  };

  const handleExportReport = async () => {
    setExportingReport(true);
    try {
      let sourceRecords: any[] = [];
      if (exportScope === "SELECTED") {
        sourceRecords = invoices.filter((inv) => selectedInvoiceIds.includes(inv.id));
      } else if (exportScope === "FILTERED") {
        sourceRecords = tab === "OUTSTANDING" ? outstandingInvoices : invoices;
      } else {
        const params = new URLSearchParams({ limit: "5000", forExport: "1" });
        if (exportFrom) params.set("from", exportFrom);
        if (exportTo) params.set("to", exportTo);
        if (exportDocType) params.set("invoiceType", exportDocType);
        if (exportStatus) params.set("status", exportStatus);
        const res = await api<{ invoices: any[] }>(`/sales?${params.toString()}`);
        sourceRecords = res.invoices || [];
      }

      if (exportScope === "FILTERED") {
        sourceRecords = sourceRecords.filter((inv) => {
          if (exportDocType && inv.invoiceType !== exportDocType) return false;
          if (exportStatus && inv.status !== exportStatus) return false;
          if (exportFrom && new Date(inv.invoiceDate) < new Date(exportFrom)) return false;
          if (exportTo && new Date(inv.invoiceDate) > new Date(`${exportTo}T23:59:59.999Z`)) return false;
          return true;
        });
      }

      const periodLabel =
        exportFrom || exportTo
          ? `${exportFrom || "Start"} to ${exportTo || "Present"}`
          : exportDocType
            ? `Type: ${exportDocType}`
            : "All Available Records";

      await exportSalesInvoiceReportExcel(sourceRecords, {
        companyName: shop?.name || "NovationBilling",
        periodLabel,
        includeHeld,
      });
      await api("/sales/export-log", {
        method: "POST",
        body: JSON.stringify({
          scope: exportScope,
          count: sourceRecords.length,
          dateFrom: exportFrom || null,
          dateTo: exportTo || null,
          invoiceType: exportDocType || null,
          status: exportStatus || null,
          includeHeld,
        }),
      }).catch(() => {});
      setExportModalOpen(false);
    } catch (err: any) {
      alert(err?.message || "Failed to export sales invoice report.");
    } finally {
      setExportingReport(false);
    }
  };

  // Pay Outstanding modal
  const [payInv, setPayInv] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMode, setPayMode] = useState("CASH");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [paying, setPaying] = useState(false);

  // Payment receipt modal after paying
  const [receiptData, setReceiptData] = useState<{
    payment: any;
    invoice: any;
  } | null>(null);

  const load = async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (typeFilter) params.set("invoiceType", typeFilter);
    if (statusFilter) params.set("status", statusFilter);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    const res = await api<{ invoices: any[] }>(`/sales?${params.toString()}`);
    setInvoices(res.invoices);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      load();
    }, 220);
    return () => clearTimeout(t);
  }, [typeFilter, statusFilter, fromDate, toDate, search]);

  const hasActiveFilters = Boolean(search || typeFilter || statusFilter || fromDate || toDate);
  const clearAllFilters = () => {
    setSearch("");
    setTypeFilter("");
    setStatusFilter("");
    setDatePreset("ALL");
    setFromDate("");
    setToDate("");
  };

  const outstandingInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          inv.balanceAmount > 0 &&
          inv.status !== "CANCELLED" &&
          inv.status !== "HELD" &&
          ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"].includes(inv.invoiceType)
      ),
    [invoices]
  );

  const totalOutstanding = useMemo(
    () => outstandingInvoices.reduce((s, i) => s + i.balanceAmount, 0),
    [outstandingInvoices]
  );

  const openPayModal = (inv: any) => {
    setPayInv(inv);
    setPayAmount(inv.balanceAmount);
    setPayMode("CASH");
    setPayRef("");
    setPayNotes(`Payment against ${inv.invoiceNumber}`);
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInv || payAmount <= 0) return;
    setPaying(true);
    try {
      const res = await api<{ payment: any }>("/accounts/payments", {
        method: "POST",
        body: JSON.stringify({
          partyType: "CUSTOMER",
          customerId: payInv.customerId,
          invoiceId: payInv.id,
          mode: payMode,
          amount: Number(payAmount),
          referenceNo: payRef || null,
          notes: payNotes || null,
        }),
      });
      const paidInvSnapshot = payInv;
      setPayInv(null);
      await load();
      setReceiptData({ payment: res.payment, invoice: paidInvSnapshot });
    } finally {
      setPaying(false);
    }
  };

  const handleCancel = async (inv: any) => {
    if (!confirm(`Cancel ${inv.invoiceNumber}? Stock and balances will be reversed.`)) return;
    await api(`/sales/${inv.id}/cancel`, {
      method: "PUT",
      body: JSON.stringify({ reason: "Cancelled by user" }),
    });
    load();
  };

  const handleConvert = async (inv: any) => {
    const res = await api<{ invoice: PrintableInvoice }>(`/sales/${inv.id}/convert`, {
      method: "POST",
      body: JSON.stringify({ invoiceType: "CASH", paidAmount: inv.totalAmount, paymentMode: "CASH" }),
    });
    load();
    setPrintInv(res.invoice);
  };

  const handleConvertToChallan = async (inv: any) => {
    const res = await api<{ challan: PrintableInvoice }>(`/sales/${inv.id}/to-challan`, {
      method: "POST",
    });
    await load();
    setPrintInv(res.challan);
  };

  const handleFullReturn = async () => {
    if (!returnInv) return;
    await api(`/sales/${returnInv.id}/return`, {
      method: "POST",
      body: JSON.stringify({
        reason: returnReason,
        items: returnInv.items.map((it: any) => ({
          itemId: it.itemId,
          variantId: it.variantId,
          itemName: it.itemName,
          hsnCode: it.hsnCode,
          quantity: it.quantity,
          unitName: it.unitName,
          conversionFactor: it.conversionFactor,
          rate: it.rate,
          gstRate: it.gstRate,
        })),
      }),
    });
    setReturnInv(null);
    load();
  };

  const getDueReminderLink = (inv: any) => {
    const itemsList = Array.isArray(inv.items) && inv.items.length > 0
      ? inv.items
          .map(
            (it: any, idx: number) =>
              `  ${idx + 1}. ${it.itemName} (${it.quantity} ${it.unitName || "pcs"}) - ${formatINR(it.totalAmount)}`
          )
          .join("\n")
      : null;

    const msg = [
      `Dear *${inv.customerName}*,`,
      ``,
      `This is a formal payment reminder from *${shop?.name || "Our Firm"}*${shop?.gstin ? ` (GSTIN: ${shop.gstin})` : ""}.`,
      ``,
      `*Invoice Details:*`,
      `• Invoice No.: *${inv.invoiceNumber}*`,
      `• Purchase / Invoice Date: ${formatDate(inv.invoiceDate)}`,
      inv.dueDate ? `• Due Date: ${formatDate(inv.dueDate)}` : null,
      itemsList ? `*Products Purchased:*\n${itemsList}` : null,
      `• Invoice Total: ${formatINR(inv.totalAmount)}`,
      `• Amount Paid: ${formatINR(inv.paidAmount)}`,
      `• *Balance Due: ${formatINR(inv.balanceAmount)}*`,
      ``,
      shop?.upiId ? `UPI ID for Payment: *${shop.upiId}*` : null,
      shop?.bankName && shop?.accountNumber
        ? `Bank: ${shop.bankName} | A/c: ${shop.accountNumber}${shop.ifscCode ? ` | IFSC: ${shop.ifscCode}` : ""}`
        : null,
      ``,
      `Kindly arrange the outstanding payment at your earliest convenience. Please ignore this message if payment has already been made.`,
      ``,
      `Warm regards,`,
      `*${shop?.name || "Accounts Team"}*`,
      shop?.phone ? `Ph: ${shop.phone}` : null,
    ]
      .filter((line) => line !== null)
      .join("\n");
    return buildWhatsAppUrl(inv.customerPhone || inv.customer?.phone, msg);
  };

  const handleSendInvoicePdfWhatsApp = async (inv: any) => {
    try {
      const fullInv =
        Array.isArray(inv.items) && inv.items.length > 0
          ? inv
          : (await api<{ invoice: any }>(`/invoices/${inv.id}`)).invoice;

      if (!shop) throw new Error("Shop profile is still loading. Please try again.");
      const { doc, fileName } = await buildTallyInvoicePdf(fullInv, shop, {
        copyLabel: "Original for Recipient",
      });
      const pdfBlob = doc.output("blob");
      const pdfFile = new File([pdfBlob], fileName, { type: "application/pdf" });

      const shortMsg = [
        `Dear ${fullInv.customerName},`,
        `Please find attached Tax Invoice *${fullInv.invoiceNumber}* dated ${formatDate(fullInv.invoiceDate)} from *${shop?.name || "Our Firm"}* for *${formatINR(fullInv.totalAmount)}*${fullInv.balanceAmount > 0 ? ` (Balance Due: ${formatINR(fullInv.balanceAmount)})` : " (Paid)"}.`,
        `Thank you for your business!`,
      ].join("\n");

      const nav = navigator as any;
      if (nav.canShare && nav.canShare({ files: [pdfFile] })) {
        await nav.share({
          title: `Invoice ${fullInv.invoiceNumber}`,
          text: shortMsg,
          files: [pdfFile],
        });
        return;
      }

      // Desktop fallback: download the PDF and open WhatsApp with the short formal message
      doc.save(fileName);
      window.open(
        buildWhatsAppUrl(fullInv.customerPhone || fullInv.customer?.phone, shortMsg),
        "_blank",
        "noopener,noreferrer"
      );
    } catch (err: any) {
      alert(err?.message || "Could not prepare invoice PDF for WhatsApp.");
    }
  };

  const getReceiptWhatsAppLink = (payment: any, inv: any) => {
    const msg = [
      `Hello ${inv.customerName},`,
      `Payment Receipt from *${shop?.name || "NovationBilling"}*`,
      `Receipt No: *${payment.receiptNumber}*`,
      `Against Invoice: ${inv.invoiceNumber}`,
      `Date: ${formatDate(payment.paymentDate)}`,
      `Payment Mode: ${payment.mode}`,
      `*Amount Received: ${formatINR(payment.amount)}*`,
      `Thank you for your payment!`,
    ].join("\n");
    return buildWhatsAppUrl(inv.customerPhone || inv.customer?.phone, msg);
  };

  const toggleSelectInvoice = (id: string) => {
    setSelectedInvoiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const visibleInvoices = tab === "OUTSTANDING" ? outstandingInvoices : invoices;
  const allInvoicesSelected =
    visibleInvoices.length > 0 && visibleInvoices.every((i) => selectedInvoiceIds.includes(i.id));
  const toggleSelectAllInvoices = () => {
    if (allInvoicesSelected) setSelectedInvoiceIds([]);
    else setSelectedInvoiceIds(visibleInvoices.map((i) => i.id));
  };

  const baseColumns: ColumnDef<any>[] = [
    {
      id: "select",
      header: () => (
        <input
          type="checkbox"
          checked={allInvoicesSelected}
          onChange={toggleSelectAllInvoices}
          aria-label="Select all invoices"
          className="h-3.5 w-3.5 rounded border-slate-300"
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          checked={selectedInvoiceIds.includes(row.original.id)}
          onChange={() => toggleSelectInvoice(row.original.id)}
          aria-label={`Select ${row.original.invoiceNumber}`}
          className="h-3.5 w-3.5 rounded border-slate-300"
        />
      ),
    },
    {
      accessorKey: "invoiceNumber",
      header: "Invoice #",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-slate-900">{row.original.invoiceNumber}</p>
          <p className="text-[11px] text-slate-400">{row.original.invoiceType}</p>
        </div>
      ),
    },
    {
      accessorKey: "invoiceDate",
      header: "Date",
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{formatDate(row.original.invoiceDate)}</p>
          {row.original.dueDate && (
            <p className="text-[10px] text-slate-400">Due: {formatDate(row.original.dueDate)}</p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "customerName",
      header: "Customer",
      cell: ({ row }) => (
        <div>
          <p className="font-medium">{row.original.customerName}</p>
          {(row.original.customerPhone || row.original.customer?.phone) && (
            <p className="text-[11px] text-slate-400">
              {row.original.customerPhone || row.original.customer?.phone}
            </p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "totalAmount",
      header: "Total",
      cell: ({ row }) => <span className="font-semibold">{formatINR(row.original.totalAmount)}</span>,
    },
    {
      accessorKey: "balanceAmount",
      header: "Balance",
      cell: ({ row }) =>
        row.original.balanceAmount > 0 ? (
          <span className="font-semibold text-rose-600">{formatINR(row.original.balanceAmount)}</span>
        ) : (
          <span className="text-emerald-600">₹0.00</span>
        ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const rawStatus = row.original.status;
        const isInvoiceDoc = ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"].includes(
          row.original.invoiceType
        );
        const s = rawStatus === "ISSUED" && isInvoiceDoc ? "UNPAID" : rawStatus;
        return (
          <Badge
            variant={
              s === "PAID"
                ? "success"
                : s === "CANCELLED"
                  ? "danger"
                  : s === "HELD"
                    ? "info"
                    : "warning"
            }
          >
            {s}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const inv = row.original;

        return (
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setPrintInv(inv)} title="Print / Save PDF">
              <Printer className="h-3.5 w-3.5" />
            </Button>
            {inv.status !== "CANCELLED" && inv.invoiceType !== "CREDIT_NOTE" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate("/create-invoice", { state: { editInvoice: inv } })}
                title="Edit Invoice"
              >
                <Edit2 className="h-3.5 w-3.5 text-slate-700" />
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              onClick={() => navigate("/payment-in", { state: { prefillInvoice: inv } })}
              title="Record Payment In for this Invoice"
            >
              <ArrowDownLeft className="h-3.5 w-3.5" /> Payment In
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const menuHeight = 230;
                const spaceBelow = window.innerHeight - rect.bottom;
                const top =
                  spaceBelow < menuHeight && rect.top > menuHeight
                    ? rect.top - menuHeight
                    : rect.bottom + 6;
                const right = Math.max(12, window.innerWidth - rect.right);
                setActionMenu((prev) =>
                  prev?.inv.id === inv.id ? null : { inv, top, right }
                );
              }}
              title="More Actions"
            >
              <MoreVertical className="h-3.5 w-3.5 text-slate-600" />
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={tab === "ALL" ? "primary" : "outline"}
            onClick={() => setTab("ALL")}
          >
            All Invoices &amp; Returns
          </Button>
          <Button
            size="sm"
            variant={tab === "OUTSTANDING" ? "primary" : "outline"}
            onClick={() => setTab("OUTSTANDING")}
          >
            Pay Outstanding ({outstandingInvoices.length})
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search #, customer, phone, item..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            className="w-36"
            value={datePreset}
            onChange={(e) => {
              const p = e.target.value as DatePresetKey;
              setDatePreset(p);
              if (p !== "CUSTOM") {
                const range = getDatePresetRange(p);
                setFromDate(range.from);
                setToDate(range.to);
              }
            }}
          >
            <option value="ALL">All Dates</option>
            <option value="TODAY">Today</option>
            <option value="YESTERDAY">Yesterday</option>
            <option value="THIS_WEEK">This Week</option>
            <option value="LAST_WEEK">Last Week</option>
            <option value="THIS_MONTH">This Month</option>
            <option value="LAST_MONTH">Last Month</option>
            <option value="THIS_QUARTER">This Quarter</option>
            <option value="THIS_FY">This FY</option>
            <option value="CUSTOM">Custom Range</option>
          </Select>
          {datePreset === "CUSTOM" && (
            <>
              <Input type="date" className="w-36" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <Input type="date" className="w-36" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </>
          )}
          {tab === "ALL" && (
            <>
              <Select
                className="w-36"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="">All Types</option>
                <option value="REGULAR">Regular</option>
                <option value="BILL_OF_SUPPLY">Bill of Supply</option>
                <option value="CASH">Cash Invoices</option>
                <option value="CREDIT">Credit Invoices</option>
                <option value="CHALLAN">Delivery Challans</option>
                <option value="CREDIT_NOTE">Credit Notes</option>
              </Select>
              <Select
                className="w-32"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Status</option>
                <option value="PAID">Paid</option>
                <option value="PARTIAL">Partial</option>
                <option value="UNPAID">Unpaid</option>
                <option value="CANCELLED">Cancelled</option>
              </Select>
            </>
          )}
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearAllFilters}>
              Clear
            </Button>
          )}
          <Button variant="outline" onClick={openExportModal}>
            <FileDown className="h-3.5 w-3.5 text-emerald-600" /> Export
          </Button>
        </div>
      </div>

      {tab === "OUTSTANDING" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 no-print">
          <Card className="p-4">
            <p className="text-xs text-slate-500">Pending Invoices</p>
            <p className="text-xl font-bold text-slate-900">{outstandingInvoices.length}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500">Total Outstanding Due</p>
            <p className="text-xl font-bold text-rose-600">{formatINR(totalOutstanding)}</p>
          </Card>
        </div>
      )}

      <DataTable
        data={tab === "OUTSTANDING" ? outstandingInvoices : invoices}
        columns={baseColumns}
      />

      <InvoicePrintModal invoice={printInv} onClose={() => setPrintInv(null)} />

      {/* Sales Return Modal */}
      <Dialog
        open={Boolean(returnInv)}
        onClose={() => setReturnInv(null)}
        title={`Sales Return — ${returnInv?.invoiceNumber}`}
      >
        <div className="space-y-3 text-sm">
          <p className="text-slate-600">
            This will issue a Credit Note for{" "}
            <span className="font-bold">{formatINR(returnInv?.totalAmount)}</span>, restore item
            stock, and adjust customer balance.
          </p>
          <Input
            placeholder="Reason for return"
            value={returnReason}
            onChange={(e) => setReturnReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReturnInv(null)}>
              Close
            </Button>
            <Button variant="danger" onClick={handleFullReturn}>
              Confirm Credit Note
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Pay Outstanding Modal */}
      <Dialog
        open={Boolean(payInv)}
        onClose={() => setPayInv(null)}
        title={`Pay Outstanding — ${payInv?.invoiceNumber}`}
      >
        {payInv && (
          <form onSubmit={handlePaySubmit} className="space-y-3 text-xs">
            <div className="rounded-lg bg-slate-50 p-3 border border-slate-200 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Customer:</span>
                <span className="font-semibold">{payInv.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Invoice Total:</span>
                <span>{formatINR(payInv.totalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Balance Due:</span>
                <span className="font-bold text-rose-600">{formatINR(payInv.balanceAmount)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium">Amount to Pay (₹)</label>
                <Input
                  type="number"
                  min={1}
                  max={payInv.balanceAmount}
                  step="any"
                  value={payAmount || ""}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Payment Mode</label>
                <Select value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CHEQUE">Cheque</option>
                </Select>
              </div>
            </div>

            <Input
              placeholder="UTR / Reference / Cheque No. (Optional)"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
            <Input
              placeholder="Notes"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPayInv(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={paying}>
                {paying ? "Recording..." : "Record Payment & Get Receipt"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* Payment Receipt Modal with PDF Print & WhatsApp Share */}
      <Dialog
        open={Boolean(receiptData)}
        onClose={() => setReceiptData(null)}
        title={`Payment Receipt — ${receiptData?.payment?.receiptNumber}`}
      >
        {receiptData && (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-slate-300 p-4 space-y-2">
              <div className="border-b pb-2 text-center">
                <p className="font-bold text-base text-slate-900">{shop?.name || "NovationBilling"}</p>
                <p className="text-xs text-slate-500">Official Payment Receipt</p>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Receipt #:</span>
                <span className="font-bold">{receiptData.payment.receiptNumber}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Against Invoice:</span>
                <span className="font-semibold">{receiptData.invoice.invoiceNumber}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Date:</span>
                <span>{formatDate(receiptData.payment.paymentDate)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Customer:</span>
                <span className="font-semibold">{receiptData.invoice.customerName}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Payment Mode:</span>
                <span>{receiptData.payment.mode}</span>
              </div>
              <div className="flex justify-between border-t pt-2 text-base font-bold text-emerald-700">
                <span>Amount Received:</span>
                <span>{formatINR(receiptData.payment.amount)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 no-print">
              <Button variant="outline" onClick={() => window.print()}>
                <FileDown className="h-4 w-4" /> Save PDF / Print
              </Button>
              <a
                href={getReceiptWhatsAppLink(receiptData.payment, receiptData.invoice)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" /> Send on WhatsApp
              </a>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Export Invoices & Returns"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            Generate a 2-sheet Excel workbook (<code>Invoices</code> &amp;{" "}
            <code>Invoice Items</code>) matching your selected scope and filters.
          </p>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">Export Scope</label>
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                size="sm"
                variant={exportScope === "ALL" ? "primary" : "outline"}
                onClick={() => setExportScope("ALL")}
              >
                All Records
              </Button>
              <Button
                type="button"
                size="sm"
                variant={exportScope === "FILTERED" ? "primary" : "outline"}
                onClick={() => setExportScope("FILTERED")}
              >
                Filtered ({visibleInvoices.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={exportScope === "SELECTED" ? "primary" : "outline"}
                disabled={selectedInvoiceIds.length === 0}
                onClick={() => setExportScope("SELECTED")}
              >
                Selected ({selectedInvoiceIds.length})
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Start Date</label>
              <Input type="date" value={exportFrom} onChange={(e) => setExportFrom(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">End Date</label>
              <Input type="date" value={exportTo} onChange={(e) => setExportTo(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Document Type</label>
              <Select value={exportDocType} onChange={(e) => setExportDocType(e.target.value)}>
                <option value="">All Types</option>
                <option value="REGULAR">Regular GST Invoice</option>
                <option value="BILL_OF_SUPPLY">Bill of Supply</option>
                <option value="CHALLAN">Delivery Challan</option>
                <option value="QUOTATION">Quotation</option>
                <option value="PROFORMA">Proforma</option>
                <option value="CREDIT_NOTE">Credit Note / Return</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Status</label>
              <Select value={exportStatus} onChange={(e) => setExportStatus(e.target.value)}>
                <option value="">All Statuses</option>
                <option value="PAID">Paid</option>
                <option value="PARTIAL">Partial</option>
                <option value="UNPAID">Unpaid</option>
                <option value="CANCELLED">Cancelled</option>
              </Select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeHeld}
              onChange={(e) => setIncludeHeld(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300"
            />
            <span>Include held drafts (excluded by default)</span>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <Button type="button" variant="outline" onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleExportReport} disabled={exportingReport}>
              <FileDown className="h-4 w-4" />
              {exportingReport ? "Generating Excel..." : "Export Excel"}
            </Button>
          </div>
        </div>
      </Dialog>

      {actionMenu && (() => {
        const inv = actionMenu.inv;
        const isUnpaid =
          inv.balanceAmount > 0 &&
          inv.status !== "CANCELLED" &&
          inv.status !== "HELD" &&
          ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"].includes(inv.invoiceType);
        return (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setActionMenu(null)}
            />
            <div
              style={{ top: actionMenu.top, right: actionMenu.right }}
              className="fixed z-50 w-56 rounded-xl border border-slate-200 bg-white py-1.5 shadow-2xl"
            >
              {isUnpaid && inv.customerId && (
                <button
                  type="button"
                  onClick={() => {
                    setActionMenu(null);
                    openPayModal(inv);
                  }}
                  className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                >
                  <IndianRupee className="h-3.5 w-3.5" /> Quick Pay Outstanding
                </button>
              )}
              {isUnpaid && (
                <a
                  href={getDueReminderLink(inv)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setActionMenu(null)}
                  className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp Reminder
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setActionMenu(null);
                  handleSendInvoicePdfWhatsApp(inv);
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" /> Send Invoice PDF (WhatsApp)
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionMenu(null);
                  navigate("/create-invoice", { state: { duplicateFrom: inv } });
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-indigo-700 hover:bg-indigo-50 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate Invoice
              </button>
              {inv.status !== "CANCELLED" &&
                ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"].includes(inv.invoiceType) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionMenu(null);
                      handleConvertToChallan(inv);
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                  >
                    <Truck className="h-3.5 w-3.5" /> Convert to Del. Challan
                  </button>
                )}
              {(inv.status === "HELD" ||
                inv.invoiceType === "QUOTATION" ||
                inv.invoiceType === "PROFORMA") && (
                <button
                  type="button"
                  onClick={() => {
                    setActionMenu(null);
                    handleConvert(inv);
                  }}
                  className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" /> Convert to Tax Invoice
                </button>
              )}
              {inv.status !== "CANCELLED" &&
                ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"].includes(inv.invoiceType) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setActionMenu(null);
                        setReturnInv(inv);
                      }}
                      className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-amber-700 hover:bg-amber-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Sales Return / Credit Note
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionMenu(null);
                        handleCancel(inv);
                      }}
                      className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel Invoice
                    </button>
                  </>
                )}

              <div className="my-1 border-t border-slate-100" />
              <div className="bg-emerald-50/70 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                E-way Bill
              </div>
              <button
                type="button"
                onClick={() => {
                  setActionMenu(null);
                  openEwbModal(inv, "EWB");
                }}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-emerald-50 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Truck className="h-3.5 w-3.5 text-amber-600" /> Generate E-way Bill
                </span>
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">₹</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionMenu(null);
                  handleDownloadEwbOrEinvJson(inv, "EWB");
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-emerald-600 hover:text-white cursor-pointer"
              >
                <FileCode2 className="h-3.5 w-3.5" /> Download E-way Bill JSON
              </button>

              <div className="my-1 border-t border-slate-100" />
              <div className="bg-emerald-50/70 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                E-Invoice
              </div>
              <button
                type="button"
                onClick={() => {
                  setActionMenu(null);
                  openEwbModal(inv, "EINV_WITH_EWB");
                }}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-emerald-50 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FileCode2 className="h-3.5 w-3.5 text-amber-600" /> Generate E-Invoice with EWB
                </span>
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">₹</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionMenu(null);
                  openEwbModal(inv, "EINV_NO_EWB");
                }}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-emerald-50 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FileCode2 className="h-3.5 w-3.5 text-amber-600" /> Generate E-Invoice w/o EWB
                </span>
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">₹</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionMenu(null);
                  handleDownloadEwbOrEinvJson(inv, "EINV", true);
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-emerald-600 hover:text-white cursor-pointer"
              >
                <FileCode2 className="h-3.5 w-3.5" /> Download E-Invoice JSON
              </button>
            </div>
          </>
        );
      })()}

      {/* E-Way Bill / E-Invoice & Transport Details Modal */}
      <Dialog
        open={Boolean(ewbModal)}
        onClose={() => setEwbModal(null)}
        title={
          ewbModal?.mode === "EWB"
            ? `E-Way Bill & Transport — ${ewbModal?.inv?.invoiceNumber}`
            : ewbModal?.mode === "EINV_WITH_EWB"
              ? `E-Invoice with EWB — ${ewbModal?.inv?.invoiceNumber}`
              : `E-Invoice (w/o EWB) — ${ewbModal?.inv?.invoiceNumber}`
        }
        maxWidth="max-w-2xl"
      >
        {ewbModal && (
          <div className="space-y-4 text-xs">
            {ewbError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                {ewbError}
              </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap justify-between gap-2">
              <span>
                Party: <strong>{ewbModal.inv.customerName}</strong>{" "}
                {ewbModal.inv.customerGstin ? `(${ewbModal.inv.customerGstin})` : "(Unregistered)"}
              </span>
              <span>
                Invoice Value: <strong>{formatINR(ewbModal.inv.totalAmount)}</strong>
              </span>
            </div>

            {ewbModal.mode !== "EINV_NO_EWB" && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                <h4 className="font-bold text-slate-800 border-b border-slate-100 pb-1.5">
                  Customer / Transport Details (Required for E-Way Bill)
                </h4>
                <TransportDetailsSection value={ewbTransport} onChange={setEwbTransport} />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 border-t border-slate-100 pt-2.5">
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">E-Way Bill No. (if generated)</label>
                    <Input
                      placeholder="12-digit EWB Number"
                      value={ewbMeta.ewayBillNumber}
                      onChange={(e) => setEwbMeta({ ...ewbMeta, ewayBillNumber: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">E-Way Bill Date</label>
                    <Input
                      type="date"
                      value={ewbMeta.ewayBillDate}
                      onChange={(e) => setEwbMeta({ ...ewbMeta, ewayBillDate: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            )}

            {ewbModal.mode !== "EWB" && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                <h4 className="font-bold text-slate-800 border-b border-slate-100 pb-1.5">
                  E-Invoice IRN Details (Optional — from NIC Portal)
                </h4>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block font-medium text-slate-700">IRN (Invoice Reference Number)</label>
                    <Input
                      placeholder="64-char IRN from IRP"
                      value={ewbMeta.irn}
                      onChange={(e) => setEwbMeta({ ...ewbMeta, irn: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">Ack No.</label>
                    <Input
                      placeholder="Ack Number"
                      value={ewbMeta.ackNo}
                      onChange={(e) => setEwbMeta({ ...ewbMeta, ackNo: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">Ack Date</label>
                    <Input
                      type="date"
                      value={ewbMeta.ackDate}
                      onChange={(e) => setEwbMeta({ ...ewbMeta, ackDate: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setEwbModal(null)}>
                Cancel
              </Button>
              <Button
                variant="outline"
                onClick={() => handleSaveEwbDetails(false)}
                disabled={savingEwb}
              >
                {savingEwb ? "Saving..." : "Save Details"}
              </Button>
              <Button onClick={() => handleSaveEwbDetails(true)} disabled={savingEwb}>
                <FileCode2 className="h-3.5 w-3.5" />
                {savingEwb
                  ? "Generating..."
                  : ewbModal.mode === "EWB"
                    ? "Save & Download E-Way Bill JSON"
                    : "Save & Download E-Invoice JSON"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
