import type { ShopProfile } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";

function onesTens(n: number): string {
  const ones = [
    "",
    "ONE",
    "TWO",
    "THREE",
    "FOUR",
    "FIVE",
    "SIX",
    "SEVEN",
    "EIGHT",
    "NINE",
    "TEN",
    "ELEVEN",
    "TWELVE",
    "THIRTEEN",
    "FOURTEEN",
    "FIFTEEN",
    "SIXTEEN",
    "SEVENTEEN",
    "EIGHTEEN",
    "NINETEEN",
  ];
  const tens = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];
  if (n < 20) return ones[n];
  return `${tens[Math.floor(n / 10)]}${n % 10 ? " " + ones[n % 10] : ""}`;
}

function intToIndianWords(num: number): string {
  if (num === 0) return "ZERO";
  let n = Math.floor(Math.abs(num));
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  if (crore) {
    parts.push(`${intToIndianWords(crore)} CRORE`);
    n %= 10000000;
  }
  const lakh = Math.floor(n / 100000);
  if (lakh) {
    parts.push(`${onesTens(lakh)} LAKH`);
    n %= 100000;
  }
  const thousand = Math.floor(n / 1000);
  if (thousand) {
    parts.push(`${onesTens(thousand)} THOUSAND`);
    n %= 1000;
  }
  const hundred = Math.floor(n / 100);
  if (hundred) {
    parts.push(`${onesTens(hundred)} HUNDRED`);
    n %= 100;
  }
  if (n > 0) {
    parts.push(onesTens(n));
  }
  return parts.join(" ").trim();
}

export function amountInIndianWords(amount: number): string {
  const abs = Math.abs(Number(amount || 0));
  const rupees = Math.floor(abs);
  const paise = Math.round((abs - rupees) * 100);
  if (paise > 0) {
    return `${intToIndianWords(rupees)} RUPEES AND ${intToIndianWords(paise)} PAISE ONLY`;
  }
  return `${intToIndianWords(rupees)} RUPEES ONLY`;
}

export function printPaymentVoucher(payment: any, shop: ShopProfile | null | undefined) {
  const w = window.open("", "_blank", "width=900,height=780");
  if (!w) return;

  const esc = (v: unknown) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const isReceipt = payment.direction === "IN";
  const voucherTitle = isReceipt ? "RECEIPT VOUCHER" : "PAYMENT VOUCHER";
  const partyLabel = isReceipt ? "Customer Details" : "Vendor Details";
  const party = payment.customer || payment.vendor || {};

  const shopAddr = [
    shop?.address,
    [shop?.city, shop?.state].filter(Boolean).join(", "),
    shop?.pincode ? `- ${shop.pincode}` : "",
  ]
    .filter(Boolean)
    .join("<br/>");

  const partyAddr = [
    party.address,
    [party.city, party.state].filter(Boolean).join(", "),
    party.pincode || "",
  ]
    .filter(Boolean)
    .join(", ");

  const linkedDoc = payment.invoice
    ? `Invoice No. : <strong>${esc(payment.invoice.invoiceNumber)}</strong>${
        payment.invoice.invoiceDate ? ` [ <em>${esc(formatDate(payment.invoice.invoiceDate))}</em> ]` : ""
      }`
    : payment.purchase
      ? `Purchase No. : <strong>${esc(payment.purchase.purchaseNumber)}</strong>${
          payment.purchase.vendorBillNo ? ` (Bill: ${esc(payment.purchase.vendorBillNo)})` : ""
        }${
          payment.purchase.purchaseDate ? ` [ <em>${esc(formatDate(payment.purchase.purchaseDate))}</em> ]` : ""
        }`
      : `<em>On Account / Advance Payment</em>`;

  const termsHtml = (shop?.invoiceTerms || "")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => `<div>${esc(line)}</div>`)
    .join("");

  const amountNum = Number(payment.amount || 0);

  w.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(voucherTitle)} - ${esc(payment.receiptNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 12px; font-size: 11px; }
    .top-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 10px; }
    .brand-left { display: flex; gap: 12px; align-items: flex-start; max-width: 60%; }
    .logo { max-height: 54px; max-width: 90px; object-fit: contain; }
    .shop-name { font-size: 18px; font-weight: 700; margin: 0 0 3px; color: #0f172a; }
    .shop-addr { line-height: 1.4; color: #334155; }
    .contact-right { text-align: right; line-height: 1.5; font-size: 10.5px; color: #334155; }
    .contact-right strong { color: #0f172a; }
    .box { border: 1.5px solid #1e3a8a; }
    .banner { display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; border-bottom: 1.5px solid #1e3a8a; background: #f8fafc; }
    .banner-gst { font-size: 11px; font-weight: 700; color: #0f172a; }
    .banner-title { font-size: 15px; font-weight: 800; color: #1e3a8a; letter-spacing: 0.5px; }
    .meta-grid { display: grid; grid-template-columns: 1.35fr 1fr; border-bottom: 1.5px solid #1e3a8a; }
    .meta-left { border-right: 1.5px solid #1e3a8a; }
    .sub-head { font-weight: 700; text-align: center; padding: 4px 8px; border-bottom: 1px solid #cbd5e1; background: #f1f5f9; font-size: 10.5px; }
    .kv-table { width: 100%; border-collapse: collapse; }
    .kv-table td { padding: 3px 8px; vertical-align: top; font-size: 10.5px; }
    .kv-table td.lbl { width: 95px; font-weight: 700; color: #334155; }
    .items-table { width: 100%; border-collapse: collapse; }
    .items-table th { border-bottom: 1.5px solid #1e3a8a; border-right: 1px solid #cbd5e1; padding: 6px 8px; background: #f1f5f9; font-size: 10.5px; text-align: left; }
    .items-table th:last-child { border-right: none; text-align: right; }
    .items-table td { padding: 10px 8px; border-right: 1px solid #cbd5e1; vertical-align: top; }
    .items-table td:last-child { border-right: none; text-align: right; }
    .spacer-row td { height: 220px; border-bottom: 1.5px solid #1e3a8a; }
    .subtotal-row td { border-bottom: 1.5px solid #1e3a8a; padding: 5px 8px; font-weight: 700; }
    .words-grid { display: grid; grid-template-columns: 1.35fr 1fr; border-bottom: 1.5px solid #1e3a8a; }
    .words-left { border-right: 1.5px solid #1e3a8a; }
    .words-val { padding: 8px; font-weight: 600; font-size: 10.5px; text-transform: uppercase; }
    .total-row { display: flex; justify-content: space-between; padding: 6px 8px; font-weight: 800; font-size: 12px; border-bottom: 1px solid #cbd5e1; background: #f8fafc; }
    .cert-row { padding: 4px 8px; text-align: center; font-size: 9.5px; border-bottom: 1px solid #cbd5e1; color: #334155; }
    .eoe-row { padding: 3px 8px; text-align: right; font-size: 9.5px; font-weight: 700; border-bottom: 1px solid #cbd5e1; }
    .footer-grid { display: grid; grid-template-columns: 1.35fr 1fr; min-height: 110px; }
    .terms-box { border-right: 1.5px solid #1e3a8a; padding: 8px; font-size: 10px; line-height: 1.45; color: #334155; }
    .sign-box { display: flex; flex-direction: column; justify-content: space-between; text-align: center; padding: 6px 8px; }
    .sign-for { font-weight: 700; font-size: 11px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
    .sign-img { max-height: 44px; max-width: 140px; object-fit: contain; margin: 6px auto; }
    .sign-lbl { border-top: 1px solid #cbd5e1; padding-top: 4px; font-size: 10px; font-weight: 600; }
    .page-no { text-align: right; margin-top: 6px; font-size: 10px; font-weight: 600; color: #475569; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="top-header">
    <div class="brand-left">
      ${shop?.logoUrl ? `<img src="${esc(shop.logoUrl)}" class="logo" alt="Logo" />` : ""}
      <div>
        <div class="shop-name">${esc(shop?.name || "Company")}</div>
        ${shop?.legalName ? `<div style="font-size:10.5px;font-weight:600;color:#475569;">(${esc(shop.legalName)})</div>` : ""}
        <div class="shop-addr">${shopAddr}</div>
      </div>
    </div>
    <div class="contact-right">
      ${shop?.phone ? `<div><strong>Phone :</strong> ${esc(shop.phone)}</div>` : ""}
      ${shop?.email ? `<div><strong>Email :</strong> ${esc(shop.email)}</div>` : ""}
      ${shop?.gstin ? `<div><strong>GSTIN :</strong> ${esc(shop.gstin)}</div>` : ""}
    </div>
  </div>

  <div class="box">
    <div class="banner">
      <div class="banner-gst">${shop?.gstin ? `GSTIN : ${esc(shop.gstin)}` : ""}</div>
      <div class="banner-title">${esc(voucherTitle)}</div>
      <div style="width:120px;"></div>
    </div>

    <div class="meta-grid">
      <div class="meta-left">
        <div class="sub-head">${esc(partyLabel)}</div>
        <table class="kv-table">
          <tr><td class="lbl">M/S</td><td><strong>${esc(party.name || "-")}</strong></td></tr>
          ${partyAddr ? `<tr><td class="lbl">Address</td><td>${esc(partyAddr)}</td></tr>` : ""}
          ${party.phone ? `<tr><td class="lbl">Phone</td><td>${esc(party.phone)}</td></tr>` : ""}
          ${party.gstin ? `<tr><td class="lbl">GSTIN</td><td>${esc(party.gstin)}</td></tr>` : ""}
          ${party.pan ? `<tr><td class="lbl">PAN</td><td>${esc(party.pan)}</td></tr>` : ""}
          ${
            party.state
              ? `<tr><td class="lbl">State</td><td>${esc(party.state)}${party.stateCode ? ` ( ${esc(party.stateCode)} )` : ""}</td></tr>`
              : ""
          }
        </table>
      </div>
      <div>
        <table class="kv-table" style="margin-top:4px;">
          <tr><td class="lbl">${isReceipt ? "Receipt No." : "Voucher No."}</td><td><strong>${esc(payment.receiptNumber)}</strong></td></tr>
          <tr><td class="lbl">${isReceipt ? "Receipt Date" : "Payment Date"}</td><td>${esc(formatDate(payment.paymentDate))}</td></tr>
          <tr><td class="lbl">Payment Mode</td><td>${esc(payment.mode || "-")}</td></tr>
          ${payment.accountName ? `<tr><td class="lbl">Bank / A/c</td><td>${esc(payment.accountName)}</td></tr>` : ""}
          ${payment.referenceNo ? `<tr><td class="lbl">Ref / UTR #</td><td>${esc(payment.referenceNo)}</td></tr>` : ""}
          ${payment.chequeNumber ? `<tr><td class="lbl">Cheque #</td><td>${esc(payment.chequeNumber)}${payment.chequeBank ? ` (${esc(payment.chequeBank)})` : ""}</td></tr>` : ""}
        </table>
      </div>
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width:55px;">Sr. No.</th>
          <th>Particulars</th>
          <th style="width:130px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td>
            <div style="font-weight:700;">Account :</div>
            <div style="padding-left:18px;font-size:13px;font-weight:600;margin:2px 0;">${esc(party.name || "-")}</div>
            <div style="padding-left:34px;margin-bottom:14px;">${linkedDoc}</div>
            <div style="font-weight:700;">Through :</div>
            <div style="padding-left:18px;">${esc(payment.mode || "-")}${payment.referenceNo ? ` • Ref: ${esc(payment.referenceNo)}` : ""}</div>
            ${payment.notes ? `<div style="padding-left:18px;color:#475569;margin-top:3px;">Note: ${esc(payment.notes)}</div>` : ""}
          </td>
          <td><strong>${amountNum.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
        </tr>
        <tr class="spacer-row">
          <td></td><td></td><td></td>
        </tr>
        <tr class="subtotal-row">
          <td></td><td></td>
          <td style="text-align:right;">${amountNum.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>
      </tbody>
    </table>

    <div class="words-grid">
      <div class="words-left">
        <div class="sub-head">Total in words</div>
        <div class="words-val">${esc(amountInIndianWords(amountNum))}</div>
      </div>
      <div>
        <div class="total-row">
          <span>Total Amount</span>
          <span>${esc(formatINR(amountNum))}</span>
        </div>
        <div class="cert-row">Certified that the particulars given above are true and correct.</div>
        <div class="eoe-row">(E &amp; O.E.)</div>
      </div>
    </div>

    <div class="footer-grid">
      <div class="terms-box">
        ${termsHtml || "<div>Subject to jurisdiction.</div>"}
      </div>
      <div class="sign-box">
        <div class="sign-for">For ${esc(shop?.name || "Company")}</div>
        ${shop?.signatureUrl ? `<img src="${esc(shop.signatureUrl)}" class="sign-img" alt="Signature" />` : `<div style="height:46px;"></div>`}
        <div class="sign-lbl">Authorised Signatory</div>
      </div>
    </div>
  </div>

  <div class="page-no">Page 1 of 1</div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
  w.document.close();
}
