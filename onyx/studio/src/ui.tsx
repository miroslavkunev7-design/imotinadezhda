import { Component, ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { errorText } from "./api";
import { Tone } from "./format";
import { Icon } from "./icons";

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2" role={label ? "status" : undefined}>
      <span
        aria-hidden="true"
        className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
      {label ? <span>{label}</span> : null}
    </span>
  );
}

export function ErrorNote({
  message,
  onClose,
  onRetry,
  className = "",
}: {
  message: string;
  onClose?: () => void;
  onRetry?: () => void;
  className?: string;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={`flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-950/60 py-1 pl-3 pr-1 text-sm text-rose-200 ${className}`}
    >
      <p className="prose-text min-w-0 flex-1 py-2">{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="btn-quiet text-rose-100">
          Опитай пак
        </button>
      ) : null}
      {onClose ? (
        <button type="button" onClick={onClose} className="btn-icon text-rose-100" aria-label="Скрий съобщението">
          <Icon name="close" className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

/** Something that cannot be drawn is replaced alone; without this one bad row would leave a black page. */
export class Guard extends Component<{ children: ReactNode; fallback?: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  render() {
    if (!this.state.broken) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="grid h-full place-items-center p-4">
        <div role="alert" className="max-w-sm space-y-3 text-center">
          <p className="font-medium">Този екран не можа да се покаже.</p>
          <p className="hint">Данните ти са запазени на сървъра.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => this.setState({ broken: false })} className="btn-soft">
              Опитай пак
            </button>
            <button type="button" onClick={() => window.location.reload()} className="btn-primary">
              Презареди
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/15 px-4 py-8 text-center">
      <p className="font-medium text-slate-200">{title}</p>
      {children ? <div className="hint mx-auto mt-1 max-w-md">{children}</div> : null}
    </div>
  );
}

export function Loading({ label = "Зареждане…" }: { label?: string }) {
  return (
    <div className="hint py-6 text-center">
      <Spinner label={label} />
    </div>
  );
}

const TONES: Record<Tone, string> = {
  good: "bg-emerald-400/15 text-emerald-300",
  warn: "bg-amber-400/15 text-amber-200",
  bad: "bg-rose-400/15 text-rose-300",
  calm: "bg-onyx-accent/15 text-[#b4c4ff]",
};

export function Tag({ tone = "calm", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`tag ${TONES[tone]}`}>{children}</span>;
}

export function PanelHead({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint ? <p className="hint mt-0.5">{hint}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-4xl space-y-4">{children}</div>;
}

export function Labeled({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-200">
        {label}
      </label>
      {children(id)}
      {hint ? <p className="hint mt-1">{hint}</p> : null}
    </div>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{label}</span>
        {hint ? <span className="block text-xs text-slate-400">{hint}</span> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className="relative h-7 w-12 shrink-0 rounded-full bg-onyx-950 ring-1 ring-white/20 transition-colors after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-slate-400 after:transition-transform peer-checked:bg-onyx-accent peer-checked:after:translate-x-5 peer-checked:after:bg-onyx-950 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-onyx-accent peer-disabled:opacity-50"
      />
    </label>
  );
}

export function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: Array<{ id: T; label: string; hint: string }>;
  onChange: (next: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-slate-200">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.id}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-onyx-800 p-3 has-[:checked]:border-onyx-accent has-[:checked]:bg-onyx-accent/10"
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-onyx-accent"
            />
            <span>
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="block text-xs text-slate-400">{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Native dialog: the browser keeps focus inside, closes on Escape and gives focus back afterwards. */
export function Modal({
  title,
  onClose,
  children,
  variant = "box",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  variant?: "box" | "full" | "drawer" | "sheet";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // The browser gives the focus to the first button; a form with a single field starts in the field.
    dialog?.querySelector<HTMLElement>("[data-focus]")?.focus();
    return () => dialog?.close();
  }, []);
  // The margins are forced: a parent with space-y would otherwise push the dialog out of the centre.
  const shape = {
    box: "!m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-white/10",
    full: "app-height !m-0 w-full max-w-none max-h-none overflow-hidden md:!m-auto md:h-[calc(100dvh-3rem)] md:w-[calc(100vw-3rem)] md:max-w-6xl md:rounded-2xl md:border md:border-white/10",
    drawer: "app-height !m-0 w-[86vw] max-w-xs max-h-none overflow-hidden border-r border-white/10",
    sheet:
      "!m-0 !mt-auto h-[88vh] h-[88dvh] w-full max-w-none max-h-none overflow-hidden rounded-t-2xl border-t border-white/15 md:!m-auto md:h-[min(44rem,calc(100dvh-2rem))] md:max-w-lg md:rounded-2xl md:border",
  }[variant];
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClose={(event) => {
        // Chrome may close a dialog on a second Escape without asking first.
        if (event.target === ref.current && !ref.current.open) onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = variant !== "box" && event.target === ref.current;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === ref.current) onClose();
      }}
      className={`bg-onyx-900 p-0 text-slate-100 ${shape}`}
    >
      {variant === "box" ? (
        <div className="p-4 md:p-5">
          <div className="mb-3 flex items-start justify-between gap-2">
            <h2 id={titleId} className="prose-text min-w-0 pt-2 text-lg font-semibold">
              {title}
            </h2>
            <button type="button" onClick={onClose} className="btn-icon text-slate-300 hover:bg-white/5" aria-label="Затвори прозореца">
              <Icon name="close" />
            </button>
          </div>
          {children}
        </div>
      ) : (
        <>
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
          {children}
        </>
      )}
    </dialog>
  );
}

export function Confirm({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  children,
  extra,
}: {
  title: string;
  confirmLabel: string;
  onConfirm: () => Promise<unknown> | void;
  onClose: () => void;
  children?: ReactNode;
  extra?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4 text-sm text-slate-300">
        {children}
        <ErrorNote message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          {extra}
          <button type="button" onClick={onClose} className="btn-soft">
            Откажи
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await onConfirm();
              } catch (err) {
                if (alive.current) setError(errorText(err));
              } finally {
                if (alive.current) setBusy(false);
              }
            }}
            className="btn-danger"
          >
            {busy ? <Spinner /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** For things that must exist only once in the page, not be hidden by CSS. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** Loads on mount and whenever `load` changes; a late answer to an older question is ignored. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setLoading(true);
    setError("");
    try {
      const next = await load();
      if (mine === turn.current) setData(() => next);
    } catch (err) {
      if (mine === turn.current) setError(errorText(err));
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, [load]);
  useEffect(() => {
    void reload();
    return () => {
      turn.current += 1;
    };
  }, [reload]);
  return { data, setData, error, setError, loading, reload };
}

/** Runs one action at a time and keeps its error next to the button that caused it. */
export function useAction() {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await work();
      return true;
    } catch (err) {
      if (alive.current) setError(errorText(err));
      return false;
    } finally {
      if (alive.current) setBusy((current) => (current === key ? "" : current));
    }
  }, []);
  return { busy, error, setError, run };
}
