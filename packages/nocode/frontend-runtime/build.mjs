import {mkdir,cp,readdir} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
// 测试留在交付根目录（`npm test` 在那里跑），不进 dist —— dist 是给浏览器的静态产物。
for(const f of await readdir('.'))if(!['dist','node_modules','build.mjs','serve.mjs','package.json','critical-paths.test.mjs'].includes(f))await cp(f,'dist/'+f,{recursive:true});
console.log('Built static frontend into dist/; no server runtime required.');
