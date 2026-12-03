import JSZip from 'jszip';

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(xml: string): string {
  return decodeXmlEntities(xml.replace(/<[^>]+>/g, ''));
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export function parseCsvText(rawText: string, maxRows = 300): { text: string; rowCount: number } {
  const cleaned = rawText.replace(/\uFEFF/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (ch === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === '\t') && !inQuotes) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' && !inQuotes) {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
      if (rows.length >= maxRows) break;
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  const lines = rows.slice(0, maxRows).map((r) => r.join(' | '));
  return {
    text: lines.join('\n'),
    rowCount: rows.length,
  };
}

export async function parseXlsxBytes(
  data: ArrayBuffer | Uint8Array,
  maxRowsPerSheet = 250,
): Promise<{ text: string; sheetCount: number }> {
  const zip = await JSZip.loadAsync(data);

  // Parse shared strings
  const sharedStrings: string[] = [];
  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const ssXml = await sharedFile.async('string');
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) ?? [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) ?? [];
      const joined = tMatches.map((t) => stripTags(t)).join('');
      sharedStrings.push(joined.trim());
    }
  }

  // Sheet names from workbook.xml
  const sheetNames: string[] = [];
  const wbFile = zip.file('xl/workbook.xml');
  if (wbFile) {
    const wbXml = await wbFile.async('string');
    const sheetTags = wbXml.match(/<sheet\b[^>]*>/g) ?? [];
    for (const tag of sheetTags) {
      const m = tag.match(/name="([^"]+)"/);
      if (m?.[1]) sheetNames.push(decodeXmlEntities(m[1]));
    }
  }

  const worksheetPaths = Object.keys(zip.files)
    .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = Number(a.match(/sheet(\d+)\.xml/i)?.[1] ?? 0);
      const nb = Number(b.match(/sheet(\d+)\.xml/i)?.[1] ?? 0);
      return na - nb;
    });

  const sections: string[] = [];
  for (let sIdx = 0; sIdx < worksheetPaths.length; sIdx += 1) {
    const wsPath = worksheetPaths[sIdx];
    const wsFile = zip.file(wsPath);
    if (!wsFile) continue;
    const xml = await wsFile.async('string');
    const rowBlocks = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? [];
    const sheetRows: string[] = [];

    for (let rIdx = 0; rIdx < rowBlocks.length && sheetRows.length < maxRowsPerSheet; rIdx += 1) {
      const rowXml = rowBlocks[rIdx];
      const cellBlocks = rowXml.match(/<c\b[^>]*>(?:[\s\S]*?<\/c>)?/g) ?? [];
      const rowCells: string[] = [];

      for (const cXml of cellBlocks) {
        const refMatch = cXml.match(/\br="([A-Z]+\d+)"/i);
        const typeMatch = cXml.match(/\bt="([^"]+)"/);
        const cellType = typeMatch?.[1] ?? '';
        const colIdx = refMatch?.[1] ? colRefToIndex(refMatch[1]) : rowCells.length;

        let value = '';
        if (cellType === 'inlineStr') {
          const isMatch = cXml.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);
          value = isMatch ? stripTags(isMatch[1]).trim() : '';
        } else {
          const vMatch = cXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          const rawVal = vMatch ? decodeXmlEntities(vMatch[1]).trim() : '';
          if (cellType === 's') {
            const idx = Number(rawVal);
            value = Number.isInteger(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : rawVal;
          } else if (cellType === 'b') {
            value = rawVal === '1' ? 'TRUE' : 'FALSE';
          } else {
            value = rawVal;
          }
        }

        while (rowCells.length < colIdx) rowCells.push('');
        rowCells[colIdx] = value.replace(/\s+/g, ' ').trim();
      }

      if (rowCells.some((c) => c.length > 0)) {
        sheetRows.push(rowCells.join(' | '));
      }
    }

    if (sheetRows.length > 0) {
      const title = sheetNames[sIdx] || `Sheet ${sIdx + 1}`;
      sections.push(`[Sheet: ${title}]\n${sheetRows.join('\n')}`);
    }
  }

  return {
    text: sections.join('\n\n'),
    sheetCount: Math.max(1, worksheetPaths.length),
  };
}

export async function parseXlsFallbackBytes(data: ArrayBuffer | Uint8Array): Promise<{ text: string; sheetCount: number }> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  // Check PK zip header (misnamed .xlsx)
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return parseXlsxBytes(bytes);
  }

  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // HTML table export (.xls from many banks/ERPs)
  if (/<table|<tr|<td|<th/i.test(decoded)) {
    const trMatches = decoded.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
    const rows: string[] = [];
    for (const tr of trMatches.slice(0, 300)) {
      const cellMatches = tr.match(/<(?:td|th)\b[^>]*>[\s\S]*?<\/(?:td|th)>/gi) ?? [];
      const cells = cellMatches.map((c) => stripTags(c).replace(/\s+/g, ' ').trim());
      if (cells.some(Boolean)) rows.push(cells.join(' | '));
    }
    if (rows.length > 0) {
      return { text: rows.join('\n'), sheetCount: 1 };
    }
  }

  // XML Spreadsheet 2003
  if (/<Workbook|<Worksheet|<Row/i.test(decoded)) {
    const rowBlocks = decoded.match(/<Row\b[^>]*>[\s\S]*?<\/Row>/gi) ?? [];
    const rows: string[] = [];
    for (const r of rowBlocks.slice(0, 300)) {
      const dataTags = r.match(/<Data\b[^>]*>[\s\S]*?<\/Data>/gi) ?? [];
      const cells = dataTags.map((d) => stripTags(d).replace(/\s+/g, ' ').trim());
      if (cells.some(Boolean)) rows.push(cells.join(' | '));
    }
    if (rows.length > 0) {
      return { text: rows.join('\n'), sheetCount: 1 };
    }
  }

  // Plain CSV/TSV inside .xls
  if (!decoded.slice(0, 200).includes('\u0000')) {
    const csv = parseCsvText(decoded);
    if (csv.text.trim()) {
      return { text: csv.text, sheetCount: 1 };
    }
  }

  // Last resort: extract printable ASCII segments from binary BIFF .xls
  const asciiMatches = decoded.match(/[\x20-\x7E]{4,}/g) ?? [];
  const filtered = asciiMatches
    .filter((s) => !/^(Root Entry|Workbook|SummaryInformation|DocumentSummaryInformation|Microsoft|Biff)/i.test(s))
    .slice(0, 400);
  return {
    text: filtered.join('\n'),
    sheetCount: 1,
  };
}
