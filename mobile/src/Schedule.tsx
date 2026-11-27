import { canonical } from "../../src/shared/replica";
import { WeekTimetable, type OpenWeekCard } from "./WeekTimetable";
import { EventPreview } from "./EventPreview";
import { useMemo, useRef, useState } from "react";
import { mondayOf, shiftDate } from "../../src/shared/calendar";
import { Plus, Trash2 } from "lucide-react";
import {
  scheduleEventSchema,
  type ScheduleEvent,
} from "../../src/shared/domain";
import { mobileStore } from "./store";
import {
  Sheet,
  localDate,
  localInput,
  useAction,
} from "./ui";
const colors = [
  "#002FA7",
  "#5271CA",
  "#A65D8C",
  "#A0783D",
  "#468A78",
  "#8A6EB5",
];
export function Schedule() {
  const today = localDate(new Date());
  const [day, setDay] = useState(today),
    [pickedDay, setPickedDay] = useState<string | null>(null),
    [editing, setEditing] = useState(false),
    [preview, setPreview] = useState<{ id: string; anchor: HTMLButtonElement; tapY: number | null } | null>(null),
    [edit, setEdit] = useState<ScheduleEvent | null>(null),
    [allCourse, setAllCourse] = useState(false);
  const base = useRef<Record<string, string>>({});
  const openEdit = (event: ScheduleEvent) => {
    base.current = Object.fromEntries(
      mobileStore
        .snapshot()
        .records.filter((record) => record.kind === "event")
        .map((record) => [record.id, canonical(record.clock)]),
    );
    setAllCourse(false);
    setEdit(event);
  };
  const action = useAction();
  const records = mobileStore.snapshot().records;
  const all = useMemo(() => mobileStore.records<ScheduleEvent>("event"), [records]);
  const monday = mondayOf(day);
  const week = useMemo(() => Array.from({ length: 7 }, (_, index) => shiftDate(monday, index)), [monday]);
  const focusedDay = pickedDay && week.includes(pickedDay) ? pickedDay : week.includes(today) ? today : null;
  const previewEvent = preview && all.find((event) => event.id === preview.id);
  const openCard: OpenWeekCard = (event, anchor, tapY) => {
    if (editing) openEdit(event);
    else setPreview({ id: event.id, anchor, tapY });
  };
  const create = () => {
    const start = new Date((focusedDay ?? day) + "T09:00:00");
    setAllCourse(false);
    setEdit({
      id: crypto.randomUUID(),
      title: "",
      startAt: start.toISOString(),
      endAt: new Date(+start + 1800000).toISOString(),
      location: "",
      notes: "",
      tentative: false,
      source: "manual",
      autoDelete: true,
    });
  };
  return (
    <section className="page schedule-week">
      <div className="page-tools">
        <h1>日程</h1>
        <div className="inline week-actions">
          <button className="text-button" onClick={() => {
            setPickedDay(null);
            setDay(localDate(new Date()));
          }}>今天</button>
          <button type="button" className="week-edit-switch" role="switch" aria-label="编辑模式" aria-checked={editing}
            onClick={() => setEditing((current) => !current)}>
            编辑 <span className="week-edit-track" aria-hidden="true" />
          </button>
          <button className="icon solid" aria-label="添加日程" onClick={create}><Plus /></button>
        </div>
      </div>
      <WeekTimetable days={week} today={today} selected={focusedDay} events={all} onCard={openCard}
        onDay={(date) => {
          setPickedDay(date);
          setDay(date);
        }}
        onWeek={(step) => {
          setPickedDay(null);
          setDay((date) => shiftDate(date, step * 7));
        }} />
      {preview && previewEvent && (
        <EventPreview event={previewEvent} anchor={preview.anchor} tapY={preview.tapY} onClose={() => setPreview(null)} />
      )}
      {edit && (
        <Sheet
          title={
            all.some((event) => event.id === edit.id) ? "编辑安排" : "新建日程"
          }
          onClose={() => setEdit(null)}
        >
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              void action(async () => {
                const parsed = scheduleEventSchema.parse(edit);
                if (Date.parse(parsed.endAt) <= Date.parse(parsed.startAt))
                  throw Error("结束时间应晚于开始时间。");
                const related =
                  allCourse && parsed.timetableCourseId
                    ? all
                        .filter(
                          (value) =>
                            value.timetableCourseId ===
                              parsed.timetableCourseId &&
                            value.id !== parsed.id,
                        )
                        .map((occurrence) => ({
                          ...occurrence,
                          title: parsed.title,
                          location: parsed.location,
                          color: parsed.color,
                          colorOpacity: parsed.colorOpacity,
                          lightCourse: parsed.lightCourse,
                        }))
                    : [];
                await mobileStore.saveEvents(
                  [...related, parsed],
                  base.current,
                );
                setEdit(null);
              });
            }}
          >
            <label>
              名称
              <input
                autoFocus
                value={edit.title}
                maxLength={160}
                required
                onChange={(event) =>
                  setEdit({ ...edit, title: event.target.value })
                }
              />
            </label>
            <div className="form-pair">
              <label>
                开始
                <input
                  type="datetime-local"
                  required
                  value={localInput(edit.startAt)}
                  onChange={(event) => {
                    if (event.target.value)
                      setEdit({
                        ...edit,
                        startAt: new Date(event.target.value).toISOString(),
                      });
                  }}
                />
              </label>
              <label>
                结束
                <input
                  type="datetime-local"
                  required
                  value={localInput(edit.endAt)}
                  onChange={(event) => {
                    if (event.target.value)
                      setEdit({
                        ...edit,
                        endAt: new Date(event.target.value).toISOString(),
                      });
                  }}
                />
              </label>
            </div>
            <label>
              地点
              <input
                value={edit.location}
                maxLength={160}
                onChange={(event) =>
                  setEdit({ ...edit, location: event.target.value })
                }
              />
            </label>
            <div className="form-pair">
              <label>
                标记
                <select
                  value={edit.annotation || "normal"}
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      annotation: event.target
                        .value as ScheduleEvent["annotation"],
                    })
                  }
                >
                  <option value="normal">普通</option>
                  <option value="focus">划重点</option>
                  <option value="exam">考试</option>
                </select>
              </label>
              <label>
                层级
                <select
                  value={edit.layer || "base"}
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      layer: event.target.value as "base" | "overlay",
                      parentEventId: undefined,
                    })
                  }
                >
                  <option value="base">基础安排</option>
                  <option value="overlay">叠加安排</option>
                </select>
              </label>
            </div>
            <label>
              本次备注
              <input
                value={edit.annotationNote || ""}
                maxLength={1000}
                onChange={(event) =>
                  setEdit({ ...edit, annotationNote: event.target.value })
                }
              />
            </label>
            <label>
              备注
              <textarea
                rows={3}
                value={edit.notes}
                maxLength={4000}
                onChange={(event) =>
                  setEdit({ ...edit, notes: event.target.value })
                }
              />
            </label>
            <div className="color-row">
              {colors.map((color) => (
                <button
                  type="button"
                  className={edit.color === color ? "picked" : ""}
                  key={color}
                  aria-label={"颜色 " + color}
                  style={{ background: color }}
                  onClick={() => setEdit({ ...edit, color })}
                />
              ))}
              <input
                aria-label="自定义颜色"
                type="color"
                value={edit.color || colors[0]}
                onChange={(event) =>
                  setEdit({ ...edit, color: event.target.value })
                }
              />
            </div>
            <label className="range-label">
              颜色浓度 <span>{edit.colorOpacity ?? 20}%</span>
              <input
                aria-label="颜色浓度"
                type="range"
                min={0}
                max={100}
                value={edit.colorOpacity ?? 20}
                onChange={(event) =>
                  setEdit({ ...edit, colorOpacity: Number(event.target.value) })
                }
              />
            </label>
            {edit.timetableCourseId ? (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!edit.lightCourse}
                    onChange={(event) =>
                      setEdit({ ...edit, lightCourse: event.target.checked })
                    }
                  />
                  轻松课
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={allCourse}
                    onChange={(event) => setAllCourse(event.target.checked)}
                  />
                  将名称、地点和颜色应用到同一门课
                </label>
              </>
            ) : (
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!edit.autoDelete}
                  onChange={(event) =>
                    setEdit({ ...edit, autoDelete: event.target.checked })
                  }
                />
                结束后自动删除
              </label>
            )}
            <div className="form-actions">
              {all.some((event) => event.id === edit.id) && (
                <button
                  type="button"
                  className="danger icon"
                  aria-label="删除日程"
                  onClick={() => {
                    if (confirm("删除这一次安排？"))
                      void action(async () => {
                        await mobileStore.put(
                          "event",
                          edit.id,
                          null,
                          true,
                          base.current[edit.id],
                        );
                        setEdit(null);
                      });
                  }}
                >
                  <Trash2 size={20} />
                </button>
              )}
              <button type="submit" className="primary">
                保存
              </button>
            </div>
          </form>
        </Sheet>
      )}
    </section>
  );
}
