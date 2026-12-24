const { parse } = require('csv-parse/sync');

/**
 * Mencegah CSV Formula Injection (=, +, -, @, tab, CR) saat file dibuka di Excel
 */
function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value).replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvRow(fields) {
  return fields
    .map((field) => {
      const clean = sanitizeCsvCell(field);
      if (clean.includes(',') || clean.includes('"') || clean.includes(';')) {
        return `"${clean.replace(/"/g, '""')}"`;
      }
      return clean;
    })
    .join(',');
}

/**
 * Mem-parsing buffer CSV dengan deteksi pemisah otomatis (koma ',' atau titik koma ';')
 */
function parseCsvBuffer(buffer) {
  const rawText = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const firstLine = rawText.split(/\r?\n/)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';

  return parse(rawText, {
    delimiter,
    columns: (header) => header.map((col) => String(col).trim().toLowerCase()),
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true
  });
}

function buildSamplePesertaCsv() {
  const headers = ['nim', 'nama_lengkap', 'email', 'jenis_kelamin', 'kode_fakultas', 'nama_prodi', 'angkatan', 'no_hp'];
  const sample1 = ['2611522010', 'Rizki Pratama', 'rizki.2611522010@student.unand.ac.id', 'L', 'FTI', 'Sistem Informasi', '2026', '081234560010'];
  const sample2 = ['2611522011', 'Siti Aisyah Putri', 'aisyah.2611522011@student.unand.ac.id', 'P', 'FTI', 'Informatika', '2026', '081234560011'];

  return [
    escapeCsvRow(headers),
    escapeCsvRow(sample1),
    escapeCsvRow(sample2)
  ].join('\r\n');
}

module.exports = {
  sanitizeCsvCell,
  escapeCsvRow,
  parseCsvBuffer,
  buildSamplePesertaCsv
};