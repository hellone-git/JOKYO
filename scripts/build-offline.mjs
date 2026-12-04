import {createHash} from 'node:crypto';
import {readdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const dist=fileURLToPath(new URL('../',import.meta.url));
async function list(sub='') {
  const entries=await readdir(path.join(dist,sub),{withFileTypes:true});
  const runtimeEntries = sub ? entries : entries.filter(entry =>
    entry.isDirectory() ? entry.name === 'assets' :
      /\.(?:html|webmanifest|css|js|png|svg|ico|webp)$/.test(entry.name)
  );
  const groups=await Promise.all(runtimeEntries.map(e => e.isDirectory()?list(path.join(sub,e.name)):[path.join(sub,e.name)]));
  return groups.flat().filter(f=>f!=='sw.js');
}
const names=(await list()).sort();
const template=await readFile(new URL('./service-worker.template',import.meta.url),'utf8');
const hash=createHash('sha256').update(template);
for(const name of names) hash.update(name).update(await readFile(path.join(dist,name)));
const id=hash.digest('hex').slice(0,16);
const source="const CACHE = 'jokyo-shell-"+id+"';\nconst FILES = "+JSON.stringify(names.map(f=>'./'+f))+";\n"+template;
await writeFile(path.join(dist,'sw.js'),source);
console.log('JOKYO offline cache '+id+' · '+names.length+' files');
