"use client";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import type { PolygonValidation } from "@/lib/maps/geometry";
import type { SavedFarm, SavedField } from "@/lib/maps/types";

const CROP_OPTIONS = [
  "Paddy (Rice)",
  "Tomato",
  "Chilli",
  "Cotton",
  "Maize",
  "Groundnut",
  "Sugarcane",
  "Black Gram / Pulses",
  "Banana / Horticulture",
  "Mango / Orchard",
  "Soybean",
  "Wheat",
  "Other",
];

interface FieldSaveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  validation: PolygonValidation;
  farms: SavedFarm[];
  editingField?: SavedField | null;
  busy: boolean;
  error: string | null;
  authenticated: boolean;
  onQuickSignIn: () => Promise<void>;
  onSubmit: (payload: {
    farmId?: string;
    farmName?: string;
    name: string;
    crop: string;
    variety: string;
    plantingDate: string;
    notes: string;
    isDefault: boolean;
  }) => Promise<void>;
}

export function FieldSaveDialog({
  open,
  onOpenChange,
  validation,
  farms,
  editingField,
  busy,
  error,
  authenticated,
  onQuickSignIn,
  onSubmit,
}: FieldSaveDialogProps) {
  const [name, setName] = useState(editingField?.name ?? "");
  const [farmId, setFarmId] = useState(editingField?.farmId ?? farms[0]?.id ?? "__new__");
  const [newFarmName, setNewFarmName] = useState("");
  const [crop, setCrop] = useState(editingField?.crop ?? "Paddy (Rice)");
  const [variety, setVariety] = useState(editingField?.variety ?? "");
  const [plantingDate, setPlantingDate] = useState(editingField?.plantingDate ?? "");
  const [notes, setNotes] = useState(editingField?.notes ?? "");
  const [isDefault, setIsDefault] = useState(editingField?.isDefault ?? farms.length === 0);

  const effectiveFarmId = farmId === "__new__" ? "" : farms.some((f) => f.id === farmId) ? farmId : farms[0]?.id ?? "";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !validation.valid) return;
    await onSubmit({
      ...(effectiveFarmId ? { farmId: effectiveFarmId } : { farmName: newFarmName.trim() || "My Farm" }),
      name: name.trim(),
      crop,
      variety: variety.trim(),
      plantingDate,
      notes: notes.trim(),
      isDefault,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="sheet"
      title={editingField ? `Update Field: ${editingField.name}` : "Save Drawn Field Boundary"}
      description="Persists verified PostGIS polygon geometry & farmer metadata to your account."
      footer={
        <>
          <TactileButton variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </TactileButton>
          {authenticated && (
            <TactileButton
              variant="primary"
              tactical
              disabled={busy || !name.trim() || !validation.valid}
              onClick={() => {
                void handleSave({ preventDefault: () => {} } as React.FormEvent);
              }}
            >
              {busy ? "Saving…" : editingField ? "Update Field" : "Save Field to DB"}
            </TactileButton>
          )}
        </>
      }
    >
      <form className="stack" onSubmit={(e) => void handleSave(e)}>
        {!authenticated && (
          <div className="notice notice-warn">
            <p style={{ margin: "0 0 8px" }}>
              <b>Authentication required:</b> Sign in so saved boundaries remain isolated under your account.
            </p>
            <TactileButton variant="primary" size="sm" onClick={() => void onQuickSignIn()}>
              Sign in as Demo Farmer
            </TactileButton>
          </div>
        )}

        {error && (
          <div className="notice notice-bad" role="alert">
            {error}
          </div>
        )}

        {!validation.valid && (
          <div className="notice notice-warn" role="alert">
            {validation.reason}
          </div>
        )}

        <div className="surface surface-pad" style={{ background: "var(--canvas)" }}>
          <dl className="kv" style={{ gridTemplateColumns: "1fr 1fr", gap: "6px 12px" }}>
            <dt>Area (Acres)</dt>
            <dd className="num"><b>{validation.areaAcres.toFixed(3)} ac</b></dd>
            <dt>Area (Hectares)</dt>
            <dd className="num">{validation.areaHectares.toFixed(4)} ha</dd>
            <dt>Area (m²)</dt>
            <dd className="num">{Math.round(validation.areaSqm).toLocaleString("en-IN")} m²</dd>
            <dt>Perimeter</dt>
            <dd className="num">{Math.round(validation.perimeterM).toLocaleString("en-IN")} m</dd>
            <dt>Centre</dt>
            <dd className="num">{validation.centroid[1].toFixed(5)}° N, {validation.centroid[0].toFixed(5)}° E</dd>
          </dl>
        </div>

        <label className="fld">
          <span className="label">Field Name *</span>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., East Canal Paddy Plot"
            required
          />
        </label>

        {!editingField && (
          <label className="fld">
            <span className="label">Farm</span>
            <select className="select" value={farmId} onChange={(e) => setFarmId(e.target.value)}>
              {farms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
              <option value="__new__">+ Create New Farm</option>
            </select>
          </label>
        )}

        {!editingField && (farmId === "__new__" || farms.length === 0) && (
          <label className="fld">
            <span className="label">New Farm Name *</span>
            <input
              className="input"
              value={newFarmName}
              onChange={(e) => setNewFarmName(e.target.value)}
              placeholder="e.g., Guntur Delta Farm"
            />
          </label>
        )}

        <div className="form-grid">
          <label className="fld">
            <span className="label">Crop</span>
            <select className="select" value={crop} onChange={(e) => setCrop(e.target.value)}>
              {CROP_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span className="label">Variety (optional)</span>
            <input
              className="input"
              value={variety}
              onChange={(e) => setVariety(e.target.value)}
              placeholder="e.g., BPT 5204 / Hybrid"
            />
          </label>
        </div>

        <label className="fld">
          <span className="label">Planting Date (optional)</span>
          <input
            type="date"
            className="input"
            value={plantingDate}
            onChange={(e) => setPlantingDate(e.target.value)}
          />
        </label>

        <label className="fld">
          <span className="label">Notes (optional)</span>
          <input
            className="input"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Irrigation source, soil observations..."
          />
        </label>

        <label className="check">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
          <span>Set as my default field</span>
        </label>
      </form>
    </Dialog>
  );
}
