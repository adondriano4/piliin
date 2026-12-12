"use client";

import { Banknote, Ban, Bookmark, BookmarkCheck, Briefcase, ClipboardCheck, ClipboardList, Clock3, ExternalLink, Loader2, Trash2, Undo2, X } from "lucide-react";
import type { Job } from "@/lib/types";
import { DISMISSED_DELETE_DAYS } from "@/lib/types";

export function timeAgo(iso: string): string {
  const seconds = Math.max(1, Math.floor((Date.now() - +new Date(iso)) / 1000));
  if (seconds < 3600) return `${Math.max(1, Math.floor(seconds / 60))}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  const days = Math.floor(seconds / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

type Props = {
  job: Job;
  busy: boolean;
  onToggleSave: (job: Job) => void;
  onToggleDismiss: (job: Job) => void;
  onToggleApply: (job: Job) => void;
  onDelete?: (job: Job) => void;
};

function dismissedDaysLeft(job: Job): number | null {
  if (!job.is_dismissed || !job.dismissed_at) return null;
  const deleteAt = +new Date(job.dismissed_at) + DISMISSED_DELETE_DAYS * 24 * 60 * 60 * 1000;
  return Math.max(0, Math.ceil((deleteAt - Date.now()) / (24 * 60 * 60 * 1000)));
}

export default function JobCard({ job, busy, onToggleSave, onToggleDismiss, onToggleApply, onDelete }: Props) {
  const daysLeft = dismissedDaysLeft(job);
  const showDelete = Boolean(onDelete && (job.is_saved || job.is_dismissed));
  const statusLine = job.is_dismissed
    ? null
    : [
        job.is_closed ? "Posting closed on OnlineJobs.ph" : null,
        job.is_applied ? `Applied ${timeAgo(job.applied_at ?? job.created_at)}` : null,
        job.is_saved ? `Saved ${timeAgo(job.saved_at ?? job.created_at)}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
  return (
    <article
      className={`job-card flex h-full w-full min-w-0 max-w-full flex-col rounded-[12px] border border-line bg-card p-4 shadow-[var(--shadow-card)] sm:p-5 ${
        job.is_dismissed || job.is_closed ? "opacity-70" : ""
      }`}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <span className="inline-flex min-w-0 flex-1 items-center truncate rounded-full bg-accent-soft px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-accent-strong">
          {job.matched_keyword}
        </span>
        {job.is_closed ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-accent-strong">
            <Ban className="size-3.5" />
            Closed
          </span>
        ) : null}
        <span className="inline-flex shrink-0 items-center gap-1 pt-0.5 text-xs text-faint">
          <Clock3 className="size-3.5" />
          {timeAgo(job.created_at)}
        </span>
      </div>

      <h3 className="mt-3 min-w-0 text-base font-semibold leading-snug tracking-[-0.01em] [overflow-wrap:anywhere] sm:text-lg">
        <a href={job.job_url} target="_blank" rel="noopener noreferrer" className="link-underline">
          {job.title}
        </a>
      </h3>

      <dl className="mt-3 flex min-w-0 flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
        <div className="inline-flex min-w-0 items-center gap-1.5">
          <Banknote className="size-4 shrink-0 text-faint" />
          <dd className="min-w-0 [overflow-wrap:anywhere]">{job.salary || "Salary not listed"}</dd>
        </div>
        <div className="inline-flex min-w-0 items-center gap-1.5">
          <Briefcase className="size-4 shrink-0 text-faint" />
          <dd className="min-w-0 [overflow-wrap:anywhere]">{job.employment_type || "Any type"}</dd>
        </div>
      </dl>

      {job.description_snippet ? (
        <p className="mt-3 line-clamp-4 min-w-0 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{job.description_snippet}</p>
      ) : null}

      {job.is_dismissed && daysLeft !== null ? (
        <p className="mt-3 text-xs text-faint">
          Dismissed {timeAgo(job.dismissed_at as string)} · permanently deleted in{" "}
          {daysLeft === 0 ? "less than a day" : daysLeft === 1 ? "1 day" : `${daysLeft} days`} unless restored
        </p>
      ) : statusLine ? (
        <p className="mt-3 text-xs text-faint">{statusLine}</p>
      ) : null}

      <div className="mt-auto w-full min-w-0 pt-5">
        <a
          href={job.job_url}
          target="_blank"
          rel="noopener noreferrer"
          className={job.is_closed ? "btn btn-secondary w-full" : "btn btn-primary w-full"}
        >
          {job.is_closed ? "Posting closed — view anyway" : "Apply on OnlineJobs.ph"}
          <ExternalLink className="size-4" />
        </a>
        <div className="mt-2 grid w-full min-w-0 grid-cols-3 gap-2">
          <button
            type="button"
            className={job.is_saved ? "btn btn-ink btn-sm w-full" : "btn btn-secondary btn-sm w-full"}
            onClick={() => onToggleSave(job)}
            disabled={busy}
            aria-pressed={job.is_saved}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : job.is_saved ? <BookmarkCheck className="size-4" /> : <Bookmark className="size-4" />}
            {job.is_saved ? "Saved" : "Save"}
          </button>
          <button
            type="button"
            className={job.is_applied ? "btn btn-ink btn-sm w-full" : "btn btn-secondary btn-sm w-full"}
            onClick={() => onToggleApply(job)}
            disabled={busy}
            aria-pressed={job.is_applied}
            title={job.is_applied ? "Move back to the main list" : "Mark as applied"}
          >
            {job.is_applied ? <ClipboardCheck className="size-4" /> : <ClipboardList className="size-4" />}
            Applied
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm w-full"
            onClick={() => onToggleDismiss(job)}
            disabled={busy}
            aria-pressed={job.is_dismissed}
          >
            {job.is_dismissed ? <Undo2 className="size-4" /> : <X className="size-4" />}
            {job.is_dismissed ? "Restore" : "Dismiss"}
          </button>
        </div>
        {showDelete ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm mt-2 w-full text-accent-strong"
            onClick={() => onDelete?.(job)}
            disabled={busy}
          >
            <Trash2 className="size-4" />
            Delete permanently
          </button>
        ) : null}
      </div>
    </article>
  );
}
