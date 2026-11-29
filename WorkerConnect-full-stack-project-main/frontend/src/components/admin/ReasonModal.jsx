import React, { useState } from "react";
import Modal from "../Modal";

// Confirmation dialog that optionally collects a reason / note before running an action.
// onSubmit(text) may be async; the dialog closes when it resolves and stays open if it throws.
const ReasonModal = ({
  title, description, label = "Reason", required = false, textarea = true,
  confirmText = "Confirm", danger = false, initial = "", onSubmit, onClose, collect = true,
}) => {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSubmit(text.trim());
      onClose();
    } catch {
      /* the caller shows the error toast; keep the dialog open */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {description && <p className="text-sm text-slate-500">{description}</p>}
        {collect && (
          <div>
            <label className="text-sm font-semibold">{label}{required && " *"}</label>
            {textarea ? (
              <textarea value={text} onChange={(e) => setText(e.target.value)} required={required} rows={3} maxLength={500} className="input-field text-sm mt-1" autoFocus />
            ) : (
              <input value={text} onChange={(e) => setText(e.target.value)} required={required} maxLength={500} className="input-field text-sm mt-1" autoFocus />
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-outline text-sm">Cancel</button>
          <button
            type="submit"
            disabled={busy}
            className={`${danger ? "inline-flex items-center justify-center gap-2 bg-red-500 hover:bg-red-600 text-white font-semibold px-5 py-2.5 rounded-xl text-sm disabled:opacity-50" : "btn-primary text-sm"}`}
          >
            {busy ? "Working..." : confirmText}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default ReasonModal;
