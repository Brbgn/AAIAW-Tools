/** Deterministic daily queue projection. Counts are whole, comparable items. */
namespace CatchUp {
  export const MAX_DAYS = 21;
  export const MAX_ITEMS = 999_999;
  export const MAX_BUCKETS = 100;
  export type Day = { label: string; arrivals: number; capacityA: number; capacityB?: number };
  export type Bucket = { source: number; due: number | 'later'; count: number };
  // source 0 = opening; source n = day n arrivals. due 0 = already overdue at opening.
  export type Plan = { opening: number; days: Day[]; deadlines: boolean; buckets: Bucket[] };
  export type DayResult = {
    label: string; opening: number; arrivals: number; capacity: number; completed: number;
    unused: number; remaining: number; newlyOverdue: number; openOverdue: number; unknown: number;
  };
  type QueueItem = { due: number; count: number };
  const quantity = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_ITEMS;

  export function validate(plan: Plan): string | null {
    if (!quantity(plan.opening)) return 'Opening backlog must be a whole number from 0 to 999,999.';
    if (!plan.days.length || plan.days.length > MAX_DAYS) return 'Enter between 1 and 21 days.';
    const hasB = plan.days[0].capacityB !== undefined;
    const labels = new Set<string>();
    for (const [i, day] of plan.days.entries()) {
      if (!day.label.trim() || day.label.length > 24) return 'Give Day ' + (i + 1) + ' a label of 1–24 characters.';
      const label = day.label.trim().toLowerCase();
      if (labels.has(label)) return 'Give each day a different label.';
      labels.add(label);
      if (!quantity(day.arrivals) || !quantity(day.capacityA) ||
          (hasB ? day.capacityB === undefined || !quantity(day.capacityB) : day.capacityB !== undefined))
        return 'Check arrivals and completion capacity for Day ' + (i + 1) + '. Use whole numbers from 0 to 999,999.';
    }
    if (!plan.deadlines) return null;
    if (plan.buckets.length > MAX_BUCKETS) return 'Use no more than 100 deadline groups.';
    const remaining = [plan.opening, ...plan.days.map(d => d.arrivals)];
    for (const [i, b] of plan.buckets.entries()) {
      const prefix = 'Deadline group ' + (i + 1) + ': ';
      if (!Number.isInteger(b.source) || b.source < 0 || b.source > plan.days.length)
        return prefix + 'choose an existing work source.';
      if (b.due !== 'later' && (!Number.isInteger(b.due) || b.due < b.source || b.due > plan.days.length))
        return prefix + 'choose a deadline on or after the arrival day, or After the last day.';
      if (!quantity(b.count) || b.count === 0) return prefix + 'enter a positive whole number of items.';
      remaining[b.source] -= b.count;
      if (remaining[b.source] < 0) return prefix + 'the allocated items exceed ' +
        (b.source === 0 ? 'the opening backlog.' : 'arrivals for ' + plan.days[b.source - 1].label.trim() + '.');
    }
    return null;
  }

  export function project(plan: Plan, alternative = false) {
    const issue = validate(plan);
    if (issue) throw new RangeError(issue);
    if (alternative && plan.days[0].capacityB === undefined) throw new RangeError('Plan B is not enabled.');
    const queue: QueueItem[] = [];
    function add(source: number, total: number) {
      for (const bucket of plan.deadlines ? plan.buckets : []) {
        if (bucket.source !== source) continue;
        queue.push({due: bucket.due === 'later' ? plan.days.length + 1 : bucket.due, count: bucket.count});
        total -= bucket.count;
      }
      if (total) queue.push({due: Infinity, count: total});
    }
    const sum = (condition: (item: QueueItem) => boolean) =>
      queue.reduce((total, item) => total + (condition(item) ? item.count : 0), 0);
    add(0,plan.opening);
    let remaining = plan.opening, missed = 0, firstZero: number | null = null;
    const results: DayResult[] = [];
    for (const [i, day] of plan.days.entries()) {
      const cutoff = i + 1;
      const opening = remaining;
      add(cutoff,day.arrivals); // Arrivals are available before this day's completions.
      queue.sort((a,b) => a.due === b.due ? 0 : a.due < b.due ? -1 : 1);
      const capacity = alternative ? day.capacityB! : day.capacityA;
      let unused = capacity;
      for (const item of queue) {
        if (!unused) break;
        const consumed = Math.min(unused,item.count);
        item.count -= consumed;
        unused -= consumed;
      }
      const completed = capacity - unused;
      remaining = opening + day.arrivals - completed;
      if (firstZero === null && remaining === 0) firstZero = i;
      const newlyOverdue = sum(item => item.due === cutoff);
      missed += newlyOverdue;
      results.push({label:day.label.trim(), opening, arrivals:day.arrivals, capacity, completed,
        unused, remaining, newlyOverdue, openOverdue:sum(item => item.due <= cutoff),
        unknown:sum(item => item.due === Infinity)});
    }
    const last = results[results.length - 1];
    return {results, firstZero, remaining:last.remaining, newlyOverdue:missed, openOverdue:last.openOverdue, unknown:last.unknown,
      unknownTotal:plan.opening + plan.days.reduce((n,d)=>n+d.arrivals,0) -
        (plan.deadlines ? plan.buckets.reduce((n,b)=>n+b.count,0) : 0),
      priorOverdue:plan.deadlines ? plan.buckets.reduce((n,b)=>n+(b.due === 0 ? b.count : 0),0) : 0};
  }
}
