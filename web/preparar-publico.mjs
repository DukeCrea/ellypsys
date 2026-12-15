import { cpSync, readFileSync, writeFileSync } from 'node:fs';

// En el visor público todos los recursos se sirven desde el propio dominio.
const output = 'dist-publico';
cpSync('share', output, { recursive:true });
cpSync('node_modules/@mediapipe/tasks-vision/wasm', output+'/wasm', { recursive:true });
cpSync('../THIRD_PARTY_NOTICES.md', output+'/creditos.txt');
const path = output+'/index.html';
const policy = "connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'none'";
const html = readFileSync(path, 'utf8');
writeFileSync(path, html.replace('<head>', `<head>\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`));
