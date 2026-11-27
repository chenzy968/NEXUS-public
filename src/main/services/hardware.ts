import { cpus,freemem,totalmem } from "node:os";
import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { hardwareReadSchema,cpuUsage,nvidiaMetrics,numericSensor,type HardwareMetric,type HardwareSnapshot } from "../../shared/hardware";

let previousCpu:{idle:number;total:number}|null=null,lastSystem=0,cpuValue:number|null=null;
let gpuCache:HardwareMetric[]=[],gpuAt=0,gpuPending:Promise<void>|null=null,gpuStatus="按需读取显卡",smiPath:string|undefined;
let sensorCache:HardwareMetric[]=[],sensorAt=0,sensorPending:Promise<void>|null=null,sensorStatus="可读取已运行的 LibreHardwareMonitor WMI 传感器";
function run(file:string,args:string[],timeout=3000):Promise<string>{return new Promise((resolve,reject)=>execFile(file,args,{windowsHide:true,timeout,maxBuffer:128*1024,encoding:"utf8"},(error,stdout)=>error?reject(error):resolve(stdout)));}
async function findNvidia(){
  if(smiPath)return smiPath;
  const candidates=[join(process.env.WINDIR??"C:\\Windows","System32","nvidia-smi.exe"),join(process.env.ProgramFiles??"C:\\Program Files","NVIDIA Corporation","NVSMI","nvidia-smi.exe")];
  for(const path of candidates)try{await access(path);smiPath=path;return path;}catch{/* Try the other fixed driver location. */}
  throw new Error("NVIDIA driver tool unavailable");
}
async function readGpu(refresh:boolean){
  if(gpuPending)return gpuPending;if(Date.now()-gpuAt<(refresh?1000:2000))return;
  gpuPending=(async()=>{
    try{const file=await findNvidia();const text=await run(file,["--query-gpu=index,name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw","--format=csv,noheader,nounits"]);gpuCache=nvidiaMetrics(text);gpuStatus=gpuCache.length?"NVIDIA 驱动实时数据":"驱动未返回监测数据";}
    catch{gpuCache=[];gpuStatus="未检测到可读取的 NVIDIA 驱动数据；其他显卡可使用传感器来源";}
    finally{gpuAt=Date.now();gpuPending=null;}
  })();return gpuPending;
}
async function readSensors(refresh:boolean){
  if(sensorPending)return sensorPending;if(Date.now()-sensorAt<(refresh?1000:sensorCache.length?10000:30000))return;
  sensorPending=(async()=>{
    try{
      if(process.platform!=="win32")throw new Error();
      const file=join(process.env.WINDIR??"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
      const script="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);$s=@(Get-CimInstance -Namespace 'root/LibreHardwareMonitor' -ClassName 'Sensor' | Where-Object { $_.SensorType -in @('Temperature','Load','Data','Power') } | Select-Object -First 200 Identifier,Name,SensorType,Value,Parent);ConvertTo-Json -InputObject $s -Compress";
      const parsed=JSON.parse((await run(file,["-NoLogo","-NoProfile","-NonInteractive","-Command",script],5000)).replace(/^\uFEFF/,""));
      const rows=Array.isArray(parsed)?parsed:[];sensorCache=[];
      for(const row of rows.slice(0,200)){
        if(typeof row.Identifier!=="string"||typeof row.Name!=="string")continue;
        const unit=row.SensorType==="Temperature"?"°C":row.SensorType==="Load"?"%":row.SensorType==="Data"?"GiB":row.SensorType==="Power"?"W":null;if(!unit)continue;
        const value=numericSensor(row.Value,0,unit==="%"?100:unit==="°C"?150:100000),id="lhm."+createHash("sha256").update(row.Identifier).digest("hex").slice(0,24);
        sensorCache.push({id,label:row.Name.slice(0,160),value,unit,source:"libre-hardware-monitor",device:String(row.Parent??"").slice(0,180)});
        if(unit==="°C"&&/\/(?:intelcpu|amdcpu)\//i.test(row.Identifier)&&/package|tctl|tdie|core max/i.test(row.Name)&&!sensorCache.some(metric=>metric.id==="cpu.temperature"))sensorCache.push({id:"cpu.temperature",label:"CPU 温度",value,unit,source:"libre-hardware-monitor"});
      }
      sensorStatus=sensorCache.length?"LibreHardwareMonitor 传感器已连接":"传感器服务没有返回可用读数";
    }catch{sensorCache=[];sensorStatus="未发现 LibreHardwareMonitor WMI 传感器；CPU 与部分显卡温度暂不可用";}
    finally{sensorAt=Date.now();sensorPending=null;}
  })();return sensorPending;
}
export async function readHardware(input:unknown={}):Promise<HardwareSnapshot>{
  const options=hardwareReadSchema.parse(input),now=Date.now();
  if(now-lastSystem>=500){if(now-lastSystem>65000)previousCpu=null;const processors=cpus(),next=processors.reduce((sum,cpu)=>({idle:sum.idle+cpu.times.idle,total:sum.total+Object.values(cpu.times).reduce((a,b)=>a+b,0)}),{idle:0,total:0});cpuValue=cpuUsage(previousCpu,next);previousCpu=next;lastSystem=now;}
  await Promise.all([options.gpu?readGpu(options.refresh):undefined,options.sensors?readSensors(options.refresh):undefined]);
  const total=totalmem(),available=freemem(),used=Math.max(0,total-available),gib=1024**3;
  const metrics:HardwareMetric[]=[{id:"cpu.usage",label:"CPU",value:cpuValue,unit:"%",source:"system",...cpuValue===null?{reason:"正在采样"}:{}},{id:"memory.usage",label:"内存",value:total>0?used/total*100:null,unit:"%",source:"system"},{id:"memory.used",label:"已用内存",value:used/gib,unit:"GiB",source:"system"},{id:"memory.available",label:"可用内存",value:available/gib,unit:"GiB",source:"system"}];
  const gpuFresh=options.gpu||Date.now()-gpuAt<5000,sensorsFresh=options.sensors||Date.now()-sensorAt<15000;
  if(gpuFresh)metrics.push(...gpuCache);if(sensorsFresh)metrics.push(...sensorCache);
  if(!metrics.some(metric=>metric.id==="gpu.0.temperature"))metrics.push({id:"gpu.0.temperature",label:"GPU 0 温度",value:null,unit:"°C",source:"nvidia-smi",reason:gpuStatus});
  if(!metrics.some(metric=>metric.id==="cpu.temperature"))metrics.push({id:"cpu.temperature",label:"CPU 温度",value:null,unit:"°C",source:"libre-hardware-monitor",reason:sensorStatus});
  return{sampledAt:new Date().toISOString(),metrics,gpuStatus,sensorStatus};
}
