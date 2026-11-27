export type AssistantActivity = "idle" | "received" | "working" | "complete";

export function AssistantRing({ activity, smiling }: { activity: AssistantActivity; smiling: boolean }) {
  return (
    <svg className="assistant-ring" data-activity={activity} data-smiling={smiling || undefined} viewBox="0 0 64 64" aria-hidden="true">
      <g className="assistant-ring-motion">
        <g className="assistant-ring-aim"><circle
          className="assistant-ring-body"
          cx="32" cy="32" r="25" pathLength="360"
          transform="rotate(-24 32 32)" fill="none" strokeWidth="10.5" strokeDasharray="314 46"
        /></g>
        <g className="assistant-ring-face" fill="none" stroke="#202020" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round">
          <g className="assistant-ring-eyes">
            <path className="assistant-ring-eye-left" />
            <path className="assistant-ring-eye-right" />
          </g>
          <path className="assistant-ring-mouth" />
        </g>
      </g>
    </svg>
  );
}
