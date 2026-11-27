import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { GripHorizontal, LockKeyhole } from "lucide-react";
import {
  clamp,
  rectsOverlap,
  type GridRect,
  type LayoutItem,
  type LayoutTarget,
  type SurfaceId,
  type SurfaceLayout
} from "../../../shared/layout";
import type { WidgetDefinition } from "../../plugin-api";
import { widgetById } from "../registry";
import { useFocus } from "../../lib/FocusContext";
import { FocusCompact } from "../focus/FocusParts";
import { islandAppearance } from "../../../shared/island-appearance";
import "./island.css";

interface IslandSurfaceProps {
  surface: SurfaceId;
  overlayTarget?: LayoutTarget;
  layout: SurfaceLayout;
  editMode: boolean;
  showGrid: boolean;
  selectedItemId: string | null;
  onSelectItem: (instanceId: string | null) => void;
  onSelectTypography?: (instanceId: string, slotId: string) => void;
  onChangeRect: (instanceId: string, rect: GridRect) => void;
  onBeginTransaction: () => void;
  onCompactActivate?: () => void;
  suppressFocus?: boolean;
  interactionScale?: number;
  widgetMap?: ReadonlyMap<string, WidgetDefinition>;
}

interface DragState {
  instanceId: string;
  mode: "move" | "resize";
  startClientX: number;
  startClientY: number;
  startRect: GridRect;
  lastRect: GridRect;
  started: boolean;
  widget: WidgetDefinition;
}

export function IslandSurface({
  surface,
  overlayTarget,
  layout,
  editMode,
  showGrid,
  selectedItemId,
  onSelectItem,
  onSelectTypography,
  onChangeRect,
  onBeginTransaction,
  onCompactActivate,
  suppressFocus = false,
  interactionScale = 1,
  widgetMap = widgetById
}: IslandSurfaceProps) {
  const dragRef = useRef<DragState | null>(null);
  const { snapshot: focusSnapshot } = useFocus();
  const focusVisible = !suppressFocus && !editMode && surface === "compact" && !!focusSnapshot?.session;
  const cleanupRef = useRef<(() => void) | null>(null);
  const { canvas } = layout;
  const snap = Math.max(1, canvas.gridSize);

  useEffect(() => {
    return () => cleanupRef.current?.();
  }, []);

  function startPointerInteraction(
    event: ReactPointerEvent,
    item: LayoutItem,
    widget: WidgetDefinition,
    mode: "move" | "resize"
  ) {
    onSelectItem(item.instanceId);
    if (!editMode || item.locked) return;
    if (
      mode === "move" &&
      (event.target as HTMLElement).closest("button, input, textarea, a, select")
    ) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    cleanupRef.current?.();
    dragRef.current = {
      instanceId: item.instanceId,
      mode,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRect: { ...item.rect },
      lastRect: { ...item.rect },
      started: false,
      widget
    };

    let frame = 0;
    let pending: PointerEvent | null = null;
    const applyMove = (pointerEvent: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const snapDelta = (value: number) => Math.round(value / snap) * snap;
      const deltaX = snapDelta((pointerEvent.clientX - drag.startClientX)/interactionScale);
      const deltaY = snapDelta((pointerEvent.clientY - drag.startClientY)/interactionScale);
      const spec = drag.widget.surfaces[surface];
      if (!spec) return;

      let nextRect: GridRect;
      if (drag.mode === "move") {
        nextRect = {
          ...drag.startRect,
          x: clamp(drag.startRect.x + deltaX, 0, canvas.width - drag.startRect.w),
          y: clamp(drag.startRect.y + deltaY, 0, canvas.height - drag.startRect.h)
        };
      } else {
        const minimumWidth = Math.min(spec.minW, canvas.width - drag.startRect.x);
        const minimumHeight = Math.min(spec.minH, canvas.height - drag.startRect.y);
        const maximumWidth = Math.min(
          spec.maxW ?? canvas.width,
          canvas.width - drag.startRect.x
        );
        const maximumHeight = Math.min(
          spec.maxH ?? canvas.height,
          canvas.height - drag.startRect.y
        );
        nextRect = {
          ...drag.startRect,
          w: clamp(
            drag.startRect.w + deltaX,
            minimumWidth,
            maximumWidth
          ),
          h: clamp(
            drag.startRect.h + deltaY,
            minimumHeight,
            maximumHeight
          )
        };
      }

      if (
        nextRect.x === drag.lastRect.x &&
        nextRect.y === drag.lastRect.y &&
        nextRect.w === drag.lastRect.w &&
        nextRect.h === drag.lastRect.h
      ) {
        return;
      }

      if (
        !canvas.allowOverlap &&
        layout.items.some(
          (candidate) =>
            candidate.instanceId !== drag.instanceId &&
            rectsOverlap(nextRect, candidate.rect)
        )
      ) {
        return;
      }

      if (!drag.started) {
        drag.started = true;
        onBeginTransaction();
      }
      drag.lastRect = nextRect;
      onChangeRect(drag.instanceId, nextRect);
    };

    const onMove = (pointerEvent: PointerEvent) => {
      pending = pointerEvent;
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (pending) applyMove(pending);
        pending = null;
      });
    };

    const finish = () => {
      window.cancelAnimationFrame(frame);
      if (pending) applyMove(pending);
      pending = null;
      dragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      cleanupRef.current = null;
    };

    cleanupRef.current = finish;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish, { once: true });
    window.addEventListener("pointercancel", finish, { once: true });
  }

  const appearance = islandAppearance(canvas);
  const style = {
    width: canvas.width,
    height: canvas.height,
    borderRadius: canvas.radius,
    "--island-opacity": canvas.opacity,
    "--island-rgb": appearance.rgb,
    "--island-ink": appearance.ink,
    "--island-blur": `${canvas.blur}px`,
    "--island-radius": `${canvas.radius}px`,
    "--grid-size": `${canvas.gridSize}px`
  } as CSSProperties;

  return (
    <div
      className={`island-surface island-surface--${surface} ${canvas.height <= 44 ? "is-slim" : ""} ${appearance.dark ? "is-dark" : ""} ${editMode ? "is-editing" : ""}`}
      style={style}
      data-surface={surface}
      data-material={appearance.mode}
      aria-label={surface === "compact" ? "NEXUS 收起态灵动岛" : "NEXUS 展开面板"}
      onClick={() => {
        if (!editMode && surface === "compact") onCompactActivate?.();
      }}
    >
      {editMode && showGrid ? <div className="island-edit-grid" aria-hidden="true" /> : null}

      {focusVisible ? <FocusCompact /> : <div
        key={surface}
        className={`island-grid island-grid--${surface}`}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onSelectItem(null);
        }}
      >
        {layout.items.map((item) => {
          const widget = widgetMap.get(item.widgetId);
          if (!widget) return null;
          if (!item.visible && !editMode) return null;
          const Widget = widget.render;
          const selected = selectedItemId === item.instanceId;
          const hidden = !item.visible;
          return (
            <div
              key={item.instanceId}
              className={[
                "layout-item",
                `layout-item--${surface}`,
                selected ? "is-selected" : "",
                item.locked ? "is-locked" : "",
                hidden ? "is-hidden" : ""
              ].join(" ")}
              data-widget={item.widgetId}
              style={{
                left: 0,
                top: 0,
                transform: `translate3d(${item.rect.x}px, ${item.rect.y}px, 0)`,
                width: item.rect.w,
                height: item.rect.h,
                zIndex: item.zIndex
              }}
              onPointerDown={(event) => startPointerInteraction(event, item, widget, "move")}
              onClick={(event) => {
                if (editMode) {
                  event.stopPropagation();
                  const slotId = (event.target as HTMLElement)
                    .closest<HTMLElement>("[data-type-slot]")
                    ?.dataset.typeSlot;
                  if (slotId && onSelectTypography) {
                    onSelectTypography(item.instanceId, slotId);
                  } else {
                    onSelectItem(item.instanceId);
                  }
                }
              }}
            >
              <Widget
                surface={surface}
                editing={editMode}
                overlayTarget={overlayTarget}
                props={item.props}
                typography={item.typography}
              />
              {editMode ? (
                <>
                  <span className="item-drag-mark" aria-hidden="true">
                    {item.locked ? <LockKeyhole size={11} /> : <GripHorizontal size={11} />}
                  </span>
                  {!item.locked ? (
                    <button
                      className="item-resize-handle"
                      type="button"
                      aria-label={`调整${widget.name}大小`}
                      onPointerDown={(event) =>
                        startPointerInteraction(event, item, widget, "resize")
                      }
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
      </div>}
    </div>
  );
}
