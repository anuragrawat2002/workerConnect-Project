import Category from "../models/Category.js";

// A worker's occupation must be one of the active categories managed by admin.
// If no categories exist yet (seed not run) we don't block registration.
export const isValidCategory = async (name) => {
  if (!name) return false;
  const total = await Category.estimatedDocumentCount();
  if (total === 0) return true;
  return !!(await Category.exists({ name, isActive: true }));
};
