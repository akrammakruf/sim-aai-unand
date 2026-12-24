function buildPagination(pageInput, limitInput, totalItems) {
  const limit = Math.min(Math.max(parseInt(limitInput, 10) || 20, 5), 100);
  const total = Number(totalItems) || 0;
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(Math.max(parseInt(pageInput, 10) || 1, 1), totalPages);
  const offset = (page - 1) * limit;

  return {
    page,
    limit,
    offset,
    total,
    totalPages,
    hasPrev: page > 1,
    hasNext: page < totalPages,
    from: total === 0 ? 0 : offset + 1,
    to: Math.min(offset + limit, total)
  };
}

module.exports = {
  buildPagination
};