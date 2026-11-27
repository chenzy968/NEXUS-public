import type { LayoutDocument } from "./layout";
import { deriveTaskbarSurface } from "./taskbar-layout.ts";

export function createDefaultLayout(): LayoutDocument {
  return {
    version: 2,
    compact: {
      canvas: {
        width: 560,
        height: 38,
        radius: 19,
        opacity: 0.94,
        backgroundMode: "glass",
        backgroundColor: "#f5f5f5",
        blur: 24,
        gridSize: 1,
        allowOverlap: false
      },
      items: [
        {
          instanceId: "compact-clock",
          widgetId: "island.clock",
          rect: { x: 12, y: 6, w: 56, h: 24 },
          visible: true,
          locked: false,
          zIndex: 1,
          props: {},
          typography: {}
        },
        {
          instanceId: "compact-date",
          widgetId: "island.date",
          rect: { x: 78, y: 6, w: 80, h: 24 },
          visible: true,
          locked: false,
          zIndex: 2,
          props: {},
          typography: {}
        },
        {
          instanceId: "compact-next",
          widgetId: "island.next-class",
          rect: { x: 168, y: 6, w: 132, h: 24 },
          visible: true,
          locked: false,
          zIndex: 3,
          props: {},
          typography: {}
        },
        {
          instanceId: "compact-hardware",
          widgetId: "hardware.monitor",
          rect: { x: 312, y: 6, w: 184, h: 24 },
          visible: true,
          locked: false,
          zIndex: 4,
          props: {},
          typography: {}
        },
        {
          instanceId: "compact-ai",
          widgetId: "ai.assistant",
          rect: { x: 512, y: 6, w: 32, h: 24 },
          visible: true,
          locked: false,
          zIndex: 5,
          props: {},
          typography: {}
        }
      ]
    },
    expanded: {
      canvas: {
        width: 720,
        height: 380,
        radius: 32,
        opacity: 0.84,
        blur: 38,
        gridSize: 4,
        allowOverlap: false
      },
      items: [
        {
          instanceId: "expanded-header",
          widgetId: "island.header",
          rect: { x: 18, y: 16, w: 684, h: 48 },
          visible: true,
          locked: false,
          zIndex: 1,
          props: {},
          typography: {}
        },
        {
          instanceId: "expanded-next",
          widgetId: "island.next-class",
          rect: { x: 18, y: 76, w: 394, h: 100 },
          visible: true,
          locked: false,
          zIndex: 2,
          props: {},
          typography: {}
        },
        {
          instanceId: "expanded-agenda",
          widgetId: "island.agenda",
          rect: { x: 422, y: 76, w: 280, h: 180 },
          visible: true,
          locked: false,
          zIndex: 3,
          props: {},
          typography: {}
        },
        {
          instanceId: "expanded-ai",
          widgetId: "ai.assistant",
          rect: { x: 18, y: 188, w: 394, h: 174 },
          visible: true,
          locked: false,
          zIndex: 4,
          props: {},
          typography: {}
        },
        {
          instanceId: "expanded-note",
          widgetId: "notes.quick-note",
          rect: { x: 422, y: 268, w: 280, h: 94 },
          visible: true,
          locked: false,
          zIndex: 5,
          props: {},
          typography: {}
        }
      ]
    }
  };
}

export function createDefaultTaskbarLayout(source?: LayoutDocument, size = {width:360,height:32}): LayoutDocument {
  const original = structuredClone(source ?? createDefaultLayout());
  const compact = deriveTaskbarSurface(original.compact,Math.max(200,Math.min(1000,Math.round(size.width))),Math.max(28,Math.min(48,Math.round(size.height))));
  compact.items=compact.items.map((item,index)=>({...item,instanceId:`taskbar-${index}-${item.widgetId.slice(0,80)}`}));
  compact.items.unshift({instanceId:"taskbar-grip",widgetId:"desktop.drag-handle",rect:{x:4,y:Math.floor((compact.canvas.height-24)/2)-1,w:20,h:24},visible:true,locked:false,zIndex:0,props:{},typography:{}});
  return {version:2,compact,expanded:{...original.expanded,items:original.expanded.items.map((item,index)=>({...item,instanceId:`taskbar-expanded-${index}-${item.widgetId.slice(0,80)}`}))}};
}
