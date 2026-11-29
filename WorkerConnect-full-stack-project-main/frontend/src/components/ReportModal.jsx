import React, { useState } from "react";
import toast from "react-hot-toast";
import Modal from "./Modal";
import { createReport } from "../services/reportService";

const CATEGORIES = [
  ["fake_profile", "Fake profile"],
  ["fraud", "Fraud / scam"],
  ["abusive_behavior", "Abusive behaviour"],
  ["poor_service", "Poor service"],
  ["payment_issue", "Payment issue"],
  ["other", "Other"],
];

const ReportModal = ({ targetType, targetId, targetName, onClose }) => {
  const [category, setCategory] = useState("fake_profile");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { data } = await createReport({ targetType, targetId, category, description });
      toast.success(data.message);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not submit report");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title={`Report ${targetName}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-sm font-semibold">What's the problem?</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-field text-sm mt-1">
            {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="text-sm font-semibold">Details</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={1500} placeholder="Tell us what happened..." className="input-field text-sm mt-1" />
        </div>
        <button type="submit" disabled={submitting} className="btn-primary w-full">{submitting ? "Submitting..." : "Submit Report"}</button>
      </form>
    </Modal>
  );
};

export default ReportModal;
