import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { leerXlsx } from '../src/scripts/amigo-secreto-xlsx.js';

test('rechaza un XLSX cuya hoja supera los 20 MiB descomprimidos', async () => {
  const nombre = Buffer.from('xl/worksheets/sheet1.xml');
  const xml = Buffer.alloc(20 * 1024 * 1024 + 1, ' ');
  xml.write('<worksheet/>');
  const datos = deflateRawSync(xml);
  const crc = crc32(xml);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(datos.length, 18);
  local.writeUInt32LE(xml.length, 22);
  local.writeUInt16LE(nombre.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(datos.length, 20);
  central.writeUInt32LE(xml.length, 24);
  central.writeUInt16LE(nombre.length, 28);

  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(1, 8);
  fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(central.length + nombre.length, 12);
  fin.writeUInt32LE(local.length + nombre.length + datos.length, 16);

  const zip = Buffer.concat([local, nombre, datos, central, nombre, fin]);
  const archivo = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength);
  await assert.rejects(leerXlsx(archivo), { message: 'zip-tamaño' });
});
