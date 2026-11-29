import React, { useState } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import { FaPlus, FaEdit, FaTrash, FaToggleOn, FaToggleOff } from "react-icons/fa";
import { PageHeader, Loading, ErrorBox, Empty, StatusBadge, TableCard, th, td, rowCls } from "../../components/admin/ui";
import ReasonModal from "../../components/admin/ReasonModal";
import Modal from "../../components/Modal";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { ICON_OPTIONS, getCategoryIcon } from "../../utils/constants";

const CategoryForm = ({ category, onSaved, onClose }) => {
  const [form, setForm] = useState({ name: category?.name || "", icon: category?.icon || "FaTools", description: category?.description || "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (category) await adminApi.put(`/admin/categories/${category._id}`, form);
      else await adminApi.post("/admin/categories", form);
      toast.success(category ? "Category updated" : "Category created");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.errors?.[0]?.message || errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const Icon = getCategoryIcon({ icon: form.icon, name: form.name });
  return (
    <Modal title={category ? `Edit ${category.name}` : "New category"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-sm font-semibold">Name *</label>
          <input value={form.name} onChange={set("name")} required minLength={2} maxLength={40} className="input-field text-sm mt-1" autoFocus />
          {category && <p className="text-xs text-slate-400 mt-1">Renaming also updates existing workers and bookings.</p>}
        </div>
        <div>
          <label className="text-sm font-semibold">Icon</label>
          <div className="flex items-center gap-3 mt-1">
            <div className="w-11 h-11 rounded-full bg-primary/10 text-primary flex items-center justify-center text-lg shrink-0"><Icon /></div>
            <select value={form.icon} onChange={set("icon")} className="input-field text-sm">
              {Object.keys(ICON_OPTIONS).map((n) => <option key={n} value={n}>{n.replace(/^Fa/, "")}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="text-sm font-semibold">Description</label>
          <input value={form.description} onChange={set("description")} maxLength={300} className="input-field text-sm mt-1" />
        </div>
        <button type="submit" disabled={busy} className="btn-primary w-full">{busy ? "Saving..." : "Save"}</button>
      </form>
    </Modal>
  );
};

const Categories = () => {
  const { refreshStats } = useOutletContext();
  const { data, loading, error, reload } = useAdminQuery("/admin/categories");
  const [editing, setEditing] = useState(null); // category | "new"
  const [deleting, setDeleting] = useState(null);

  const saved = () => { reload({ silent: true }); refreshStats(); };

  const toggle = async (c) => {
    try {
      await adminApi.put(`/admin/categories/${c._id}`, { isActive: !c.isActive });
      toast.success(c.isActive ? `${c.name} deactivated` : `${c.name} activated`);
      saved();
    } catch (err) { toast.error(errMsg(err)); }
  };

  const remove = async (c) => {
    try {
      await adminApi.delete(`/admin/categories/${c._id}`);
      toast.success("Category deleted");
      saved();
    } catch (err) { toast.error(errMsg(err)); throw err; }
  };

  return (
    <>
      <PageHeader title="Service categories" subtitle="Categories workers can register under and customers can search by.">
        <button onClick={() => setEditing("new")} className="btn-primary text-sm !py-2"><FaPlus /> Add category</button>
      </PageHeader>

      <TableCard>
        {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.categories.length ? <Empty>No categories yet. Add one or run <code>npm run seed</code>.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr>
              <th className={th}>Category</th><th className={th}>Status</th><th className={th}>Workers</th>
              <th className={th}>Bookings</th><th className={th}>Searches</th><th className={th}>Actions</th>
            </tr></thead>
            <tbody>
              {data.categories.map((c) => {
                const Icon = getCategoryIcon(c);
                return (
                  <tr key={c._id} className={rowCls}>
                    <td className={td}>
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0"><Icon /></span>
                        <div><p className="font-medium">{c.name}</p>{c.description && <p className="text-xs text-slate-400">{c.description}</p>}</div>
                      </div>
                    </td>
                    <td className={td}><StatusBadge status={c.isActive ? "active" : "suspended"} label={c.isActive ? "Active" : "Inactive"} /></td>
                    <td className={td}>{c.workerCount}</td>
                    <td className={td}>{c.bookingCount}</td>
                    <td className={td}>{c.searchCount || 0}</td>
                    <td className={td}>
                      <div className="flex items-center gap-3 text-base">
                        <button onClick={() => setEditing(c)} title="Edit" aria-label="Edit" className="text-primary"><FaEdit /></button>
                        <button onClick={() => toggle(c)} title={c.isActive ? "Deactivate" : "Activate"} aria-label="Toggle active" className={c.isActive ? "text-green-600" : "text-slate-400"}>
                          {c.isActive ? <FaToggleOn className="text-xl" /> : <FaToggleOff className="text-xl" />}
                        </button>
                        <button onClick={() => setDeleting(c)} title="Delete" aria-label="Delete" className="text-red-500"><FaTrash /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </TableCard>

      {editing && <CategoryForm category={editing === "new" ? null : editing} onSaved={saved} onClose={() => setEditing(null)} />}
      {deleting && (
        <ReasonModal
          title={`Delete ${deleting.name}?`}
          description="Categories that still have workers or bookings cannot be deleted - deactivate them instead."
          collect={false} confirmText="Delete" danger
          onSubmit={() => remove(deleting)} onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
};

export default Categories;
