import React from "react";
import { Input, Select } from "@/components/ui";

export interface TransportDetailsData {
  transportDelivery: string;
  transportName: string;
  transportPerson: string;
  transportPhone: string;
  transportId: string;
  vehicleNumber: string;
  transportDocNo: string;
  transportDocDate: string;
  ewayDistance: string;
}

export const EMPTY_TRANSPORT_DETAILS: TransportDetailsData = {
  transportDelivery: "Transport / Road - Regular",
  transportName: "",
  transportPerson: "",
  transportPhone: "",
  transportId: "",
  vehicleNumber: "",
  transportDocNo: "",
  transportDocDate: "",
  ewayDistance: "",
};

export function extractTransportDetails(record?: any): TransportDetailsData {
  if (!record) return { ...EMPTY_TRANSPORT_DETAILS };
  return {
    transportDelivery: record.transportDelivery || "Transport / Road - Regular",
    transportName: record.transportName || "",
    transportPerson: record.transportPerson || "",
    transportPhone: record.transportPhone || "",
    transportId: record.transportId || "",
    vehicleNumber: record.vehicleNumber || "",
    transportDocNo: record.transportDocNo || "",
    transportDocDate: record.transportDocDate
      ? String(record.transportDocDate).slice(0, 10)
      : "",
    ewayDistance:
      record.ewayDistance !== null && record.ewayDistance !== undefined && record.ewayDistance !== ""
        ? String(record.ewayDistance)
        : "",
  };
}

export function TransportDetailsSection({
  value,
  onChange,
}: {
  value: TransportDetailsData;
  onChange: (next: TransportDetailsData) => void;
}) {
  const setField = (key: keyof TransportDetailsData, val: string) => {
    onChange({ ...value, [key]: val });
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4 sm:items-center">
        <label className="font-medium text-slate-700">Delivery</label>
        <div className="sm:col-span-3">
          <Select
            value={value.transportDelivery}
            onChange={(e) => setField("transportDelivery", e.target.value)}
          >
            <option value="Transport / Road - Regular">Transport / Road - Regular</option>
            <option value="Road - Over Dimensional Cargo">Road - Over Dimensional Cargo</option>
            <option value="Rail">Rail</option>
            <option value="Air">Air</option>
            <option value="Ship">Ship</option>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4 sm:items-center">
        <label className="font-medium text-slate-700">Dispatch Through</label>
        <div className="sm:col-span-3">
          <Input
            placeholder="Enter transport name"
            value={value.transportName}
            onChange={(e) => setField("transportName", e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
          <label className="font-medium text-slate-700">Trans. Person</label>
          <div className="sm:col-span-2">
            <Input
              placeholder="Transport Contact Person"
              value={value.transportPerson}
              onChange={(e) => setField("transportPerson", e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
          <label className="font-medium text-slate-700">Trans. Phone</label>
          <div className="sm:col-span-2">
            <Input
              type="tel"
              placeholder="Transport Contact No."
              value={value.transportPhone}
              onChange={(e) => setField("transportPhone", e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
          <label className="font-medium text-slate-700">Transport ID</label>
          <div className="sm:col-span-2">
            <Input
              placeholder="Transporter GSTIN / ID"
              value={value.transportId}
              onChange={(e) => setField("transportId", e.target.value.toUpperCase())}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
          <label className="font-medium text-slate-700">Vehicle No.</label>
          <div className="sm:col-span-2">
            <Input
              placeholder="e.g., MH12AB1234"
              value={value.vehicleNumber}
              onChange={(e) => setField("vehicleNumber", e.target.value.toUpperCase())}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
          <label className="font-medium text-slate-700">Trans.Doc NO</label>
          <div className="sm:col-span-2">
            <Input
              placeholder="Transport Document No"
              value={value.transportDocNo}
              onChange={(e) => setField("transportDocNo", e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
          <label className="font-medium text-slate-700">Trans.Doc Date</label>
          <div className="sm:col-span-2">
            <Input
              type="date"
              value={value.transportDocDate}
              onChange={(e) => setField("transportDocDate", e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:items-center">
          <label className="font-medium text-slate-700">E-Way Distance (km)</label>
          <div className="sm:col-span-2">
            <Input
              type="number"
              min={0}
              placeholder="Distance in km"
              value={value.ewayDistance}
              onChange={(e) => setField("ewayDistance", e.target.value)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
