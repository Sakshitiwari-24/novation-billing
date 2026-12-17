export interface TaxLineInput {
  quantity: number;
  rate: number;
  discountPercent?: number;
  discountAmount?: number;
  gstRate: number;
  isInterState: boolean;
  isTaxInclusive?: boolean;
}

export interface TaxLineResult {
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function toPaise(n: number): number {
  return Math.round((n + Number.EPSILON) * 100);
}

export function fromPaise(p: number): number {
  return p / 100;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const GSTIN_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function verifyGSTINChecksum(gstin: string): boolean {
  const code = gstin.trim().toUpperCase();
  if (!GSTIN_REGEX.test(code)) return false;

  let factor = 2;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const val = GSTIN_CHARSET.indexOf(code[i]);
    if (val === -1) return false;
    const product = val * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
    factor = factor === 2 ? 1 : 2;
  }
  const checkCode = (36 - (sum % 36)) % 36;
  return code[14] === GSTIN_CHARSET[checkCode];
}

export function isValidGSTIN(gstin?: string | null): boolean {
  if (!gstin || gstin.trim() === "") return true; // optional when empty
  return GSTIN_REGEX.test(gstin.trim().toUpperCase());
}

export function computeTaxLine(input: TaxLineInput): TaxLineResult {
  const grossPaise = toPaise(input.quantity * input.rate);
  let discPaise = input.discountAmount ? toPaise(input.discountAmount) : 0;
  if (!discPaise && input.discountPercent) {
    discPaise = Math.round((grossPaise * input.discountPercent) / 100);
  }
  discPaise = Math.min(Math.max(0, discPaise), grossPaise);

  const netPaise = grossPaise - discPaise;
  let taxablePaise: number;
  let totalTaxPaise: number;
  let totalPaise: number;

  if (input.isTaxInclusive) {
    // Rate already includes GST: extract taxable base accurately in paise
    taxablePaise = Math.round(netPaise / (1 + input.gstRate / 100));
    totalTaxPaise = netPaise - taxablePaise;
    totalPaise = netPaise;
  } else {
    taxablePaise = netPaise;
    totalTaxPaise = Math.round((taxablePaise * input.gstRate) / 100);
    totalPaise = taxablePaise + totalTaxPaise;
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (input.isInterState) {
    igstPaise = totalTaxPaise;
  } else {
    cgstPaise = Math.floor(totalTaxPaise / 2);
    sgstPaise = totalTaxPaise - cgstPaise;
  }

  return {
    grossAmount: fromPaise(grossPaise),
    discountAmount: fromPaise(discPaise),
    taxableAmount: fromPaise(taxablePaise),
    cgstAmount: fromPaise(cgstPaise),
    sgstAmount: fromPaise(sgstPaise),
    igstAmount: fromPaise(igstPaise),
    totalAmount: fromPaise(totalPaise),
  };
}
