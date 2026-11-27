import { useEffect, useMemo, useState } from "react";
import { Layers3, Smartphone } from "lucide-react";
import type { ForgePlugin } from "../../../shared/forge";
import { forgeWidgetDefinitions } from "./runtime";

export function ForgeLivePreview({
  plugin,
  refreshKey
}: {
  plugin: ForgePlugin;
  refreshKey: number;
}) {
  const widgets = useMemo(() => forgeWidgetDefinitions(plugin), [plugin]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    setSelectedIndex(0);
  }, [plugin.id]);

  const widget = widgets[Math.min(selectedIndex, widgets.length - 1)];
  if (!widget) return null;
  const Widget = widget.render;
  const definition = plugin.widgets[Math.min(selectedIndex, widgets.length - 1)];

  return (
    <section className="forge-live-preview">
      <header>
        <div>
          <span><Smartphone size={12} />预览</span>
          <strong>组件预览</strong>
        </div>
        <span>
          {definition.design.archetype} · {definition.design.accent}
        </span>
      </header>
      {plugin.widgets.length > 1 ? (
        <div className="forge-preview-tabs">
          {plugin.widgets.map((candidate, index) => (
            <button
              type="button"
              className={index === selectedIndex ? "is-active" : ""}
              key={candidate.id}
              onClick={() => setSelectedIndex(index)}
            >
              {candidate.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="forge-preview-stage">
        <div className="forge-preview-phone">
          <span className="forge-preview-caption">COMPACT</span>
          <div
            className="forge-preview-surface forge-preview-surface--compact"
            key={`${plugin.id}-${widget.id}-compact-${refreshKey}`}
          >
            <Widget
              surface="compact"
              editing={false}
              props={{}}
              typography={{}}
            />
          </div>
        </div>
        <div className="forge-preview-board">
          <span className="forge-preview-caption">EXPANDED</span>
          <div
            className="forge-preview-surface forge-preview-surface--expanded"
            key={`${plugin.id}-${widget.id}-expanded-${refreshKey}`}
          >
            <Widget
              surface="expanded"
              editing={false}
              props={{}}
              typography={{}}
            />
          </div>
        </div>
      </div>
      <footer>
        <span><Layers3 size={11} />收起态与展开态</span>
        <span>{definition.design.compactEmphasis} emphasis</span>
      </footer>
    </section>
  );
}
