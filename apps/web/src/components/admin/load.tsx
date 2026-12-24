"use client";

/** Reading a list: skeleton, failure and the response shapes of the admin API. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { adminFetch, type Problem } from "@/lib/admin-client";
import { codeText } from "@/lib/admin-text";
import { useOptionalConsole } from "./console";
import { Button, Notice } from "./ui";

export function useLoad<T>(path: string) {
  const console = useOptionalConsole();
  const hasUnsaved = console?.hasUnsaved;
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const reload = useCallback(async (): Promise<T | null> => {
    const answer = await adminFetch<T>("GET", path);
    if (answer.ok) {
      setData(answer.data);
      setProblem(null);
      return answer.data;
    }
    if (answer.code === "session_required" && !hasUnsaved?.()) {
      location.replace("/admin/sign-in?reason=expired");
    }
    setProblem(answer);
    return null;
    // `hasUnsaved` only reads a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => {
    // State is set after the request answers, never during the effect.
    void Promise.resolve().then(reload);
  }, [reload]);

  return { data, problem, reload };
}

export function Loaded<T>({
  load,
  children,
}: {
  load: { data: T | null; problem: Problem | null; reload: () => unknown };
  children: (data: T) => ReactNode;
}) {
  if (load.data !== null) return <>{children(load.data)}</>;
  if (load.problem) {
    const words = codeText(load.problem.code);
    return (
      <Notice
        type="error"
        role="alert"
        title="This part could not be loaded."
        action={<Button onClick={() => void load.reload()}>Try again</Button>}
      >
        {words.title}
      </Notice>
    );
  }
  return (
    <div className="flex flex-col gap-3" role="status">
      {[0, 1, 2].map((n) => (
        <div key={n} className="h-16 rounded-lg bg-surface" />
      ))}
      <span className="sr-only">Loading</span>
    </div>
  );
}

export type Status = "draft" | "in_review" | "published" | "retired";

export interface Revision {
  readonly id: string;
  readonly scope: string;
  readonly scopeId: string;
  readonly key: string;
  readonly version: number;
  readonly status: Status;
  readonly value: unknown;
  readonly isPublic: boolean;
  readonly rev: number;
  readonly mine: boolean;
  readonly updatedAt: string | null;
  readonly updatedByName: string | null;
}

export interface LiveSource {
  readonly id: string;
  readonly scope: string;
  readonly scopeId: string;
  readonly version: number;
  readonly value: unknown;
  readonly isPublic: boolean;
}

export interface Setting {
  readonly key: string;
  readonly publicAllowed: boolean;
  readonly locked: boolean;
  readonly canDraft: boolean;
  readonly defaultValue: unknown;
  readonly live: unknown;
  readonly liveSources: readonly LiveSource[];
  readonly revisions: readonly Revision[];
}

export interface Settings {
  readonly activation: number;
  readonly releaseNumber: number | null;
  readonly publishedAt: string | null;
  readonly publishedByName: string | null;
  readonly settings: readonly Setting[];
}

export interface Language {
  readonly code: string;
  readonly englishName: string;
  readonly nativeName: string;
  readonly script: string;
  readonly direction: string;
  readonly fontKey: string;
  readonly fallbackCode?: string;
  readonly status: string;
  readonly sortOrder: number;
  readonly rev: number;
  readonly inActiveRelease: string | null;
}

export const byLine = (name: string | null) => (name ? ` by ${name}` : "");
