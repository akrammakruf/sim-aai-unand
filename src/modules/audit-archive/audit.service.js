const auditRepository = require('./audit.repository');
const { buildPagination } = require('../../core/utils/paginator');

/**
 * Pencatatan audit trail non-blocking (fire-and-forget) agar tidak menambah latensi pengguna
 */
function recordAudit(req, { aksi, modul, recordId = null, dataLama = null, dataBaru = null }) {
  const user = req.session && req.session.user ? req.session.user : null;

  auditRepository
    .insertLog({
      userId: user ? user.id : null,
      username: user ? user.username : 'system',
      role: user ? user.kode_role : 'system',
      aksi,
      modul,
      recordId,
      dataLama,
      dataBaru,
      ipAddress: req.ip || null,
      userAgent: req.get ? req.get('User-Agent') : null
    })
    .catch((err) => {
      console.error('[AUDIT_SERVICE_ERROR]', err.message);
    });
}

async function getLogsPageData(query) {
  const modul = String(query.modul || '').trim();
  const aksi = String(query.aksi || '').trim();
  const search = String(query.search || '').trim();

  const tempMeta = buildPagination(query.page, 25, 0);
  const { rows, total } = await auditRepository.findPaginatedLogs({
    modul,
    aksi,
    search,
    limit: tempMeta.limit,
    offset: tempMeta.offset
  });

  const pagination = buildPagination(query.page, 25, total);

  // Hitung ulang jika halaman melebihi totalPages sebenarnya
  let finalRows = rows;
  if (pagination.offset !== tempMeta.offset && total > 0) {
    const refetched = await auditRepository.findPaginatedLogs({
      modul,
      aksi,
      search,
      limit: pagination.limit,
      offset: pagination.offset
    });
    finalRows = refetched.rows;
  }

  return {
    logs: finalRows,
    pagination,
    filters: { modul, aksi, search }
  };
}

module.exports = {
  recordAudit,
  getLogsPageData
};