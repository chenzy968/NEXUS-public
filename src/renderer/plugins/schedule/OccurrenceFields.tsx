import type { ScheduleEvent } from "../../../shared/domain";
export function OccurrenceFields({
  annotation,
  note,
  onChange,
}: {
  annotation: ScheduleEvent["annotation"];
  note: string;
  onChange(annotation: ScheduleEvent["annotation"], note: string): void;
}) {
  return (
    <div className="occurrence-fields">
      <label className="course-editor-field">
        <span>本次标记</span>
        <select
          aria-label="本次标记"
          value={annotation ?? "normal"}
          onChange={(event) =>
            onChange(event.target.value as ScheduleEvent["annotation"], note)
          }
        >
          <option value="normal">无</option>
          <option value="focus">划重点</option>
          <option value="exam">考试</option>
        </select>
      </label>
      <label className="course-editor-field">
        <span>本次备注</span>
        <input
          maxLength={1000}
          value={note}
          onChange={(event) => onChange(annotation, event.target.value)}
          placeholder="只用于这一天"
        />
      </label>
    </div>
  );
}
