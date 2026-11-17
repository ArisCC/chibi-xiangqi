"""將既有正式前端建置轉成 Node 執行；不納入工作樹未發布的玩法。"""
from pathlib import Path
import shutil,sys,hashlib,json
source=Path(sys.argv[1]);target=Path(sys.argv[2]);target.mkdir(parents=True,exist_ok=True)
shutil.copytree(source/'dist',target/'dist',dirs_exist_ok=True)
entry=target/'dist/server/index.js';text=entry.read_text()
needle='import { env } from "cloudflare:workers";'
assert text.count(needle)==1,'預期的 Worker binding 已改變，停止封裝'
entry.write_text(text.replace(needle,'const env = {}; // 本機版未使用 D1，維持原有記憶體房間。'))
(target/'package.json').write_text('{"type":"module","private":true}\n')
(target/'production.mjs').write_text("import { startProdServer } from 'vinext/server/prod-server';\nprocess.env.NODE_ENV = 'production';\nawait startProdServer({host:'127.0.0.1',port:Number(process.env.PORT || 5199),outDir:new URL('./dist',import.meta.url).pathname});\n")
manifest={str(p.relative_to(source/'dist')):hashlib.sha256(p.read_bytes()).hexdigest() for p in (source/'dist').rglob('*') if p.is_file()}
(target/'source-manifest.json').write_text(json.dumps(manifest,indent=2))
