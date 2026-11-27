import { z } from "zod";

export interface HardwareMetric { id:string; label:string; value:number|null; unit:"%"|"°C"|"GiB"|"W"; source:"system"|"nvidia-smi"|"libre-hardware-monitor"; device?:string; reason?:string }
export interface HardwareSnapshot { sampledAt:string; metrics:HardwareMetric[]; gpuStatus:string; sensorStatus:string }
export const hardwareReadSchema=z.object({gpu:z.boolean().default(false),sensors:z.boolean().default(false),refresh:z.boolean().default(false)}).strict();
export const hardwareWidgetSchema=z.object({
  metrics:z.array(z.object({id:z.string().min(1).max(240),label:z.string().max(24).optional(),threshold:z.number().finite().min(0).max(100000).optional(),color:z.string().regex(/^#[a-f0-9]{6}$/i).optional()}).strict()).min(1).max(8).default([{id:"cpu.usage"},{id:"memory.usage"}]),
  intervalSeconds:z.number().int().min(1).max(30).default(2),showLabels:z.boolean().default(true),showUnits:z.boolean().default(true),
}).strict();
export type HardwareWidgetSettings=z.infer<typeof hardwareWidgetSchema>;
export function hardwareSettings(value:unknown):HardwareWidgetSettings { const parsed=hardwareWidgetSchema.safeParse(value);return parsed.success?parsed.data:hardwareWidgetSchema.parse({}); }
export function numericSensor(raw:unknown,min=0,max=100000):number|null {const value=typeof raw==="number"?raw:typeof raw==="string"&&raw.trim()!==""?Number(raw.trim()):NaN;return Number.isFinite(value)&&value>=min&&value<=max?value:null;}
export function cpuUsage(previous:{idle:number;total:number}|null,next:{idle:number;total:number}):number|null {if(!previous)return null;const total=next.total-previous.total,idle=next.idle-previous.idle;if(total<=0||idle<0||idle>total)return null;return Math.max(0,Math.min(100,(1-idle/total)*100));}
function csvLine(line:string):string[]{const result:string[]=[];let value="",quoted=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){result.push(value.trim());value="";}else value+=c;}result.push(value.trim());return result;}
export function nvidiaMetrics(text:string):HardwareMetric[]{
  const result:HardwareMetric[]=[];
  for(const line of text.trim().split(/\r?\n/).slice(0,16)){
    const [rawId,name,load,temperature,used,total,power]=csvLine(line),index=numericSensor(rawId,0,31);if(index===null||!Number.isInteger(index)||!name||temperature===undefined)continue;
    const id=`gpu.${index}`,device=name.slice(0,180),memoryUsed=numericSensor(used),memoryTotal=numericSensor(total);
    const add=(suffix:string,label:string,value:number|null,unit:HardwareMetric["unit"])=>result.push({id:`${id}.${suffix}`,label:`GPU ${index} ${label}`,value,unit,source:"nvidia-smi",device,...value===null?{reason:"驱动未提供该数值"}:{}});
    add("usage","使用率",numericSensor(load,0,100),"%");add("temperature","温度",numericSensor(temperature,0,150),"°C");
    add("memory","显存使用率",memoryUsed!==null&&memoryTotal&&memoryUsed<=memoryTotal?memoryUsed/memoryTotal*100:null,"%");
    add("memoryUsed","已用显存",memoryUsed===null?null:memoryUsed/1024,"GiB");add("power","功耗",numericSensor(power,0,1500),"W");
  }
  return result;
}
export function hardwareValue(metric:HardwareMetric|undefined,units=true):string {if(!metric||metric.value===null)return "—";const value=metric.unit==="GiB"?metric.value.toFixed(1):Math.round(metric.value).toString();return value+(units?metric.unit:"");}
