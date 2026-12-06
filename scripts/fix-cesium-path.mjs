// vite-plugin-cesium 은 base('/geovision/')를 출력 폴더에도 붙여 dist/geovision/cesium 에 복사한다.
// 브라우저는 /geovision/cesium/... 을 요청하므로 dist/cesium 으로 끌어올린다.
import fs from 'node:fs';
const from = 'dist/geovision/cesium', to = 'dist/cesium';
if (fs.existsSync(from)) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(from, to);
  fs.rmSync('dist/geovision', { recursive: true, force: true });
}
