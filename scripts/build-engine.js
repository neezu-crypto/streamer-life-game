#!/usr/bin/env node
// 비공개 functions/의 게임 대본·판정 엔진을 브라우저용 공개 사본(engine/)으로 만든다.
// 2026-12-21 결정: 대본 공개 허용. 원본은 functions/ 쪽이며 engine/은 이 스크립트로만 고친다.
//   node scripts/build-engine.js
// 결과: engine/game-data.js, engine/life-engine.js, engine/life-session.js (ES 모듈)
//       engine/version.json (내용 해시 - 화면이 ?v=로 캐시를 나눈다)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const src = path.join(root, 'functions');
const out = path.join(root, 'engine');
fs.mkdirSync(out, { recursive: true });

const NOTICE = '// 스트리머 인생게임 - 게임 대본·판정 엔진. © 스트리머 게임시리즈 운영자. 무단 복제·재배포 금지.\n'
  + '// 이 파일은 scripts/build-engine.js가 만든 사본입니다. 직접 고치지 마세요.\n';

// CommonJS 파일을 ES 모듈로 감싼다. require는 같은 폴더의 다른 사본만 허용한다.
function wrap(file, deps) {
  let code = fs.readFileSync(path.join(src, file), 'utf8');
  const imports = deps.map((d, i) => `import __dep${i} from './${d}.js';`).join('\n');
  const table = deps.map((d, i) => `'./${d}': __dep${i}`).join(', ');
  return NOTICE + imports + '\n'
    + 'const module = { exports: {} };\n'
    + 'const exports = module.exports;\n'
    + `const require = (name) => { const m = ({ ${table} })[name]; if (!m) throw new Error('module not bundled: ' + name); return m; };\n`
    + code + '\n'
    + 'export default module.exports;\n';
}

const files = {
  'game-data.js': wrap('game-data.js', []),
  'life-engine.js': wrap('life-engine.js', ['game-data']),
  'life-session.js': wrap('life-session.js', ['life-engine'])
};
const hash = crypto.createHash('sha256');
for (const [name, body] of Object.entries(files)) {
  fs.writeFileSync(path.join(out, name), body);
  hash.update(body);
}
const version = hash.digest('hex').slice(0, 12);
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ version, builtAt: new Date().toISOString() }) + '\n');
for (const name of Object.keys(files)) {
  const size = fs.statSync(path.join(out, name)).size;
  console.log(name, Math.round(size / 1024) + 'KB');
}
console.log('version', version);
