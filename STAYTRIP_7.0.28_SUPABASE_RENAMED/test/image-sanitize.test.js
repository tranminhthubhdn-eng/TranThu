import test from 'node:test';
import assert from 'node:assert/strict';
import { stripImageMetadata, getImageDimensions } from '../lib/image-sanitize.js';
const sharpModule = await import('sharp').catch(() => null);
const sharp = sharpModule?.default;
const sharpUnavailable = 'Skipped: real sharp dependency is not installed in this environment';

function pngChunk(type,data=Buffer.alloc(0)) { const head=Buffer.alloc(8);head.writeUInt32BE(data.length,0);head.write(type,4,'ascii');const tail=Buffer.alloc(4);return Buffer.concat([head,data,tail]); }

test('PNG EXIF and textual metadata chunks are removed while image chunks remain',()=>{
 const sig=Buffer.from([137,80,78,71,13,10,26,10]);const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(1,0);ihdr.writeUInt32BE(1,4);const idat=Buffer.from([1,2,3]);const source=Buffer.concat([sig,pngChunk('IHDR',ihdr),pngChunk('eXIf',Buffer.from('GPS SECRET')),pngChunk('tEXt',Buffer.from('Location\0Home')),pngChunk('IDAT',idat),pngChunk('IEND')]);
 const result=stripImageMetadata(source,'image/png');assert.equal(result.includes(Buffer.from('GPS SECRET')),false);assert.equal(result.includes(Buffer.from('Location')),false);assert.equal(result.includes(Buffer.from('IDAT')),true);assert.equal(result.toString('ascii').includes('IEND'),true);
});

test('JPEG EXIF and XMP APP1 metadata are stripped without removing scan data',()=>{
 const seg=(marker,payload)=>{const h=Buffer.alloc(4);h[0]=0xff;h[1]=marker;h.writeUInt16BE(payload.length+2,2);return Buffer.concat([h,payload]);};
 const source=Buffer.concat([Buffer.from([0xff,0xd8]),seg(0xe1,Buffer.from('Exif\0\0GPSDATA')),seg(0xe1,Buffer.from('http://ns.adobe.com/xap/1.0/\0XMPDATA')),seg(0xdb,Buffer.from([0,1,2])),Buffer.from([0xff,0xda,0,2,0x11,0x22,0xff,0xd9])]);
 const result=stripImageMetadata(source,'image/jpeg');assert.equal(result.includes(Buffer.from('GPSDATA')),false);assert.equal(result.includes(Buffer.from('XMPDATA')),false);assert.equal(result.includes(Buffer.from([0xff,0xda,0,2,0x11,0x22,0xff,0xd9])),true);
});

test('WebP EXIF and XMP chunks are removed and RIFF length is recalculated',()=>{
 const chunk=(type,data)=>{const h=Buffer.alloc(8);h.write(type,0,'ascii');h.writeUInt32LE(data.length,4);return Buffer.concat([h,data,data.length%2?Buffer.from([0]):Buffer.alloc(0)]);};
 const body=Buffer.concat([Buffer.from('WEBP'),chunk('VP8X',Buffer.from([0x0c,0,0,0,0,0,0,0,0])),chunk('EXIF',Buffer.from('GPSDATA')),chunk('XMP ',Buffer.from('XMPDATA')),chunk('VP8 ',Buffer.from([1,2,3,4]))]);const head=Buffer.alloc(8);head.write('RIFF');head.writeUInt32LE(body.length,4);const source=Buffer.concat([head,body]);
 const result=stripImageMetadata(source,'image/webp');assert.equal(result.includes(Buffer.from('GPSDATA')),false);assert.equal(result.includes(Buffer.from('XMPDATA')),false);assert.equal(result.readUInt32LE(4),result.length-8);assert.equal(result.includes(Buffer.from('VP8 ')),true);
});

test('image dimensions are bounded for pixel-bomb protection',()=>{const sig=Buffer.from([137,80,78,71,13,10,26,10]);const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(320,0);ihdr.writeUInt32BE(200,4);const source=Buffer.concat([sig,pngChunk('IHDR',ihdr),pngChunk('IDAT',Buffer.from([1])),pngChunk('IEND')]);assert.deepEqual(getImageDimensions(source,'image/png'),{width:320,height:200});});

import { processListingImage, IMAGE_LIMITS } from '../lib/image-sanitize.js';

test('real image pipeline re-encodes to bounded WebP and strips metadata', { skip: !sharp ? sharpUnavailable : false }, async()=>{
 const source=await sharp({create:{width:3200,height:1800,channels:3,background:{r:80,g:120,b:160}}}).jpeg({quality:95}).withMetadata({exif:{IFD0:{ImageDescription:'PRIVATE TEST METADATA'}}}).toBuffer();
 const result=await processListingImage(source,'image/jpeg');
 assert.equal(result.mime,'image/webp'); assert.equal(result.extension,'webp'); assert.ok(result.buffer.length<IMAGE_LIMITS.outputBytes);
 const meta=await sharp(result.buffer).metadata(); assert.equal(meta.format,'webp'); assert.ok(meta.width<=2560&&meta.height<=2560); assert.equal(meta.exif,undefined); assert.equal(meta.iptc,undefined); assert.equal(meta.xmp,undefined);
});

test('image pipeline rejects MIME mismatch, corrupt files, and animated images', { skip: !sharp ? sharpUnavailable : false }, async()=>{
 const png=await sharp({create:{width:12,height:8,channels:3,background:'white'}}).png().toBuffer();
 await assert.rejects(()=>processListingImage(png,'image/jpeg'));
 await assert.rejects(()=>processListingImage(Buffer.from('not an image'),'image/png'));
 const animated=await sharp({create:{width:2,height:2,channels:4,background:'red'}}).gif().toBuffer();
 await assert.rejects(()=>processListingImage(animated,'image/webp'));
});

test('EXIF orientation is applied before metadata is discarded', { skip: !sharp ? sharpUnavailable : false }, async()=>{
 const source=await sharp({create:{width:40,height:20,channels:3,background:'blue'}}).jpeg().withMetadata({orientation:6}).toBuffer();
 const result=await processListingImage(source,'image/jpeg');
 const meta=await sharp(result.buffer).metadata();
 assert.equal(meta.width,20); assert.equal(meta.height,40); assert.equal(meta.orientation,undefined); assert.equal(meta.exif,undefined);
});

test('image pipeline rejects oversized input and unsupported declared MIME before decoding', async()=>{
 await assert.rejects(()=>processListingImage(Buffer.alloc(IMAGE_LIMITS.inputBytes+1),'image/jpeg'),/file size/i);
 await assert.rejects(()=>processListingImage(Buffer.from('not an image'),'image/gif'),/Unsupported image type/i);
});

test('image pipeline rejects images whose dimensions exceed the per-side limit', { skip: !sharp ? sharpUnavailable : false }, async()=>{
 const oversized=await sharp({create:{width:IMAGE_LIMITS.inputDimension+1,height:1,channels:3,background:'white'}}).png().toBuffer();
 await assert.rejects(()=>processListingImage(oversized,'image/png'),/dimensions exceed/i);
});