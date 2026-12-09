import type { JobRow } from '../../types';
import { fmtWhen } from '../../lib/tz';

// The hiring process as six steps. Not every company uses every step; the agent
// (or Alex) sets the current one, and earlier steps count as done.
export type Stage = NonNullable<JobRow['stage']>;
export const STAGES: [Stage, string, string][] = [
  ['applied', 'Prijava', 'Prijava poslata'],
  ['screen', 'Screening', 'Prvi razgovor, video uvod ili recruiter call'],
  ['task', 'Zadatak', 'Test, assessment, case study ili domaći'],
  ['interview', 'Intervju', 'Intervju sa hiring managerom ili timom'],
  ['final', 'Finale', 'Finalni krug ili osnivač'],
  ['offer', 'Ponuda', 'Ponuda'],
];
export const STAGE_KEYS = STAGES.map((s) => s[0]);

/** Current stage: explicit, or a sensible default from the status. */
export function currentStage(j: Pick<JobRow, 'stage' | 'status'>): Stage | null {
  if (j.stage) return j.stage;
  if (j.status === 'offer') return 'offer';
  if (j.status === 'interview') return 'screen';
  if (j.status === 'applied' || j.status === 'rejected') return 'applied';
  return null;
}

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Belgrade' });
export function todoState(j: Pick<JobRow, 'todo' | 'todo_due'>): 'none' | 'open' | 'soon' | 'late' {
  if (!j.todo) return 'none';
  if (!j.todo_due) return 'open';
  const t = today();
  if (j.todo_due < t) return 'late';
  const diff = (new Date(j.todo_due).getTime() - new Date(t).getTime()) / 86400000;
  return diff <= 1 ? 'soon' : 'open';
}
const shortDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/** Row of squares: done = green, current = blue (amber if something is waiting on Alex, red if rejected). */
export function StageDots({ job }: { job: JobRow }) {
  // The company's own process, when the agent has learned it.
  const steps = (job.process ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  if (steps.length >= 2) {
    const at = Math.min(Math.max(job.process_at ?? 0, 0), steps.length - 1);
    const cls = job.status === 'rejected' ? 'rej' : todoState(job) !== 'none' ? 'wait' : 'cur';
    return (
      <div class="stage-dots">
        {steps.map((l, i) => <span class={`sd ${i < at ? 'done' : i === at ? cls : ''}`} data-tip={l}></span>)}
        <span class="sd-label">{steps[at]}</span>
      </div>
    );
  }
  const cur = currentStage(job);
  if (!cur) return null;
  const idx = STAGE_KEYS.indexOf(cur);
  const waiting = todoState(job) !== 'none';
  const curCls = job.status === 'rejected' ? 'rej' : waiting ? 'wait' : 'cur';
  return (
    <div class="stage-dots">
      {STAGES.map(([k, l], i) => (
        <span class={`sd ${i < idx ? 'done' : i === idx ? curCls : ''}`} data-tip={l}></span>
      ))}
      <span class="sd-label">{STAGES[idx][1]}</span>
    </div>
  );
}

export function TodoChip({ job }: { job: JobRow }) {
  const st = todoState(job);
  if (st === 'none') return null;
  return (
    <div class={`todo-chip ${st}`}>
      <span class="todo-k">Na tebi</span>
      <span class="todo-t">{job.todo}</span>
      {job.todo_due && <span class="todo-d">{st === 'late' ? 'kasni · ' : 'do '}{shortDate(job.todo_due)}</span>}
    </div>
  );
}

export function NextIvChip({ at }: { at?: string | null }) {
  if (!at) return null;
  return <div class="iv-chip">Intervju {fmtWhen(at)}</div>;
}

/** Job page: pick the stage and set/clear the task waiting on Alex. */
export function StagePanel({ job }: { job: JobRow }) {
  const cur = currentStage(job);
  const idx = cur ? STAGE_KEYS.indexOf(cur) : -1;
  const st = todoState(job);
  const steps = (job.process ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  const at = Math.min(Math.max(job.process_at ?? 0, 0), Math.max(steps.length - 1, 0));
  const curCls = job.status === 'rejected' ? 'rej' : st !== 'none' ? 'wait' : 'cur';
  return (
    <div class="panel stage-panel" id="proces">
      <div class="panel-head"><h3>Gde sam u procesu</h3>{steps.length >= 2 ? <span class="faint" style="font-size:.78rem">proces firme</span> : <span class="faint" style="font-size:.78rem">standardni koraci, dok proces firme nije poznat</span>}</div>
      {steps.length >= 2 ? (
        <form method="post" action={`/jobs/${job.id}/process-step`} class="stage-pick">
          {steps.map((l, i) => (
            <button type="submit" name="at" value={String(i)} class={`sp ${i < at ? 'done' : i === at ? curCls : ''}`} data-tip={l}>
              <span class="sp-sq"></span>
              <span class="sp-l">{l}</span>
            </button>
          ))}
        </form>
      ) : (
      <form method="post" action={`/jobs/${job.id}/stage`} class="stage-pick">
        {STAGES.map(([k, l, d], i) => (
          <button type="submit" name="stage" value={k} class={`sp ${i < idx ? 'done' : i === idx ? (job.status === 'rejected' ? 'rej' : st !== 'none' ? 'wait' : 'cur') : ''}`} data-tip={d}>
            <span class="sp-sq"></span>
            <span class="sp-l">{l}</span>
          </button>
        ))}
      </form>
      )}
      <form method="post" action={`/jobs/${job.id}/todo`} class="todo-form">
        <label class="k" for="todoText">Šta je na tebi (video, test, domaći, dokumenta…)</label>
        <div class="todo-row">
          <input id="todoText" name="todo" value={job.todo ?? ''} placeholder="npr. Snimi video uvod" />
          <input name="todo_due" type="date" value={job.todo_due ?? ''} aria-label="Rok" />
          <button type="submit" class="btn btn-line btn-sm">Sačuvaj</button>
          {job.todo && <button type="submit" name="done" value="1" class="btn btn-solid btn-sm">Urađeno</button>}
        </div>
      </form>
    </div>
  );
}
