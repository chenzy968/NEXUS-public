import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowLeft, ArrowRight, Check, LoaderCircle } from "lucide-react";
import {
  adjacentProfileStep,
  currentProfileStep,
  profileStepProgress,
  profileSteps,
} from "../../../shared/profile-flow";
import {
  buildProfileNotes,
  emptyProfileDraft,
  MINI_CHOICES,
  scoreMini,
  type ProfileDraft,
  type ProfilePublishResult,
  type ProfileQuestionnaireState,
} from "../../../shared/profile-questionnaire";
import "./profile-questionnaire.css";

export function ProfileQuestionnaire({
  onClose,
  onSaved,
  companionSlot,
}: {
  onClose(): void;
  onSaved(result: ProfilePublishResult): Promise<void>;
  companionSlot?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    page = useRef<HTMLDivElement>(null),
    lastStored = useRef(""),
    timer = useRef<number | undefined>(undefined),
    motion = useRef<Animation | null>(null),
    moving = useRef(false),
    direction = useRef<1 | -1>(1),
    alive = useRef(true);
  const [state, setState] = useState<ProfileQuestionnaireState | null>(null),
    [draft, setDraft] = useState<ProfileDraft>(emptyProfileDraft),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [closing, setClosing] = useState(false),
    [transitioning, setTransitioning] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState("");
  const step = currentProfileStep(draft),
    progress = profileStepProgress(step);
  const previews = useMemo(() => buildProfileNotes(draft), [draft]),
    selected = previews.filter((note) =>
      draft.includeGroups.includes(note.group),
    );
  useEffect(() => {
    const node = dialog.current!;
    alive.current = true;
    node.showModal();
    return () => {
      alive.current = false;
      motion.current?.cancel();
      node.close();
      window.clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    let active = true;
    void window.nexus?.profileQuestionnaire
      .load()
      .then((value) => {
        if (!active) return;
        lastStored.current = JSON.stringify(value.draft);
        setState(value);
        setDraft({
          ...value.draft,
          cursor: currentProfileStep(value.draft).id,
        });
        setLoading(false);
      })
      .catch((cause) => {
        if (active) {
          setError(String(cause));
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!state || loading || saving || closing) return;
    const snapshot = JSON.stringify(draft);
    if (snapshot === lastStored.current) return;
    timer.current = window.setTimeout(() => {
      void window
        .nexus!.profileQuestionnaire.saveDraft({
          sourceKey: state.sourceKey,
          draft,
        })
        .then(() => {
          lastStored.current = snapshot;
          if (alive.current) setStatus("草稿已保存");
        })
        .catch((cause) => {
          if (alive.current) setError(String(cause));
        });
    }, 450);
    return () => window.clearTimeout(timer.current);
  }, [draft, state, loading, saving, closing]);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element || loading) return;
    motion.current?.cancel();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      motion.current = element.animate(
        [
          { opacity: 0, transform: `translateX(${direction.current * 32}px)` },
          { opacity: 1, transform: "translateX(0)" },
        ],
        { duration: 380, easing: "cubic-bezier(.22,1,.36,1)" },
      );
    }
    const field = element.querySelector<HTMLTextAreaElement>("textarea");
    field?.focus({ preventScroll: true });
    element.scrollTop = 0;
    return () => motion.current?.cancel();
  }, [step.id, loading]);
  async function move(next: ProfileDraft, id: string, dir: 1 | -1 = 1) {
    if (moving.current || saving || closing || !state) return;
    moving.current = true;
    setTransitioning(true);
    direction.current = dir;
    setStatus("");
    const element = page.current;
    if (element && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const start = getComputedStyle(element);
      const first = { opacity: start.opacity, transform: start.transform };
      motion.current?.cancel();
      const exit = element.animate(
        [first, { opacity: 0, transform: `translateX(${-dir * 24}px)` }],
        { duration: 130, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" },
      );
      motion.current = exit;
      await exit.finished.catch(() => undefined);
    }
    if (alive.current) {
      setDraft({ ...next, cursor: id });
      setTransitioning(false);
    }
    moving.current = false;
  }
  function advance(next = draft) {
    void move(next, adjacentProfileStep(next, step.id, 1));
  }
  function chooseMode(mode: ProfileDraft["personalityMode"]) {
    const next = { ...draft, personalityMode: mode };
    void move(next, adjacentProfileStep(next, "personality-mode", 1));
  }
  function skip() {
    if (step.kind === "question") {
      const answers = { ...draft.answers };
      delete answers[step.question.id];
      advance({ ...draft, answers });
    } else if (step.kind === "mini") {
      const miniAnswers = { ...draft.miniAnswers };
      delete miniAnswers[step.item.id];
      advance({ ...draft, miniAnswers });
    } else if (step.kind === "self" || step.kind === "mode") chooseMode("skip");
  }
  async function close() {
    if (saving || closing) return;
    setClosing(true);
    motion.current?.cancel();
    window.clearTimeout(timer.current);
    try {
      if (state && JSON.stringify(draft) !== lastStored.current)
        await window.nexus!.profileQuestionnaire.saveDraft({
          sourceKey: state.sourceKey,
          draft,
        });
    } catch {
      /* Leaving the optional flow is always allowed. */
    } finally {
      if (alive.current) onClose();
    }
  }
  async function publish() {
    if (!state || saving || !selected.length) return;
    setSaving(true);
    setError("");
    window.clearTimeout(timer.current);
    try {
      const result = await window.nexus!.profileQuestionnaire.publish({
        sourceKey: state.sourceKey,
        draft,
        groups: selected.map((note) => note.group),
      });
      lastStored.current = JSON.stringify(draft);
      await onSaved(result);
      if (alive.current) onClose();
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : "保存失败，请重试。");
    } finally {
      if (alive.current) setSaving(false);
    }
  }
  const title =
    step.kind === "question"
      ? step.question.label
      : step.kind === "mode"
        ? "性格信息，想怎样填写？"
        : step.kind === "self"
          ? "你已有的人格结果是？"
          : step.kind === "mini"
            ? step.item.text
            : "要记住哪些内容？";
  const blocked = saving || closing || transitioning;
  return (
    <dialog
      ref={dialog}
      className="profile-wizard"
      aria-label="了解我"
      onCancel={(event) => {
        event.preventDefault();
        void close();
      }}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          !event.shiftKey &&
          !event.nativeEvent.isComposing &&
          (event.target as HTMLElement).tagName === "TEXTAREA"
        ) {
          event.preventDefault();
          advance();
        }
      }}
    >
      <header className="profile-wizard-header">
        <span className="profile-wizard-brand">NEXUS</span>
        <button
          type="button"
          className="profile-wizard-leave"
          disabled={saving || closing}
          onClick={() => void close()}
        >
          稍后再说
        </button>
      </header>
      <div
        className="profile-wizard-progress"
        role="progressbar"
        aria-label="了解我进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress.value)}
      >
        <span style={{ transform: `scaleX(${progress.value / 100})` }} />
      </div>
      <div className="profile-wizard-layout">
        <div
          className="profile-wizard-page"
          ref={page}
          key={step.id}
          data-step-id={step.id}
        >
          {loading ? (
            <div className="profile-wizard-loading">
              <LoaderCircle size={18} className="is-spinning" />
              正在载入
            </div>
          ) : (
            <>
              <span className="profile-wizard-stage">{progress.label}</span>
              <h1>{title}</h1>
              {!state ? (
                <p className="form-error" role="alert">
                  {error || "无法载入草稿，请稍后重试。"}
                </p>
              ) : (
                <fieldset disabled={blocked}>
                  {step.kind === "question" ? (
                    <textarea
                      className="profile-wizard-answer"
                      aria-label={step.question.label}
                      placeholder={step.question.placeholder}
                      rows={3}
                      maxLength={1200}
                      value={draft.answers[step.question.id] ?? ""}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          answers: {
                            ...draft.answers,
                            [step.question.id]: event.target.value,
                          },
                        })
                      }
                    />
                  ) : null}
                  {step.kind === "mode" ? (
                    <div
                      className="profile-wizard-modes"
                      role="group"
                      aria-label="性格填写方式"
                    >
                      {(
                        [
                          {
                            id: "self",
                            label: "填写已有结果",
                            detail: "MBTI、九型或其他结果",
                          },
                          {
                            id: "mini",
                            label: "做 20 题自评",
                            detail: "Mini-IPIP，可逐题跳过",
                          },
                          { id: "skip", label: "先跳过", detail: "以后再补充" },
                        ] as const
                      ).map((mode) => (
                        <button
                          type="button"
                          key={mode.id}
                          onClick={() => chooseMode(mode.id)}
                        >
                          <span>
                            {mode.label}
                            <small>{mode.detail}</small>
                          </span>
                          {draft.personalityMode === mode.id ? (
                            <Check size={16} />
                          ) : (
                            <ArrowRight size={16} />
                          )}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {step.kind === "self" ? (
                    <>
                      <textarea
                        className="profile-wizard-answer"
                        aria-label="你已有的人格结果"
                        placeholder="如 INTJ、ENFP-T、九型 5w4，也可以补充自己的看法"
                        rows={3}
                        maxLength={500}
                        value={draft.personalityText}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            personalityText: event.target.value,
                          })
                        }
                      />
                      <p className="profile-wizard-hint">
                        按你的原话保存，跳过测评。
                      </p>
                    </>
                  ) : null}
                  {step.kind === "mini" ? (
                    <>
                      <div
                        className="profile-wizard-ratings"
                        role="group"
                        aria-label="选择符合程度"
                      >
                        {MINI_CHOICES.map((label, index) => (
                          <button
                            type="button"
                            key={label}
                            aria-pressed={
                              draft.miniAnswers[step.item.id] === index + 1
                            }
                            onClick={() =>
                              advance({
                                ...draft,
                                miniAnswers: {
                                  ...draft.miniAnswers,
                                  [step.item.id]: index + 1,
                                },
                              })
                            }
                          >
                            <b>{index + 1}</b>
                            <span>{label}</span>
                          </button>
                        ))}
                      </div>
                      <p className="profile-wizard-hint">
                        按平时的自己作答，选中后进入下一题。
                      </p>
                    </>
                  ) : null}
                  {step.kind === "review" ? (
                    <>
                      <p
                        className="profile-wizard-hint"
                        title={state.source.directory}
                      >
                        保存到 NEXUS AI 知识库 · 作为理解你的依据
                        ，之后可以修改。
                      </p>
                      {!previews.length ? (
                        <p className="profile-wizard-empty">
                          还没有填写内容，也可以直接开始使用。
                        </p>
                      ) : (
                        <div className="profile-wizard-previews">
                          {previews.map((note) => (
                            <section key={note.group}>
                              <label>
                                <input
                                  type="checkbox"
                                  aria-label={`保存${note.title}`}
                                  checked={draft.includeGroups.includes(
                                    note.group,
                                  )}
                                  onChange={(event) =>
                                    setDraft({
                                      ...draft,
                                      includeGroups: event.target.checked
                                        ? [...draft.includeGroups, note.group]
                                        : draft.includeGroups.filter(
                                            (group) => group !== note.group,
                                          ),
                                    })
                                  }
                                />
                                <strong>{note.title}</strong>
                                <small>
                                  {note.group === "mini"
                                    ? "问卷自评"
                                    : "用户自述"}
                                </small>
                              </label>
                              <details>
                                <summary>查看内容</summary>
                                <pre>{note.content}</pre>
                              </details>
                            </section>
                          ))}
                        </div>
                      )}
                      {draft.personalityMode === "mini" &&
                      Object.keys(draft.miniAnswers).length ? (
                        <div className="profile-wizard-scores">
                          {scoreMini(draft.miniAnswers).map((factor) => (
                            <span key={factor.id}>
                              {factor.label}
                              <b>
                                {factor.score === null
                                  ? "未计分"
                                  : `${factor.score}/20`}
                              </b>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </fieldset>
              )}
              {state && error ? (
                <p className="form-error" role="alert">
                  {error}
                </p>
              ) : null}
            </>
          )}
        </div>
        <aside
          className="profile-companion-space"
          aria-hidden={!companionSlot || undefined}
        >
          {companionSlot}
        </aside>
      </div>
      <footer className="profile-wizard-footer">
        <div>
          <button
            type="button"
            className="profile-wizard-back"
            disabled={
              blocked ||
              loading ||
              !state ||
              step.id === profileSteps(draft)[0].id
            }
            onClick={() =>
              void move(draft, adjacentProfileStep(draft, step.id, -1), -1)
            }
          >
            <ArrowLeft size={16} />
            上一步
          </button>
          <span className="profile-wizard-draft" role="status">
            {status}
          </span>
        </div>
        <div className="profile-wizard-actions">
          {!loading && state && step.kind !== "review" ? (
            <button
              type="button"
              className="profile-wizard-skip"
              disabled={blocked}
              onClick={skip}
            >
              跳过此题
            </button>
          ) : null}
          {step.kind === "review" ? (
            <button
              type="button"
              className="plugin-primary-button"
              disabled={blocked || loading || !state}
              onClick={() => (selected.length ? void publish() : void close())}
            >
              {saving ? (
                <LoaderCircle size={15} className="is-spinning" />
              ) : null}
              {selected.length ? "保存到知识库" : "开始使用"}
            </button>
          ) : step.kind !== "mode" ? (
            <button
              type="button"
              className="plugin-primary-button"
              disabled={blocked || loading || !state}
              onClick={() => advance()}
            >
              继续
              <ArrowRight size={15} />
            </button>
          ) : null}
        </div>
      </footer>
      {!loading && step.kind === "mini" ? (
        <details className="profile-wizard-source">
          <summary>题目来源</summary>
          <p>
            Mini-IPIP · Donnellan 等，2006。IPIP 公有领域题目，NEXUS
            自译版，未经中文效度验证。完整维度原始分为
            4–20；缺答不补分，不提供百分位或 MBTI 换算。
          </p>
          <button
            type="button"
            onClick={() => void window.nexus?.help.open("ipip")}
          >
            查看官方题目
          </button>
        </details>
      ) : null}
    </dialog>
  );
}
