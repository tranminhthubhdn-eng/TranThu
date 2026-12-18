let sharpModulePromise;
async function loadSharp() {
  sharpModulePromise ??= import('sharp').then(({ default: sharp }) => {
    sharp.cache(false);
    sharp.concurrency(2);
    return sharp;
  });
  return sharpModulePromise;
}

export const IMAGE_LIMITS = Object.freeze({
  inputBytes: 5 * 1024 * 1024,
  inputPixels: 40_000_000,
  inputDimension: 12_000,
  outputDimension: 2_560,
  outputBytes: 4 * 1024 * 1024,
});

// Decode the actual image, apply EXIF orientation, resize, and re-encode to WebP.
// Sharp is loaded only when image processing is requested; metadata parser helpers
// and non-image API tests can be imported without initializing the native module.
// Sharp strips EXIF/IPTC/XMP metadata by default unless withMetadata() is requested.
export async function processListingImage(input, declaredMime) {
  const buffer = Buffer.from(input);
  if (!buffer.length || buffer.length > IMAGE_LIMITS.inputBytes) throw new Error('Image file size is outside the allowed range');
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowed.has(declaredMime)) throw new Error('Unsupported image type');
  const sharp = await loadSharp();

  const image = sharp(buffer, {
    failOn: 'error',
    limitInputPixels: IMAGE_LIMITS.inputPixels,
    sequentialRead: true,
    animated: true,
  });
  const metadata = await image.metadata();
  if (metadata.format !== ({'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'})[declaredMime]) {
    throw new Error('Image content does not match its declared type');
  }
  if (!metadata.width || !metadata.height || metadata.width > IMAGE_LIMITS.inputDimension || metadata.height > IMAGE_LIMITS.inputDimension || metadata.width * metadata.height > IMAGE_LIMITS.inputPixels) {
    throw new Error('Image dimensions exceed the allowed limits');
  }
  if ((metadata.pages || 1) !== 1) throw new Error('Animated images are not supported');

  const output = await image
    .rotate()
    .resize({ width: IMAGE_LIMITS.outputDimension, height: IMAGE_LIMITS.outputDimension, fit: 'inside', withoutEnlargement: true, fastShrinkOnLoad: true })
    .webp({ quality: 82, effort: 4, smartSubsample: true })
    .toBuffer();
  if (!output.length || output.length > IMAGE_LIMITS.outputBytes) throw new Error('Processed image is too large');

  // Re-open the generated file to ensure it is a complete, single-frame WebP.
  const verified = await sharp(output, { failOn: 'error', limitInputPixels: IMAGE_LIMITS.inputPixels }).metadata();
  if (verified.format !== 'webp' || verified.pages > 1 || !verified.width || !verified.height || verified.width > IMAGE_LIMITS.outputDimension || verified.height > IMAGE_LIMITS.outputDimension) {
    throw new Error('Image processing verification failed');
  }
  return { buffer: output, mime: 'image/webp', extension: 'webp', width: verified.width, height: verified.height };
}

// Legacy metadata helpers retained for focused parser regression tests.
export function stripImageMetadata(input, mime) {
  const buffer = Buffer.from(input);
  if (mime === 'image/jpeg') return stripJpegMetadata(buffer);
  if (mime === 'image/png') return stripPngMetadata(buffer);
  if (mime === 'image/webp') return stripWebpMetadata(buffer);
  throw new TypeError('Unsupported image type');
}
function stripJpegMetadata(input) {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) throw new Error('Invalid JPEG');
  const parts = [input.subarray(0, 2)]; let offset = 2;
  while (offset < input.length) {
    if (input[offset] !== 0xff) throw new Error('Malformed JPEG marker');
    const markerStart = offset; while (offset < input.length && input[offset] === 0xff) offset++;
    if (offset >= input.length) throw new Error('Truncated JPEG marker');
    const marker = input[offset++];
    if (marker === 0xda) { parts.push(input.subarray(markerStart)); return Buffer.concat(parts); }
    if (marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { parts.push(input.subarray(markerStart, offset)); if (marker === 0xd9) return Buffer.concat(parts); continue; }
    if (offset + 2 > input.length) throw new Error('Truncated JPEG segment');
    const length = input.readUInt16BE(offset); if (length < 2 || offset + length > input.length) throw new Error('Invalid JPEG segment length');
    const payloadStart = offset + 2; const payload = input.subarray(payloadStart, offset + length);
    const privateMarker = marker === 0xe1 || marker === 0xed || marker === 0xef || marker === 0xeb;
    const exifOrXmp = payload.subarray(0, 6).toString('ascii') === 'Exif\0\0' || payload.subarray(0, 29).toString('ascii').startsWith('http://ns.adobe.com/xap/1.0/') || payload.subarray(0, 35).toString('ascii').startsWith('http://ns.adobe.com/xmp/extension/');
    if (!(privateMarker && (exifOrXmp || marker !== 0xe1))) parts.push(input.subarray(markerStart, offset + length));
    offset += length;
  }
  throw new Error('JPEG is missing scan data');
}
function stripPngMetadata(input) {
  const signature = Buffer.from([137,80,78,71,13,10,26,10]);
  if (input.length < 20 || !input.subarray(0, 8).equals(signature)) throw new Error('Invalid PNG');
  const parts = [input.subarray(0, 8)]; let offset = 8; let foundEnd = false;
  while (offset + 12 <= input.length) {
    const length = input.readUInt32BE(offset); const end = offset + 12 + length;
    if (end > input.length) throw new Error('Invalid PNG chunk length');
    const type = input.toString('ascii', offset + 4, offset + 8);
    if (!['eXIf','tEXt','zTXt','iTXt'].includes(type)) parts.push(input.subarray(offset, end));
    offset = end; if (type === 'IEND') { foundEnd = true; break; }
  }
  if (!foundEnd || offset !== input.length) throw new Error('Invalid PNG ending');
  return Buffer.concat(parts);
}
function stripWebpMetadata(input) {
  if (input.length < 20 || input.toString('ascii',0,4) !== 'RIFF' || input.toString('ascii',8,12) !== 'WEBP' || input.readUInt32LE(4) !== input.length - 8) throw new Error('Invalid WebP');
  const chunks = []; let offset = 12;
  while (offset + 8 <= input.length) {
    const type = input.toString('ascii', offset, offset + 4); const size = input.readUInt32LE(offset + 4); const padded = size + (size % 2); const end = offset + 8 + padded;
    if (end > input.length) throw new Error('Invalid WebP chunk length');
    if (type !== 'EXIF' && type !== 'XMP ') chunks.push({type, bytes:Buffer.from(input.subarray(offset,end))}); offset = end;
  }
  if (offset !== input.length) throw new Error('Malformed WebP chunk padding');
  const vp8x = chunks.find(chunk => chunk.type === 'VP8X'); if (vp8x && vp8x.bytes.length >= 9) vp8x.bytes[8] &= ~(0x08 | 0x04);
  const body = Buffer.concat(chunks.map(chunk => chunk.bytes)); const header = Buffer.alloc(12);
  header.write('RIFF',0,'ascii'); header.writeUInt32LE(body.length + 4,4); header.write('WEBP',8,'ascii'); return Buffer.concat([header,body]);
}
export function getImageDimensions(input, mime) {
  const b=Buffer.from(input);
  if(mime==='image/png'){if(b.length<24||b.toString('ascii',12,16)!=='IHDR')throw new Error('Invalid PNG dimensions');return {width:b.readUInt32BE(16),height:b.readUInt32BE(20)};}
  if(mime==='image/jpeg'){
    let o=2; while(o+4<=b.length&&b[o]===0xff){while(o<b.length&&b[o]===0xff)o++;const marker=b[o++];if(marker===0xda||marker===0xd9)break;if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;const n=b.readUInt16BE(o);if(n<2||o+n>b.length)break;const sof=[0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker);if(sof&&n>=7)return {height:b.readUInt16BE(o+3),width:b.readUInt16BE(o+5)};o+=n;} throw new Error('JPEG dimensions are missing');
  }
  if(mime==='image/webp'){
    let o=12; while(o+8<=b.length){const type=b.toString('ascii',o,o+4),n=b.readUInt32LE(o+4),d=o+8;if(d+n>b.length)break;if(type==='VP8X'&&n>=10)return {width:1+b.readUIntLE(d+4,3),height:1+b.readUIntLE(d+7,3)};if(type==='VP8L'&&n>=5&&b[d]===0x2f){const a=b[d+1],c=b[d+2],e=b[d+3],f=b[d+4];return {width:1+(a|((c&0x3f)<<8)),height:1+((c>>6)|(e<<2)|((f&0x0f)<<10))};}if(type==='VP8 '&&n>=10&&b[d+3]===0x9d&&b[d+4]===0x01&&b[d+5]===0x2a)return {width:b.readUInt16LE(d+6)&0x3fff,height:b.readUInt16LE(d+8)&0x3fff};o=d+n+(n%2);} throw new Error('WebP dimensions are missing');
  }
  throw new TypeError('Unsupported image type');
}