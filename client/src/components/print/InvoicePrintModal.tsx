import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Printer, MessageCircle, Mail, X, FileDown, Eye } from "lucide-react";
import { useAuth } from "@/store/auth";
import { amountInWords, formatDate, formatINR } from "@/lib/format";
import { Button, Select } from "@/components/ui";
import { buildTallyInvoicePdf, type InvoiceCopyLabel } from "@/lib/tallyInvoicePdf";

export interface PrintableInvoice {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  status: string;
  customerName: string;
  customerPhone?: string | null;
  customerGstin?: string | null;
  customerState: string;
  customerStateCode?: string | null;
  customer?: {
    address?: string | null;
    city?: string | null;
    pincode?: string | null;
  } | null;
  isInterState: boolean;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  additionalChargeName?: string | null;
  additionalChargeAmount?: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  invoiceDate: string;
  poNumber?: string | null;
  poDate?: string | null;
  customFields?: string | null;
  reverseCharge?: boolean;
  irn?: string | null;
  signedQrCode?: string | null;
  notes?: string | null;
  items: {
    id: string;
    itemName: string;
    itemNote?: string | null;
    hsnCode?: string | null;
    quantity: number;
    unitName: string;
    rate: number;
    discountAmount: number;
    taxableAmount: number;
    gstRate: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    totalAmount: number;
  }[];
}

export function InvoicePrintModal({
  invoice,
  onClose,
}: {
  invoice: PrintableInvoice | null;
  onClose: () => void;
}) {
  const { shop: authShop } = useAuth();
  const [format, setFormat] = useState<"A4" | "A5" | "THERMAL">("A4");
  const [copyLabel, setCopyLabel] = useState<InvoiceCopyLabel>("Original for Recipient");
  const [busyPdf, setBusyPdf] = useState(false);

  if (!invoice) return null;

  const shop = authShop || {
    id: "default",
    name: "NovationBilling",
    address: "",
    city: "",
    state: "",
    stateCode: "27",
    pincode: "",
    gstin: "",
    phone: "",
    email: "",
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    branchName: "",
    upiId: "",
    invoiceTerms: "",
    invoicePrefix: "INV",
    quotationPrefix: "QUO",
    challanPrefix: "DC",
    proformaPrefix: "PF",
    creditNotePrefix: "CN",
    purchasePrefix: "PUR",
    poPrefix: "PO",
    debitNotePrefix: "DN",
    receiptPrefix: "RCP",
  };

  const upiUri = shop.upiId
    ? `upi://pay?pa=${encodeURIComponent(shop.upiId)}&pn=${encodeURIComponent(shop.name)}&am=${invoice.totalAmount}&tn=${encodeURIComponent(invoice.invoiceNumber)}&cu=INR`
    : "";

  const whatsappText = encodeURIComponent(
    `Hello ${invoice.customerName},\nThank you for shopping at ${shop.name}.\nInvoice: ${invoice.invoiceNumber}\nDate: ${formatDate(invoice.invoiceDate)}\nTotal: ${formatINR(invoice.totalAmount)}\nPaid: ${formatINR(invoice.paidAmount)}\nBalance: ${formatINR(invoice.balanceAmount)}`
  );
  const whatsappUrl = `https://wa.me/${invoice.customerPhone ? "91" + invoice.customerPhone.replace(/\D/g, "").slice(-10) : ""}?text=${whatsappText}`;
  const mailUrl = `mailto:?subject=${encodeURIComponent(`Invoice ${invoice.invoiceNumber} from ${shop.name}`)}&body=${whatsappText}`;

  const handleDownloadPdf = async () => {
    setBusyPdf(true);
    try {
      const { doc, fileName } = await buildTallyInvoicePdf(invoice, shop as any, { copyLabel });
      doc.save(fileName);
    } finally {
      setBusyPdf(false);
    }
  };

  const handlePreviewPdf = async () => {
    setBusyPdf(true);
    try {
      const { doc } = await buildTallyInvoicePdf(invoice, shop as any, { copyLabel });
      const blobUrl = doc.output("bloburl");
      window.open(blobUrl, "_blank", "noopener,noreferrer");
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/60 overflow-y-auto p-4">
      {/* Toolbar */}
      <div className="mx-auto mb-4 flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 shadow-lg no-print">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 uppercase">Format:</span>
          {(["A4", "A5", "THERMAL"] as const).map((fmt) => (
            <Button
              key={fmt}
              size="sm"
              variant={format === fmt ? "primary" : "outline"}
              onClick={() => setFormat(fmt)}
            >
              {fmt === "THERMAL" ? "80mm Thermal" : fmt === "A4" ? "Tally A4" : fmt}
            </Button>
          ))}
          {format === "A4" && (
            <Select
              className="h-8 w-44 text-xs"
              value={copyLabel}
              onChange={(e) => setCopyLabel(e.target.value as InvoiceCopyLabel)}
            >
              <option value="Original for Recipient">Original for Recipient</option>
              <option value="Duplicate for Transporter">Duplicate for Transporter</option>
              <option value="Triplicate for Supplier">Triplicate for Supplier</option>
            </Select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={handlePreviewPdf} disabled={busyPdf}>
            <Eye className="h-3.5 w-3.5" /> Preview
          </Button>
          <Button size="sm" onClick={handleDownloadPdf} disabled={busyPdf}>
            <FileDown className="h-3.5 w-3.5" /> {busyPdf ? "Generating..." : "Download PDF"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
          >
            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
          </a>
          <a
            href={mailUrl}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Mail className="h-3.5 w-3.5" /> Email
          </a>
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Printable Sheet */}
      <div
        className={`mx-auto bg-white shadow-xl text-slate-900 ${
          format === "THERMAL"
            ? "print-thermal w-[300px] p-3 text-[11px]"
            : format === "A5"
              ? "print-a5 w-[560px] p-6 text-xs"
              : "print-a4 w-full max-w-4xl p-8 text-sm"
        }`}
      >
        {format === "THERMAL" ? (
          <div className="space-y-2 font-mono">
            <div className="text-center border-b border-dashed border-slate-400 pb-2">
              <p className="font-bold text-sm">{shop.name}</p>
              <p>{shop.address}, {shop.city}</p>
              <p>Ph: {shop.phone}</p>
              {shop.gstin && <p>GSTIN: {shop.gstin}</p>}
            </div>
            <div className="flex justify-between text-[10px]">
              <span>{invoice.invoiceType}: {invoice.invoiceNumber}</span>
              <span>{formatDate(invoice.invoiceDate)}</span>
            </div>
            <p className="text-[10px]">Cust: {invoice.customerName}</p>
            <table className="w-full border-t border-b border-dashed border-slate-400 py-1 text-[10px]">
              <thead>
                <tr className="text-left">
                  <th>Item</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Amt</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((it) => (
                  <tr key={it.id}>
                    <td className="pr-1">{it.itemName}</td>
                    <td className="text-right whitespace-nowrap">
                      {it.quantity} {it.unitName}
                    </td>
                    <td className="text-right">{it.totalAmount.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-0.5 text-[11px]">
              <div className="flex justify-between">
                <span>Taxable:</span>
                <span>{invoice.taxableAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>GST:</span>
                <span>
                  {(invoice.cgstAmount + invoice.sgstAmount + invoice.igstAmount).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-xs border-t border-dashed border-slate-400 pt-1">
                <span>TOTAL:</span>
                <span>{formatINR(invoice.totalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span>Paid:</span>
                <span>{formatINR(invoice.paidAmount)}</span>
              </div>
              {invoice.balanceAmount > 0 && (
                <div className="flex justify-between font-semibold">
                  <span>Balance Due:</span>
                  <span>{formatINR(invoice.balanceAmount)}</span>
                </div>
              )}
            </div>
            {(shop.upiQrUrl || upiUri) && (
              <div className="flex flex-col items-center pt-2">
                {shop.upiQrUrl ? (
                  <img src={shop.upiQrUrl} alt="UPI QR" className="h-20 w-20 object-contain" />
                ) : (
                  <QRCodeSVG value={upiUri} size={84} />
                )}
                <span className="text-[9px] mt-1">Scan to Pay via UPI</span>
              </div>
            )}
            <p className="text-center text-[10px] pt-2 border-t border-dashed border-slate-400">
              Thank You! Visit Again.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Header */}
            <div className="flex justify-between items-start border-b-2 border-slate-800 pb-4">
              <div className="flex items-start gap-3">
                {shop.logoUrl && (
                  <img
                    src={shop.logoUrl}
                    alt={shop.name}
                    className="h-14 w-14 rounded object-contain border border-slate-200 p-1"
                  />
                )}
                <div>
                  <h2 className="text-xl font-bold text-slate-900">{shop.name}</h2>
                  <p className="text-slate-600">{shop.address}, {shop.city}, {shop.state} - {shop.pincode}</p>
                  <p className="text-slate-600">Phone: {shop.phone} | Email: {shop.email}</p>
                  <p className="font-semibold text-slate-800 mt-1">GSTIN: {shop.gstin}</p>
                </div>
              </div>
              <div className="text-right">
                <span className="inline-block rounded bg-slate-900 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
                  {invoice.invoiceType === "QUOTATION"
                    ? "Quotation / Estimate"
                    : invoice.invoiceType === "CHALLAN"
                      ? "Delivery Challan"
                      : invoice.invoiceType === "PROFORMA"
                        ? "Proforma Invoice"
                        : invoice.invoiceType === "CREDIT_NOTE"
                          ? "Credit Note"
                          : "Tax Invoice"}
                </span>
                <p className="mt-2 font-bold text-base">{invoice.invoiceNumber}</p>
                <p className="text-slate-600">Date: {formatDate(invoice.invoiceDate)}</p>
                {invoice.poNumber && (
                  <p className="text-slate-600">
                    PO #: {invoice.poNumber} {invoice.poDate ? `(${formatDate(invoice.poDate)})` : ""}
                  </p>
                )}
                {(() => {
                  try {
                    const cfs = invoice.customFields ? JSON.parse(invoice.customFields) : [];
                    return Array.isArray(cfs)
                      ? cfs.map((cf: any, i: number) => (
                          <p key={i} className="text-slate-600">
                            {cf.label}: {cf.value}
                          </p>
                        ))
                      : null;
                  } catch {
                    return null;
                  }
                })()}
                <p className="text-slate-600">Status: {invoice.status}</p>
              </div>
            </div>

            {/* Bill To */}
            <div className="grid grid-cols-2 gap-4 rounded-lg bg-slate-50 p-3 border border-slate-200">
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500">Bill To</p>
                <p className="font-bold text-slate-900">{invoice.customerName}</p>
                {invoice.customerPhone && <p>Ph: {invoice.customerPhone}</p>}
                {invoice.customerGstin && <p>GSTIN: {invoice.customerGstin}</p>}
                <p>Place of Supply: {invoice.customerState}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold uppercase text-slate-500">Bank Details</p>
                <p>{shop.bankName} ({shop.branchName})</p>
                <p>A/C: {shop.accountNumber}</p>
                <p>IFSC: {shop.ifscCode}</p>
              </div>
            </div>

            {/* Line Items */}
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="border border-slate-300 px-2 py-1.5 text-left">#</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Item</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">HSN</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Qty</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Rate</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Taxable</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">GST</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((it, idx) => (
                  <tr key={it.id}>
                    <td className="border border-slate-300 px-2 py-1.5">{idx + 1}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-medium">{it.itemName}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{it.hsnCode || "-"}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {it.quantity} {it.unitName}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {it.rate.toFixed(2)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {it.taxableAmount.toFixed(2)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {it.gstRate}%
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold">
                      {it.totalAmount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Summary + UPI QR */}
            <div className="grid grid-cols-12 gap-4 items-start">
              <div className="col-span-7 space-y-2">
                <div className="rounded bg-slate-50 p-2.5 border border-slate-200">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">Amount in Words</p>
                  <p className="font-semibold text-slate-800">{amountInWords(invoice.totalAmount)}</p>
                </div>
                {(shop.upiQrUrl || upiUri) && (
                  <div className="flex items-center gap-3 pt-1">
                    {shop.upiQrUrl ? (
                      <img
                        src={shop.upiQrUrl}
                        alt="UPI QR"
                        className="h-20 w-20 rounded border border-slate-200 object-contain p-1"
                      />
                    ) : (
                      <QRCodeSVG value={upiUri} size={76} />
                    )}
                    <div className="text-xs text-slate-600">
                      <p className="font-semibold text-slate-800">Pay via UPI</p>
                      {shop.upiId && <p>{shop.upiId}</p>}
                    </div>
                  </div>
                )}
              </div>
              <div className="col-span-5 space-y-1.5 border border-slate-300 rounded-lg p-3 text-xs">
                <div className="flex justify-between">
                  <span>Taxable Value:</span>
                  <span>{formatINR(invoice.taxableAmount)}</span>
                </div>
                {invoice.isInterState ? (
                  <div className="flex justify-between">
                    <span>IGST:</span>
                    <span>{formatINR(invoice.igstAmount)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span>CGST:</span>
                      <span>{formatINR(invoice.cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST:</span>
                      <span>{formatINR(invoice.sgstAmount)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span>Round Off:</span>
                  <span>{invoice.roundOff.toFixed(2)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold">
                  <span>Grand Total:</span>
                  <span>{formatINR(invoice.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Paid:</span>
                  <span>{formatINR(invoice.paidAmount)}</span>
                </div>
                {invoice.balanceAmount > 0 && (
                  <div className="flex justify-between text-rose-600 font-semibold">
                    <span>Balance Due:</span>
                    <span>{formatINR(invoice.balanceAmount)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Footer Terms & Signature */}
            <div className="flex justify-between items-end border-t border-slate-300 pt-4 text-[11px] text-slate-600">
              <div className="max-w-md whitespace-pre-line">
                <p className="font-semibold text-slate-800 mb-0.5">Terms &amp; Conditions:</p>
                {shop.invoiceTerms}
              </div>
              <div className="text-right">
                <p className="font-semibold text-slate-800 mb-2">For {shop.name}</p>
                {shop.signatureUrl ? (
                  <img
                    src={shop.signatureUrl}
                    alt="Authorized Signatory"
                    className="ml-auto mb-1 h-12 max-w-[140px] object-contain"
                  />
                ) : (
                  <div className="h-8" />
                )}
                <p className="border-t border-slate-400 pt-1">Authorized Signatory</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
