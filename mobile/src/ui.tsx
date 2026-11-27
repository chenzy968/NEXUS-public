import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import { X, ChevronLeft } from "lucide-react";
export const NoticeContext = createContext<(text: string) => void>(
  () => undefined,
);
export function useAction() {
  const notice = useContext(NoticeContext);
  return async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      notice(error instanceof Error ? error.message : "操作失败，请重试。");
    }
  };
}
export function Sheet({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose(): void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    ref.current?.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"sheet" + (wide ? " wide" : "")}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="sheet-head">
        <h2 id={heading}>{title}</h2>
        <button className="icon" aria-label="关闭" onClick={onClose}>
          <X size={22} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-mark" />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Back({
  onClick,
  label = "返回",
}: {
  onClick(): void;
  label?: string;
}) {
  return (
    <button className="text-button" onClick={onClick}>
      <ChevronLeft size={18} />
      {label}
    </button>
  );
}
export function localDate(date: Date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}
export function localInput(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
