import { Activity } from "lucide-react";
import type { NexusPlugin } from "../../plugin-api";
import { HardwareWidget,HardwareSettings } from "./widgets";

export const hardwarePlugin:NexusPlugin={manifest:{id:"hardware",name:"硬件监控",version:"0.1.0",description:"显示可选的 CPU、内存、GPU 与温度传感器数值。",builtin:true},widgets:[{
  id:"hardware.monitor",pluginId:"hardware",name:"硬件监控",description:"选择显示指标、刷新间隔和关注数值。",icon:Activity,
  surfaces:{compact:{defaultW:184,defaultH:24,minW:150,minH:22,maxW:800,maxH:48},expanded:{defaultW:280,defaultH:120,minW:180,minH:70,maxW:900,maxH:320}},
  typographySlots:{compact:[{id:"hardware.value",label:"监测数值",defaultFontSize:12,defaultFontWeight:650}],expanded:[{id:"hardware.value",label:"监测数值",defaultFontSize:17,defaultFontWeight:650}]},
  render:HardwareWidget,settings:HardwareSettings,
}]};
