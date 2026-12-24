"use client";
import { useState } from "react";
import { SupplyOutlook } from "@/components/supply/Outlook";
import { MarketReports } from "@/components/data/MarketReports";
import { useI18n } from "@/lib/i18n";

export default function SupplyPage() {
  const { d } = useI18n();
  const [reports, setReports] = useState(false);
  if (!reports) return <SupplyOutlook openReports={() => setReports(true)} />;
  return (
    <>
      <div className="wrap sup-back"><button type="button" className="btn btn-secondary" onClick={() => setReports(false)}>{d.supply.backToOutlook}</button></div>
      <MarketReports view="supply" />
    </>
  );
}
