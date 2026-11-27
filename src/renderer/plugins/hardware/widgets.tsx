import { useEffect,useState } from "react";
import { RefreshCw } from "lucide-react";
import type { WidgetViewProps } from "../../plugin-api";
import { Typography } from "../../components/Typography";
import { hardwareSettings,hardwareValue,type HardwareSnapshot,type HardwareWidgetSettings } from "../../../shared/hardware";
import type { SurfaceId } from "../../../shared/layout";
import "./hardware.css";

export function HardwareWidget({surface,props,typography}:WidgetViewProps){
  const settings=hardwareSettings(props),[snapshot,setSnapshot]=useState<HardwareSnapshot|null>(null),[error,setError]=useState(false),signature=JSON.stringify(settings);
  useEffect(()=>{
    let alive=true,reading=false,nativeVisible=false,visibilityVersion=0;const options={gpu:settings.metrics.some(metric=>metric.id.startsWith("gpu.")),sensors:settings.metrics.some(metric=>metric.id.startsWith("lhm.")||metric.id==="cpu.temperature")};
    const read=async()=>{if(reading||!nativeVisible||document.hidden||!window.nexus?.hardware)return;reading=true;try{const value=await window.nexus.hardware.read(options);if(alive){setSnapshot(value);setError(false);}}catch{if(alive)setError(true);}finally{reading=false;}};
    const unsubscribe=window.nexus?.hardware.onVisibility(visible=>{visibilityVersion++;nativeVisible=visible;if(visible)void read();});
    void window.nexus?.hardware.isVisible().then(visible=>{if(alive&&visibilityVersion===0){nativeVisible=visible;void read();}}).catch(()=>undefined);
    const timer=setInterval(()=>void read(),settings.intervalSeconds*1000);const visible=()=>{if(!document.hidden)void read();};document.addEventListener("visibilitychange",visible);
    return()=>{alive=false;clearInterval(timer);unsubscribe?.();document.removeEventListener("visibilitychange",visible);};
  },[signature]);
  return <div className={`hardware-widget hardware-widget--${surface} ${surface==="compact"&&settings.metrics.length>=3&&settings.showLabels?"is-dense":""}`} aria-label="硬件监控" title={error?"监测暂不可用":snapshot?`更新于 ${new Date(snapshot.sampledAt).toLocaleTimeString("zh-CN")}`:"正在采样"}>
    {settings.metrics.slice(0,surface==="compact"?3:8).map(selection=>{const metric=snapshot?.metrics.find(metric=>metric.id===selection.id),value=error?undefined:metric,label=selection.label||metric?.label||selection.id,highlight=value?.value!==null&&value?.value!==undefined&&selection.threshold!==undefined&&value.value>=selection.threshold;return <div key={selection.id} className={`hardware-metric ${highlight?"is-highlighted":""}`} title={`${label} ${hardwareValue(value)}${metric?.device?` · ${metric.device}`:""}${!value||value.value===null?` · ${metric?.reason??"正在采样"}`:""}`} style={highlight?{color:selection.color??"var(--accent)"}:undefined}>
      {settings.showLabels?<span className="hardware-metric-label">{label}</span>:null}<Typography as="strong" slot="hardware.value" typography={typography}>{hardwareValue(value,settings.showUnits)}</Typography>
      {surface==="expanded"&&value?.unit==="%"&&value.value!==null?<span className="hardware-meter"><i style={{width:`${Math.min(100,Math.max(0,value.value))}%`}}/></span>:null}
    </div>;})}
  </div>;
}
export function HardwareSettings({surface,props,onChange}:{surface:SurfaceId;props:Record<string,unknown>;onChange(props:Record<string,unknown>):void}){
  const settings=hardwareSettings(props),[snapshot,setSnapshot]=useState<HardwareSnapshot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function read(refresh=false){setBusy(true);try{setSnapshot(await window.nexus!.hardware.read({gpu:true,sensors:true,refresh}));setError("");}catch{setError("暂时无法读取硬件数据。");}finally{setBusy(false);}}
  useEffect(()=>{void read();},[]);
  const save=(patch:Partial<HardwareWidgetSettings>)=>onChange({...settings,...patch});
  const metrics=snapshot?.metrics??[{id:"cpu.usage",label:"CPU"},{id:"memory.usage",label:"内存"},{id:"gpu.0.temperature",label:"GPU 0 温度"}];
  const limit=surface==="compact"?3:8;
  return <div className="hardware-settings">
    <div className="hardware-settings-heading"><span>显示指标 · 最多 {limit} 项</span><button className="icon-button" aria-label="刷新硬件传感器" disabled={busy} onClick={()=>void read(true)}><RefreshCw size={13}/></button></div>
    <div className="hardware-metric-options">{metrics.map(metric=><label key={metric.id}><input type="checkbox" checked={settings.metrics.some(item=>item.id===metric.id)} disabled={!settings.metrics.some(item=>item.id===metric.id)&&settings.metrics.length>=limit} onChange={event=>{const next=event.target.checked?[...settings.metrics,{id:metric.id}]:settings.metrics.filter(item=>item.id!==metric.id);if(next.length)save({metrics:next});}}/><span>{metric.label}</span><small>{"value"in metric?hardwareValue(metric):"—"}</small></label>)}</div>
    {settings.metrics.map((item,index)=><div className="hardware-selection" key={item.id}>
      <label>显示名称<input aria-label={`指标 ${index+1} 名称`} value={item.label??""} placeholder={snapshot?.metrics.find(metric=>metric.id===item.id)?.label??item.id} maxLength={24} onChange={event=>save({metrics:settings.metrics.map(entry=>entry.id===item.id?{...entry,label:event.target.value}:entry)})}/></label>
      <label>关注线<input aria-label={`指标 ${index+1} 关注线`} type="number" min={0} max={100000} placeholder="不设" value={item.threshold??""} onChange={event=>save({metrics:settings.metrics.map(entry=>entry.id===item.id?{...entry,threshold:event.target.value===""?undefined:Number(event.target.value)}:entry)})}/></label>
      <label>点缀色<input aria-label={`指标 ${index+1} 颜色`} type="color" value={item.color??"#002fa7"} onChange={event=>save({metrics:settings.metrics.map(entry=>entry.id===item.id?{...entry,color:event.target.value}:entry)})}/></label>
    </div>)}
    <label className="hardware-refresh">刷新间隔<select aria-label="硬件刷新间隔" value={settings.intervalSeconds} onChange={event=>save({intervalSeconds:Number(event.target.value)})}>{[1,2,3,5,10,15,30].map(value=><option key={value} value={value}>{value} 秒</option>)}</select></label>
    <label className="editor-check"><input type="checkbox" checked={settings.showLabels} onChange={event=>save({showLabels:event.target.checked})}/>显示名称</label><label className="editor-check"><input type="checkbox" checked={settings.showUnits} onChange={event=>save({showUnits:event.target.checked})}/>显示单位</label>
    <p className="inspector-help">无读数显示 —。关注线仅改变文字点缀色。显示较多指标时可放大组件。CPU、内存直接读取；显卡使用驱动数据，其他温度可读取已运行的 LibreHardwareMonitor WMI 服务。</p>
    {snapshot?<details><summary>数据来源</summary><p>{snapshot.gpuStatus}</p><p>{snapshot.sensorStatus}</p></details>:null}{error?<p role="status">{error}</p>:null}
  </div>;
}
