import {cpus,totalmem} from 'node:os';
import {VisionProcess} from './vision-process.mjs';
// Several Python workers run side by side so people can be measured at the same time.
// Each worker handles one image at a time and is started only when it is first needed.
// Sizes adapt to the machine; override with RING_MEASURE_WORKERS / RING_INSPECT_WORKERS.
const GB=1024**3,PER_WORKER_GB=0.9,RESERVED_GB=2;
const cores=Math.max(1,cpus().length);
const memoryLimit=Math.max(1,Math.floor((totalmem()/GB-RESERVED_GB)/PER_WORKER_GB));
const fromEnv=(name,fallback)=>{const n=Number.parseInt(process.env[name]||'',10);return Number.isInteger(n)&&n>0?n:fallback;};
const inspectCount=fromEnv('RING_INSPECT_WORKERS',Math.min(2,Math.max(1,Math.floor(cores/2))));
const measureCount=fromEnv('RING_MEASURE_WORKERS',Math.max(1,Math.min(cores-1,memoryLimit-inspectCount,6)));
export class VisionPool{
 constructor(size,options,make=o=>new VisionProcess(o)){this.workers=Array.from({length:size},()=>make(options));}
 request(image,mode){
  const load=w=>w.pending.size,started=w=>w.child?0:1;
  const worker=this.workers.reduce((best,w)=>load(w)<load(best)||(load(w)===load(best)&&started(w)<started(best))?w:best);
  return worker.request(image,mode);}
 close(){for(const w of this.workers)w.close();}
}
const primary=new VisionPool(measureCount,{maxPending:3,label:'Measurement'});
const inspection=new VisionPool(inspectCount,{timeoutMs:15000,maxPending:3,label:'Live camera check'});
console.log(`[vision] ${measureCount} measurement worker(s), ${inspectCount} live-check worker(s) (${cores} CPU, ${(totalmem()/GB).toFixed(1)} GB)`);
export const measure=(image,mode='measure')=>(mode==='inspect'?inspection:primary).request(image,mode);
export function close(){primary.close();inspection.close();}
process.on('exit',close);
