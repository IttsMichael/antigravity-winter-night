// Safe, self-contained ASAR patcher & unpatcher for Winter Night overlay.
// Touches only resources/app.asar (always backed up first to app.asar.winter-night.bak).
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MARKER_START = '// --- WINTER NIGHT OVERLAY LOADER ---';
const MARKER_END = '// --- END WINTER NIGHT OVERLAY LOADER ---';

const LOADER_SNIPPET = `
${MARKER_START}
try {
  const _wnFs = require('fs');
  const _wnPath = require('path');
  const _wnOs = require('os');
  const _wnOverlayPath = _wnPath.join(_wnOs.homedir(), '.gemini', 'antigravity', 'winter-night', 'overlay.js');
  const _wnInjectToHub = (wc) => {
    try {
      if (!wc || wc.isDestroyed()) return;
      const isHub = (0, utils_1.getHubWindows)().some((w) => (0, utils_1.getHubWebContents)(w) === wc);
      if (!isHub) return;
      if (_wnFs.existsSync(_wnOverlayPath)) {
        const code = _wnFs.readFileSync(_wnOverlayPath, 'utf8');
        wc.executeJavaScript(code, true).catch(() => {});
      }
    } catch (_) {}
  };
  electron_1.app.on('web-contents-created', (_ev, wc) => {
    try {
      wc.on('did-finish-load', () => _wnInjectToHub(wc));
      wc.on('dom-ready', () => _wnInjectToHub(wc));
    } catch (_) {}
  });
  // Hot-reload overlay.js into open hub windows when edited
  _wnFs.watchFile(_wnOverlayPath, { interval: 1200 }, () => {
    try {
      for (const w of (0, utils_1.getHubWindows)()) {
        _wnInjectToHub((0, utils_1.getHubWebContents)(w));
      }
    } catch (_) {}
  });
} catch (_) {}
${MARKER_END}
`;

const ASAR_PATH = path.join(
  process.env.LOCALAPPDATA,
  'Programs',
  'Antigravity',
  'resources',
  'app.asar'
);
const BACKUP_PATH = ASAR_PATH + '.winter-night.bak';

function readAsar(filePath) {
  const buf = fs.readFileSync(filePath);
  const hdrPickleSize = buf.readUInt32LE(4);
  const hdrStringSize = buf.readUInt32LE(12);
  const headerJson = buf.subarray(16, 16 + hdrStringSize).toString('utf8');
  const header = JSON.parse(headerJson);
  const dataOffset = 8 + hdrPickleSize;
  const dataPayload = buf.subarray(dataOffset);
  return { header, dataPayload };
}

function writeAsar(filePath, header, dataBuffers) {
  const jsonBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const padLen = (4 - (jsonBuf.length % 4)) % 4;
  const paddedJson = padLen ? Buffer.concat([jsonBuf, Buffer.alloc(padLen)]) : jsonBuf;

  // Chromium Pickle layout used by Electron ASAR:
  // [0..4]   uint32 = 4 (size of outer pickle payload)
  // [4..8]   uint32 = 8 + paddedJson.length (size of header pickle)
  // [8..12]  uint32 = 4 + paddedJson.length (inner pickle payload size)
  // [12..16] uint32 = jsonBuf.length (unpadded UTF-8 string byte length)
  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(8 + paddedJson.length, 4);
  prefix.writeUInt32LE(4 + paddedJson.length, 8);
  prefix.writeUInt32LE(jsonBuf.length, 12);

  const tmpPath = filePath + '.winter-night.tmp';
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeSync(fd, prefix);
    fs.writeSync(fd, paddedJson);
    for (const chunk of dataBuffers) {
      fs.writeSync(fd, chunk);
    }
  } finally {
    fs.closeSync(fd);
  }
  return tmpPath;
}

function computeIntegrity(contentBuf, blockSize = 4194304) {
  const hash = crypto.createHash('sha256').update(contentBuf).digest('hex');
  const blocks = [];
  for (let off = 0; off < contentBuf.length; off += blockSize) {
    const slice = contentBuf.subarray(off, Math.min(off + blockSize, contentBuf.length));
    blocks.push(crypto.createHash('sha256').update(slice).digest('hex'));
  }
  if (blocks.length === 0) {
    blocks.push(hash);
  }
  return { algorithm: 'SHA256', hash, blockSize, blocks };
}

function install() {
  if (!fs.existsSync(ASAR_PATH)) {
    throw new Error(`Antigravity app.asar not found at: ${ASAR_PATH}`);
  }

  // Always back up the pristine original app.asar before any modification
  if (!fs.existsSync(BACKUP_PATH)) {
    fs.copyFileSync(ASAR_PATH, BACKUP_PATH);
    console.log('Backed up original app.asar to:', BACKUP_PATH);
  } else {
    console.log('Original backup already exists:', BACKUP_PATH);
  }

  // Always patch from the clean backup so re-installing is idempotent
  const { header, dataPayload } = readAsar(BACKUP_PATH);
  const mainEntry = header.files && header.files.dist && header.files.dist.files && header.files.dist.files['main.js'];
  if (!mainEntry) {
    throw new Error('Could not locate dist/main.js inside app.asar');
  }

  const origOffset = Number(mainEntry.offset);
  const origMainBuf = dataPayload.subarray(origOffset, origOffset + mainEntry.size);
  let mainJs = origMainBuf.toString('utf8');

  // Strip any previous marker block if present
  const startIdx = mainJs.indexOf(MARKER_START);
  const endIdx = mainJs.indexOf(MARKER_END);
  if (startIdx !== -1 && endIdx !== -1) {
    mainJs = mainJs.slice(0, startIdx) + mainJs.slice(endIdx + MARKER_END.length);
  }

  const patchedMainJs = mainJs + LOADER_SNIPPET;
  const patchedMainBuf = Buffer.from(patchedMainJs, 'utf8');

  // Append patched main.js to the end of dataPayload so no existing file offsets shift
  const newOffset = dataPayload.length;
  mainEntry.offset = String(newOffset);
  mainEntry.size = patchedMainBuf.length;
  if (mainEntry.integrity) {
    mainEntry.integrity = computeIntegrity(patchedMainBuf, mainEntry.integrity.blockSize || 4194304);
  }

  const tmpPath = writeAsar(ASAR_PATH, header, [dataPayload, patchedMainBuf]);

  // Verify the newly written ASAR can be parsed back and has matching SHA256
  const verify = readAsar(tmpPath);
  const vEntry = verify.header.files.dist.files['main.js'];
  const vBuf = verify.dataPayload.subarray(Number(vEntry.offset), Number(vEntry.offset) + vEntry.size);
  const vHash = crypto.createHash('sha256').update(vBuf).digest('hex');
  if (vEntry.integrity && vEntry.integrity.hash !== vHash) {
    fs.unlinkSync(tmpPath);
    throw new Error('Verification failed: SHA256 mismatch on patched dist/main.js');
  }

  try {
    fs.renameSync(tmpPath, ASAR_PATH);
  } catch (err) {
    // Windows cannot rename over a locked file if Antigravity is still running
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
    }
    if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
      console.error('LOCKED: Antigravity is currently running and locking app.asar.');
      console.error('Close Antigravity completely, then re-run this install command.');
      process.exit(2);
    }
    throw err;
  }

  console.log('Successfully patched app.asar and verified integrity.');
}

function undo() {
  if (!fs.existsSync(BACKUP_PATH)) {
    console.log('No app.asar backup found (already clean or never patched).');
    return;
  }
  try {
    fs.copyFileSync(BACKUP_PATH, ASAR_PATH);
    fs.unlinkSync(BACKUP_PATH);
    console.log('Restored original app.asar from backup and removed backup file.');
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
      console.error('LOCKED: Antigravity is currently running and locking app.asar.');
      console.error('Close Antigravity completely, then re-run this undo command.');
      process.exit(2);
    }
    throw err;
  }
}

const cmd = process.argv[2];
if (cmd === 'install') {
  install();
} else if (cmd === 'undo') {
  undo();
} else {
  console.error('Usage: node patch-asar.js <install|undo>');
  process.exit(1);
}
