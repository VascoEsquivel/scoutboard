import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {assemble} from './build.mjs';
import {capture,withSeed} from './prop-records.mjs';
import {atomicWrite} from './refresh-schedule.mjs';
const file='archive/props-2027.json';
const saved=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{};
const data=JSON.parse(assemble().split('id="payload" type="application/json">')[1].split('</script>')[0]);
const next=capture(data,withSeed(saved),new Date());
if(Object.keys(next).length>Object.keys(saved).length){
  mkdirSync('archive',{recursive:true});
  await atomicWrite(file,JSON.stringify(next)+'\n');
}
console.log('Pre-tip records:',Object.keys(next).length);
