"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { runJobAction, setJobAction, type JobActionState } from "@/actions/automation";

export interface JobRow {
  id: string;
  name: string;
  does: string;
  result: string;
  failed: boolean;
  enabled: boolean;
  runs: boolean;
}

function Job({ job }: { job: JobRow }) {
  const t = useTranslations("adminHome");
  const [, toggle, switching] = useActionState<JobActionState, FormData>(setJobAction, {});
  const [ran, run, running] = useActionState<JobActionState, FormData>(runJobAction, {});
  const labelId = `job-${job.id}`;
  return (
    <li className="flex items-start gap-4 border-t border-border px-5 py-4 first:border-t-0" data-testid={`job-${job.id}`}>
      <div className="grid min-w-0 flex-1 gap-1">
        <p id={labelId} className="text-[15px] font-medium">
          {job.name}
        </p>
        <p className="text-[13px] leading-6 text-fg-muted">{job.does}</p>
        <div className={`flex flex-wrap items-center gap-x-3 text-[13px] ${job.failed ? "text-danger" : "text-fg-subtle"}`}>
          <span role="status">{running ? t("jobRunning") : ran.error ? t("jobFailedNow") : job.result}</span>
          {job.runs ? (
            <form action={run}>
              <input type="hidden" name="id" value={job.id} />
              <button type="submit" disabled={running} className="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline disabled:opacity-60">
                {t("jobRun")}
              </button>
            </form>
          ) : null}
        </div>
      </div>
      <form action={toggle}>
        <input type="hidden" name="id" value={job.id} />
        <input type="hidden" name="enabled" value={String(!job.enabled)} />
        <button
          type="submit"
          role="switch"
          aria-checked={job.enabled}
          aria-labelledby={labelId}
          disabled={switching}
          className={`relative mt-0.5 h-7 w-12 rounded-full border transition-colors duration-200 ease-out disabled:opacity-60 ${
            job.enabled ? "border-primary bg-primary" : "border-border-strong bg-surface-2"
          }`}
        >
          <span
            className={`absolute top-1/2 size-5 -translate-y-1/2 rounded-full transition-[inset-inline-start] duration-200 ease-out ${
              job.enabled ? "start-[1.45rem] bg-white" : "start-[0.15rem] bg-fg-subtle"
            }`}
          />
        </button>
      </form>
    </li>
  );
}

export function JobList({ jobs }: { jobs: JobRow[] }) {
  return (
    <ul>
      {jobs.map((job) => (
        <Job key={job.id} job={job} />
      ))}
    </ul>
  );
}
