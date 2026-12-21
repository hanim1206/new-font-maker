// 폰트 레퍼런스 분석기 실험판 빌드: `node scripts/ref-lab-artifact/build.mjs <예시 폴더> [출력 파일]`
// 예시 폴더 = list.json([{file,label,text}]) + 그림. 줄기 엔진 · 계산부 · 화면을 한 HTML에 넣는다.
import esbuild from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
const here = path.dirname(new URL(import.meta.url).pathname)
const exDir = process.argv[2]
const out = process.argv[3] ?? '/home/user/ref-lab-dist/index.html'
let commit = '모름'
try { commit = execSync('git rev-parse --short HEAD', { cwd: here }).toString().trim() } catch { /* 없음 */ }
const r = await esbuild.build({ entryPoints: [path.join(here, 'app.ts')], bundle: true, format: 'iife', write: false, charset: 'utf8', legalComments: 'none', target: 'es2020' })
const js = r.outputFiles[0].text
const mime = (f) => (f.endsWith('.jpg') || f.endsWith('.jpeg') ? 'image/jpeg' : 'image/png')
const ex = JSON.parse(fs.readFileSync(path.join(exDir, 'list.json'), 'utf8')).map((e) => ({ label: e.label, text: e.text, src: `data:${mime(e.file)};base64,` + fs.readFileSync(path.join(exDir, e.file)).toString('base64') }))
let html = fs.readFileSync(path.join(here, 'template.html'), 'utf8')
html = html.replace('/*__CSS__*/', () => fs.readFileSync(path.join(here, 'style.css'), 'utf8'))
html = html.replace('/*__DATA__*/', () => 'window.EXAMPLES = ' + JSON.stringify(ex).replace(/</g, '\\u003c'))
html = html.replace('/*__JS__*/', () => js.replace(/<\/script/g, '<\\/script'))
html = html.replace('__COMMIT__', commit)
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, html)
console.log(out, (html.length / 1024).toFixed(0) + ' KB', 'engine', commit)
