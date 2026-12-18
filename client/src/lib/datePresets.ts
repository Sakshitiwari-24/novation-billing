export type DatePresetKey =
  | "ALL"
  | "TODAY"
  | "YESTERDAY"
  | "THIS_WEEK"
  | "LAST_WEEK"
  | "THIS_MONTH"
  | "LAST_MONTH"
  | "THIS_QUARTER"
  | "THIS_FY"
  | "CUSTOM";

function toIstYmd(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function getDatePresetRange(preset: DatePresetKey): { from: string; to: string } {
  if (preset === "ALL" || preset === "CUSTOM") return { from: "", to: "" };

  const now = new Date();
  const istNow = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const day = istNow.getUTCDate();
  const weekday = istNow.getUTCDay(); // 0=Sun..6=Sat

  const fmt = (yr: number, mo: number, dt: number) =>
    toIstYmd(new Date(Date.UTC(yr, mo, dt) - 5.5 * 60 * 60 * 1000));

  switch (preset) {
    case "TODAY": {
      const t = fmt(y, m, day);
      return { from: t, to: t };
    }
    case "YESTERDAY": {
      const t = fmt(y, m, day - 1);
      return { from: t, to: t };
    }
    case "THIS_WEEK": {
      const diffToMon = weekday === 0 ? 6 : weekday - 1;
      return { from: fmt(y, m, day - diffToMon), to: fmt(y, m, day) };
    }
    case "LAST_WEEK": {
      const diffToMon = weekday === 0 ? 6 : weekday - 1;
      const lastMon = day - diffToMon - 7;
      return { from: fmt(y, m, lastMon), to: fmt(y, m, lastMon + 6) };
    }
    case "THIS_MONTH":
      return { from: fmt(y, m, 1), to: fmt(y, m + 1, 0) };
    case "LAST_MONTH":
      return { from: fmt(y, m - 1, 1), to: fmt(y, m, 0) };
    case "THIS_QUARTER": {
      const qStart = Math.floor(m / 3) * 3;
      return { from: fmt(y, qStart, 1), to: fmt(y, qStart + 3, 0) };
    }
    case "THIS_FY": {
      const fyStartYear = m >= 3 ? y : y - 1; // Indian FY: April 1 - March 31
      return { from: fmt(fyStartYear, 3, 1), to: fmt(fyStartYear + 1, 2, 31) };
    }
  }
}
