// Escape user input before putting it inside a RegExp (prevents regex injection / ReDoS in search boxes)
export const escapeRegex = (str = "") => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Reads ?page=&limit= from a request with sane bounds
export const getPagination = (query, defaultLimit = 20, maxLimit = 100) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
};

export const paged = (total, page, limit) => ({ total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
