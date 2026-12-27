// Reads the cells of an Excel file (.xlsx): a zip of XML. Values only, in the order they appear on each sheet.
const decoder = new TextDecoder();

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // A small file can unpack into a huge one.
    if ((size += value.length) > 60_000_000) { await reader.cancel(); throw new Error('This file is too big. Save just the schedule and try again.'); }
    parts.push(value);
  }
  return new Blob(parts).text();
}
function entries(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This file is damaged. Save it again and try once more.');
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const [method, packed, name, extra, note, start] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint16(at + 28, true),
      view.getUint16(at + 30, true), view.getUint16(at + 32, true), view.getUint32(at + 42, true)];
    files.set(decoder.decode(new Uint8Array(buffer, at + 46, name)), async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true), bytes = new Uint8Array(buffer, from, packed);
      return method ? inflate(bytes) : decoder.decode(bytes);
    });
    at += 46 + name + extra + note;
  }
  return files;
}
const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = text => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, code, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : code ? String.fromCodePoint(+code) : named[name] ?? all);
// Phonetic hints (<rPh>) repeat the text in another script.
const texts = xml => plain([...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(match => match[1]).join(''));
const column = ref => [...ref.replace(/\d/g, '')].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;

export async function readWorkbook(buffer) {
  const files = entries(buffer);
  const names = [...files.keys()].filter(name => /^xl\/worksheets\/[^/]+\.xml$/.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!names.length) throw new Error('This doesn’t look like a spreadsheet. Choose an Excel or CSV file.');
  const shared = files.has('xl/sharedStrings.xml') ? [...(await files.get('xl/sharedStrings.xml')()).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(match => texts(match[1])) : [];
  const sheets = [];
  for (const name of names.slice(0, 20)) {
    const xml = await files.get(name)(), rows = [];
    for (const [tag, body] of xml.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      const cells = [];
      for (const [, attributes, inner = ''] of (body || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = attributes.match(/\br="([A-Z]+\d+)"/)?.[1], type = attributes.match(/\bt="(\w+)"/)?.[1];
        const value = inner.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1] ?? '';
        const at = ref ? column(ref) : cells.length;
        if (at > 200) continue;
        cells[at] = type === 's' ? shared[+value] ?? '' : type === 'inlineStr' ? texts(inner) : type === 'e' ? '' : plain(value);
      }
      if (!cells.some(cell => cell?.trim())) continue;
      // Blank rows are left out of the file, so the row says where it belongs.
      const row = +tag.match(/^[^>]*?\br="(\d+)"/)?.[1] || rows.length + 1;
      while (rows.length < Math.min(row - 1, 100000)) rows.push([]);
      rows.push(Array.from(cells, cell => cell ?? ''));
    }
    if (rows.length) sheets.push(rows);
  }
  if (!sheets.length) throw new Error('This spreadsheet is empty.');
  return sheets;
}
