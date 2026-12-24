const auditService = require('./audit.service');

async function index(req, res) {
  const { logs, pagination, filters } = await auditService.getLogsPageData(req.query);

  const params = new URLSearchParams();
  if (filters.modul) params.set('modul', filters.modul);
  if (filters.aksi) params.set('aksi', filters.aksi);
  if (filters.search) params.set('search', filters.search);

  return res.render('audit-archive/views/logs', {
    title: 'Log Aktivitas & Jejak Audit',
    layout: '../shared-views/layouts/app',
    logs,
    pagination,
    filters,
    queryString: params.toString()
  });
}

module.exports = {
  index
};