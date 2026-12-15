// 줄기 시험판 아티팩트 빌드: `node scripts/stem-lab-artifact/build.mjs [출력 폴더]`(기본 /home/user/sl-dist).
// 올리기 = publish_files patch(새 index.html · assets/index-*.js · 바뀐 조각) + 옛 index-*.js remove. avg-* · css는 해시가 같으면 그대로 둠.
// 아티팩트 선언: db(gallery) + downloads(폰트 파일 받기).
import { build } from 'vite'
import react from '@vitejs/plugin-react'
const repo = process.cwd()
await build({
  configFile: false, root: repo + '/scripts/stem-lab-artifact', base: './',
  plugins: [react()],
  resolve: { alias: { '@': repo + '/src-next' } },
  worker: { format: 'es' },
  build: { outDir: process.argv[2] ?? '/home/user/sl-dist', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  logLevel: 'warn',
})
console.log('built')
