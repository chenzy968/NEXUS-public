import { useId } from "react";
import { fontFamilyWithFallback } from "../../../shared/typography";
import {
  Box,
  Copy,
  Eye,
  EyeOff,
  LockKeyhole,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Type,
  UnlockKeyhole
} from "lucide-react";
import {
  contentHeight,
  contentWidth,
  type CanvasSettings,
  type GridRect,
  type LayoutItem,
  type LayoutTarget,
  type SurfaceId,
  type TypographyStyle
} from "../../../shared/layout";
import type { PluginManifest, WidgetDefinition } from "../../plugin-api";
import { islandAppearance } from "../../../shared/island-appearance";

export interface StudioPanelProps {
  target: LayoutTarget;
  surface: SurfaceId;
  canvas: CanvasSettings;
  items: LayoutItem[];
  selectedItemId: string | null;
  selectedTypographySlotId: string | null;
  availableWidgets: WidgetDefinition[];
  plugins: PluginManifest[];
  widgetMap: ReadonlyMap<string, WidgetDefinition>;
  onSelectItem: (instanceId: string | null) => void;
  onSelectTypographySlot: (slotId: string | null) => void;
  onCanvasChange: (patch: Partial<CanvasSettings>) => void;
  onBeginTransaction: () => void;
  onApplyCompactPreset: () => void;
  onUpdateItem: (instanceId: string, patch: Partial<LayoutItem>) => void;
  onUpdateRect: (instanceId: string, rect: GridRect) => void;
  onAddWidget: (widgetId: string) => void;
  onRemoveItem: (instanceId: string) => void;
  onDuplicateItem: (instanceId: string) => void;
  onUpdateTypography: (
    instanceId: string,
    slotId: string,
    patch: Partial<TypographyStyle> | null
  ) => void;
}

interface RangeFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onBegin: () => void;
  onChange: (value: number) => void;
}

function RangeField({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "px",
  onBegin,
  onChange
}: RangeFieldProps) {
  return (
    <label className="range-field">
      <span className="field-label">
        <span>{label}</span>
        <output>{`${Math.round(value * 100) / 100}${unit}`}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={onBegin}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  unit,
  onBegin,
  onChange
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onBegin?: () => void;
  onChange: (value: number) => void;
}) {
  return (
    <label className="number-field">
      <span>{unit ? `${label} · ${unit}` : label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onFocus={onBegin}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
        }}
      />
    </label>
  );
}

export function StudioPanel({
  target,
  surface,
  canvas,
  items,
  selectedItemId,
  selectedTypographySlotId,
  availableWidgets,
  plugins,
  widgetMap,
  onSelectItem,
  onSelectTypographySlot,
  onCanvasChange,
  onBeginTransaction,
  onApplyCompactPreset,
  onUpdateItem,
  onUpdateRect,
  onAddWidget,
  onRemoveItem,
  onDuplicateItem,
  onUpdateTypography
}: StudioPanelProps) {
  const fontListId = useId();
  const selectedItem = items.find((item) => item.instanceId === selectedItemId) ?? null;
  const selectedWidget = selectedItem ? widgetMap.get(selectedItem.widgetId) : null;
  const SelectedWidgetIcon = selectedWidget?.icon;
  const WidgetSettings = selectedWidget?.settings;
  const minimumCanvasWidth = Math.max(200, Math.ceil(contentWidth(items)));
  const minimumCanvasHeight = Math.max(target==="taskbar"&&surface==="compact"?28:32, Math.ceil(contentHeight(items)));
  const typographySlots = selectedWidget?.typographySlots?.[surface] ?? [];
  const activeTypographySlot =
    typographySlots.find((slot) => slot.id === selectedTypographySlotId) ??
    typographySlots[0] ??
    null;
  const activeTypographyOverride =
    selectedItem && activeTypographySlot
      ? selectedItem.typography[activeTypographySlot.id] ?? {}
      : {};

  return (
    <aside className="studio-panel" aria-label="NEXUS Studio 布局设置">
      <header className="studio-panel-header">
        <div>
          <span className="studio-status"><span />STUDIO</span>
          <h2>布局设置</h2>
        </div>
      </header>

      <div className="studio-panel-scroll">
        <section className="inspector-section">
          <div className="inspector-section-title">
            <Box size={14} />
            <h3>画布大小</h3>
          </div>
          <p className="inspector-help">
            画布大小不会改变组件尺寸。
          </p>
          <div className="number-grid number-grid--two">
            <NumberField
              label="宽度"
              value={canvas.width}
              min={minimumCanvasWidth}
              max={target==="taskbar"&&surface==="compact"?1000:1400}
              unit="px"
              onBegin={onBeginTransaction}
              onChange={(width) => onCanvasChange({ width })}
            />
            <NumberField
              label="高度"
              value={canvas.height}
              min={minimumCanvasHeight}
              max={target==="taskbar"&&surface==="compact"?48:900}
              unit="px"
              onBegin={onBeginTransaction}
              onChange={(height) => onCanvasChange({ height })}
            />
          </div>
          <RangeField
            label="圆角"
            value={canvas.radius}
            min={0}
            max={96}
            onBegin={onBeginTransaction}
            onChange={(radius) => onCanvasChange({ radius })}
          />
          {surface === "compact" ? <button className="secondary-button island-preset" onClick={onApplyCompactPreset}>{target==="taskbar"?"恢复长条布局":"应用纤细布局"}</button> : null}
        </section>

        <section className="inspector-section">
          <div className="inspector-section-title">
            <SlidersHorizontal size={14} />
            <h3>画布与吸附</h3>
          </div>
          <RangeField
            label="吸附步长"
            value={canvas.gridSize}
            min={1}
            max={24}
            unit="px"
            onBegin={onBeginTransaction}
            onChange={(gridSize) => onCanvasChange({ gridSize })}
          />
          <RangeField
            label="背景不透明度"
            value={Math.round(canvas.opacity * 100)}
            min={0}
            max={100}
            unit="%"
            onBegin={onBeginTransaction}
            onChange={(opacity) => onCanvasChange({ opacity: opacity / 100 })}
          />
          <label className="island-background-field">背景<select aria-label={`${target==="taskbar"?"任务栏":"灵动岛"}背景材质`} value={canvas.backgroundMode ?? "glass"} onChange={event => { onBeginTransaction(); onCanvasChange({backgroundMode:event.target.value as CanvasSettings["backgroundMode"]}); }}><option value="glass">磨砂</option><option value="solid">纯色</option><option value="transparent">透明</option></select></label>
          <label className="island-background-field">底色<input aria-label={`${target==="taskbar"?"任务栏":"灵动岛"}底色`} type="color" value={canvas.backgroundColor ?? "#f5f5f5"} onFocus={onBeginTransaction} onChange={event => onCanvasChange({backgroundColor:event.target.value})}/></label>
          <label className="island-background-field">文字颜色<input aria-label={`${target==="taskbar"?"任务栏":"灵动岛"}文字颜色`} type="color" value={islandAppearance(canvas).ink} onFocus={onBeginTransaction} onChange={event => onCanvasChange({textColor:event.target.value})}/><button className="icon-button" title="自动文字颜色" aria-label="自动文字颜色" onClick={()=>{onBeginTransaction();onCanvasChange({textColor:undefined});}}><RotateCcw size={12}/></button></label>
          <RangeField
            label="背景模糊"
            value={canvas.blur}
            min={0}
            max={64}
            onBegin={onBeginTransaction}
            onChange={(blur) => onCanvasChange({ blur })}
          />
          <label className="overlap-toggle">
            <span>
              <strong>允许组件叠放</strong>
              <small>关闭时拖动和缩放会自动阻止重叠。</small>
            </span>
            <input
              type="checkbox"
              checked={canvas.allowOverlap}
              onChange={(event) => onCanvasChange({ allowOverlap: event.target.checked })}
            />
          </label>
          {canvas.allowOverlap ? (
            <p className="overlap-warning">
              叠放模式已开启。组件可以互相覆盖，文字和操作可能被其他组件挡住。
            </p>
          ) : null}
        </section>

        <section className="inspector-section">
          <div className="inspector-section-title inspector-section-title--split">
            <span><Box size={14} /><h3>当前组件</h3></span>
            <span className="muted-count">{items.length}</span>
          </div>
          <div className="item-list">
            {items.length === 0 ? (
              <div className="empty-state">暂无组件</div>
            ) : null}
            {items.map((item) => {
              const widget = widgetMap.get(item.widgetId);
              if (!widget) return null;
              const Icon = widget.icon;
              return (
                <div
                  className={`item-row ${selectedItemId === item.instanceId ? "is-selected" : ""}`}
                  key={item.instanceId}
                >
                  <button
                    className="item-select"
                    type="button"
                    onClick={() => onSelectItem(item.instanceId)}
                  >
                    <span className="item-icon"><Icon size={13} /></span>
                    <span>
                      <strong>{widget.name}</strong>
                      <small>{item.rect.w} × {item.rect.h} px</small>
                    </span>
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={item.visible ? `隐藏${widget.name}` : `显示${widget.name}`}
                    onClick={() => onUpdateItem(item.instanceId, { visible: !item.visible })}
                  >
                    {item.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={item.locked ? `解锁${widget.name}` : `锁定${widget.name}`}
                    onClick={() => onUpdateItem(item.instanceId, { locked: !item.locked })}
                  >
                    {item.locked ? <LockKeyhole size={13} /> : <UnlockKeyhole size={13} />}
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    aria-label={`复制${widget.name}`}
                    onClick={() => onDuplicateItem(item.instanceId)}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    className="icon-button icon-button--danger"
                    type="button"
                    aria-label={`删除${widget.name}`}
                    onClick={() => onRemoveItem(item.instanceId)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {selectedItem && WidgetSettings ? <section className="inspector-section"><div className="inspector-section-title"><SlidersHorizontal size={14}/><h3>组件设置</h3></div><WidgetSettings key={selectedItem.instanceId} surface={surface} props={selectedItem.props} onChange={props=>{onBeginTransaction();onUpdateItem(selectedItem.instanceId,{props});}}/></section> : null}

        {selectedItem && selectedWidget ? (
          <section className="inspector-section">
            <div className="inspector-section-title">
              {SelectedWidgetIcon ? <SelectedWidgetIcon size={14} /> : null}
              <h3>{selectedWidget.name}</h3>
            </div>
            <p className="inspector-help">
              组件使用固定像素尺寸。拖动画布中的组件移动，拖动右下角手柄改变尺寸。
            </p>
            <div className="number-grid">
              <NumberField
                label="X"
                value={selectedItem.rect.x}
                min={0}
                max={canvas.width - selectedItem.rect.w}
                unit="px"
                onChange={(x) => onUpdateRect(selectedItem.instanceId, { ...selectedItem.rect, x })}
              />
              <NumberField
                label="Y"
                value={selectedItem.rect.y}
                min={0}
                max={canvas.height - selectedItem.rect.h}
                unit="px"
                onChange={(y) => onUpdateRect(selectedItem.instanceId, { ...selectedItem.rect, y })}
              />
              <NumberField
                label="宽"
                value={selectedItem.rect.w}
                min={selectedWidget.surfaces[surface]?.minW ?? 1}
                max={Math.min(
                  selectedWidget.surfaces[surface]?.maxW ?? canvas.width,
                  canvas.width - selectedItem.rect.x
                )}
                unit="px"
                onChange={(w) => onUpdateRect(selectedItem.instanceId, { ...selectedItem.rect, w })}
              />
              <NumberField
                label="高"
                value={selectedItem.rect.h}
                min={selectedWidget.surfaces[surface]?.minH ?? 1}
                max={Math.min(
                  selectedWidget.surfaces[surface]?.maxH ?? canvas.height,
                  canvas.height - selectedItem.rect.y
                )}
                unit="px"
                onChange={(h) => onUpdateRect(selectedItem.instanceId, { ...selectedItem.rect, h })}
              />
            </div>
          </section>
        ) : null}

        {selectedItem && selectedWidget ? (
          <section className="inspector-section">
            <div className="inspector-section-title">
              <Type size={14} />
              <h3>文字样式</h3>
            </div>
            {activeTypographySlot ? (
              <>
                <p className="inspector-help">
                  每个文字节点独立保存。点击画布中的文字也可以直接定位到对应槽位。
                </p>
                <label className="type-selector">
                  <span>文字元素</span>
                  <select
                    value={activeTypographySlot.id}
                    onChange={(event) => onSelectTypographySlot(event.target.value)}
                  >
                    {typographySlots.map((slot) => (
                      <option key={slot.id} value={slot.id}>{slot.label}</option>
                    ))}
                  </select>
                </label>
                <div className="type-controls">
                  <label className="font-family-field">
                    <span>字体</span>
                    <input
                      type="text"
                      list={fontListId}
                      value={activeTypographyOverride.fontFamily ?? ""}
                      placeholder={activeTypographySlot.defaultFontFamily ?? "微软雅黑（默认）"}
                      onFocus={onBeginTransaction}
                      onChange={(event) =>
                        onUpdateTypography(selectedItem.instanceId, activeTypographySlot.id, {
                          fontFamily: event.target.value || undefined
                        })
                      }
                    />
                  </label>
                  <NumberField
                    label="字号"
                    value={activeTypographyOverride.fontSize ?? activeTypographySlot.defaultFontSize}
                    min={6}
                    max={72}
                    unit="px"
                    onBegin={onBeginTransaction}
                    onChange={(fontSize) =>
                      onUpdateTypography(selectedItem.instanceId, activeTypographySlot.id, {
                        fontSize
                      })
                    }
                  />
                  <label className="font-weight-field">
                    <span>字重</span>
                    <select
                      value={activeTypographyOverride.fontWeight ?? activeTypographySlot.defaultFontWeight}
                      onFocus={onBeginTransaction}
                      onChange={(event) =>
                        onUpdateTypography(selectedItem.instanceId, activeTypographySlot.id, {
                          fontWeight: Number(event.target.value)
                        })
                      }
                    >
                      {[300, 400, 500, 600, 700, 800, 900].map((weight) => (
                        <option key={weight} value={weight}>{weight}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div
                  className="type-preview"
                  style={{
                    fontFamily: fontFamilyWithFallback(activeTypographyOverride.fontFamily ?? activeTypographySlot.defaultFontFamily),
                    fontSize:
                      activeTypographyOverride.fontSize ??
                      activeTypographySlot.defaultFontSize,
                    fontWeight:
                      activeTypographyOverride.fontWeight ??
                      activeTypographySlot.defaultFontWeight
                  }}
                >
                  {activeTypographySlot.label} · Aa 123
                </div>
                <button
                  type="button"
                  className="type-reset-button"
                  onClick={() => {
                    onBeginTransaction();
                    onUpdateTypography(selectedItem.instanceId, activeTypographySlot.id, null);
                  }}
                >
                  <RotateCcw size={12} />
                  恢复默认文字样式
                </button>
                <datalist id={fontListId}>
                  <option value="Microsoft YaHei" />
                  <option value="Microsoft YaHei UI" />
                  <option value="Segoe UI" />
                  <option value="DengXian" />
                  <option value="SimHei" />
                  <option value="SimSun" />
                  <option value="KaiTi" />
                  <option value="FangSong" />
                  <option value="Cascadia Code" />
                </datalist>
              </>
            ) : (
              <div className="empty-state">此组件无文字设置。</div>
            )}
          </section>
        ) : null}

        <section className="inspector-section">
          <div className="inspector-section-title">
            <Plus size={14} />
            <h3>添加组件</h3>
          </div>
          <p className="inspector-help">
            每个组件有独立默认尺寸和最小尺寸，添加后仍可自由移动和缩放。
          </p>
          <div className="widget-palette">
            {availableWidgets.map((widget) => {
              const Icon = widget.icon;
              const spec = widget.surfaces[surface];
              return (
                <button
                  type="button"
                  className="palette-button"
                  key={widget.id}
                  onClick={() => onAddWidget(widget.id)}
                >
                  <span><Icon size={14} /></span>
                  <span>
                    <strong>{widget.name}</strong>
                    <small>{spec ? `${spec.defaultW} × ${spec.defaultH} px · ` : ""}{widget.description}</small>
                  </span>
                  <Plus size={13} />
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </aside>
  );
}
