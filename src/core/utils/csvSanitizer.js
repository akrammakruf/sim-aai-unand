const DANGEROUS_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Mencegah CSV / Formula Injection (DDE Injection) pada sel ekspor CSV.
 * Jika nilai diawali karakter berbahaya (=, +, -, @, tab, CR),
 * sisipkan awalan tanda kutip tunggal (') agar aplikasi spreadsheet
 * memperlakukannya murni sebagai teks biasa.
 */
function sanitizeCsvCell(value) {
  if (value === null || value === undefined) {
    return '""';
  }

  let str = String(value).replace(/\r?\n/g, ' ').trim();

  if (DANGEROUS_PREFIX_REGEX.test(str)) {
    str = `'${str}`;
  }

  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Mengonversi header dan baris data menjadi string CSV UTF-8 dengan BOM.
 */
function buildSafeCsv(headers, rows) {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) =>
    row.map((cell) => sanitizeCsvCell(cell)).join(',')
  );

  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

module.exports = {
  sanitizeCsvCell,
  buildSafeCsv
};