// The small zip that a Word, Excel or PowerPoint file is: everything in memory, compressed when that helps, no dates of this computer inside.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** @param {Uint8Array} bytes @param {'deflate'|'deflate-raw'} format */
export const pack = async (bytes, format) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream(format))).arrayBuffer());
/** @param {Uint8Array} bytes @param {'deflate'|'deflate-raw'} format */
export const unpack = async (bytes, format) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))).arrayBuffer());

export function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function numbers(...fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((n, [, size]) => n + size, 0)));
  let at = 0;
  for (const [value, size] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

/** @param {Record<string, string|Uint8Array>} files in this order @returns {Promise<Uint8Array>} */
export async function zipOf(files) {
  const body = [];
  const directory = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    const small = await pack(bytes, 'deflate-raw');
    const isPacked = small.length < bytes.length;
    const data = isPacked ? small : bytes;
    const path = new TextEncoder().encode(name);
    const common = [[0x0800, 2], [isPacked ? 8 : 0, 2], [0, 2], [0x21, 2], [crc32(bytes), 4], [data.length, 4], [bytes.length, 4], [path.length, 2], [0, 2]];
    body.push(numbers([0x04034b50, 4], [20, 2], ...common), path, data);
    directory.push(numbers([0x02014b50, 4], [20, 2], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), path);
    offset += 30 + path.length + data.length;
  }
  const list = join(directory);
  return join([...body, list, numbers([0x06054b50, 4], [0, 2], [0, 2], [directory.length / 2, 2], [directory.length / 2, 2], [list.length, 4], [offset, 4], [0, 2])]);
}

export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** The parts that all three formats have. */
export const relations = (list) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type.startsWith('http') ? type : `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}`}" Target="${target}"/>`).join('')}</Relationships>`;
export const contentTypes = (overrides) => `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.map(([name, type]) => `<Override PartName="/${name}" ContentType="${type}"/>`).join('')}</Types>`;
export const CORE_TYPE = 'application/vnd.openxmlformats-package.core-properties+xml';
export const CORE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties';
export const core = (title, at) => `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${title}</dc:title><dc:creator>Тед</dc:creator><dc:language>bg-BG</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${at}</dcterms:created></cp:coreProperties>`;
