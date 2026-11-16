// 评分游戏 —— 本产品唯一的手写页。一轮四次「回答」：先掷出有趣指数 x，再按
// P(1)=(1-x)²、P(3)=x²、P(2)=1-P(1)-P(3) 独立生成 6 个变量；去掉最小与最大后把剩下 4 个
// 相乘作为本次得分，6 个全是 3 则记 100。每次回答同时写一条 Round 记录，历史页因此可查。
import { useState } from 'react';
import { useCreateRecord, ViewRoot } from '@/business';
import { PRIMARY_ACTION, SECONDARY_ACTION, SURFACE, SURFACE_PAD, PAGE_PAD, PAGE_STACK } from '@/components/structures/design-system';
import { cn } from '@/lib/utils';

type Turn = { turn: number; funIndexPct: number; variables: number[]; score: number; allThrees: boolean };
const MAX_TURNS = 4;

/** 六个变量按有趣指数的概率分布掷出。 */
export function rollVariables(x: number, random: () => number = Math.random): number[] {
  const pOne = (1 - x) ** 2;
  const pThree = x ** 2;
  return Array.from({ length: 6 }, () => {
    const draw = random();
    if (draw < pOne) return 1;
    if (draw < pOne + (1 - pOne - pThree)) return 2;
    return 3;
  });
}
/** 去掉一个最小、一个最大，剩下四个相乘；全是 3 记 100。 */
export function scoreOf(variables: readonly number[]): number {
  if (variables.length === 6 && variables.every(value => value === 3)) return 100;
  const sorted = [...variables].sort((left, right) => left - right);
  return sorted.slice(1, sorted.length - 1).reduce((product, value) => product * value, 1);
}

export default function DashboardView() {
  const { create } = useCreateRecord('Round');
  const [history, setHistory] = useState<Turn[]>([]);
  const [variables, setVariables] = useState<number[]>([]);
  const answered = history.length;
  const total = history.reduce((sum, entry) => sum + entry.score, 0);
  const finished = answered >= MAX_TURNS;
  const answer = () => {
    if (finished) return;
    const x = Math.random();
    const rolled = rollVariables(x);
    const score = scoreOf(rolled);
    const entry: Turn = { turn: answered + 1, funIndexPct: Math.round(x * 100), variables: rolled, score, allThrees: rolled.every(value => value === 3) };
    setVariables(rolled);
    setHistory(previous => [...previous, entry]);
    void create({ turn: entry.turn, funIndexPct: entry.funIndexPct, variables: rolled.join(' · '), score, allThrees: entry.allThrees, playedAt: new Date().toISOString() }).catch(() => {});
  };
  const reset = () => { setHistory([]); setVariables([]); };
  return (
    <ViewRoot viewId="dashboard" className={cn(PAGE_PAD, PAGE_STACK, 'mx-auto max-w-3xl')}>
      <section className={cn(SURFACE, SURFACE_PAD, 'grid gap-6 sm:grid-cols-[1fr_auto]')} data-game-history="">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">得分历史</h2>
          <ol className="mt-3 grid gap-2">
            {Array.from({ length: MAX_TURNS }, (_, index) => history[index]).map((entry, index) => (
              <li key={index} data-game-turn={index + 1} className="flex items-center gap-4 text-base">
                <span className="w-14 shrink-0 text-sm text-muted-foreground">第 {index + 1} 次</span>
                <span className="w-24 shrink-0 tabular-nums text-muted-foreground" data-game-fun-index={entry ? String(entry.funIndexPct) : ''}>{entry ? `${entry.funIndexPct}%` : '—'}</span>
                <span className="tabular-nums text-xl font-bold" data-game-score={entry ? String(entry.score) : ''}>{entry ? entry.score : '—'}</span>
                {entry?.allThrees && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">全 3 · 100</span>}
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-col justify-center rounded-xl border border-border px-6 py-4 text-center">
          <span className="text-sm text-muted-foreground">总得分</span>
          <span className="mt-1 text-4xl font-black tabular-nums" data-game-total={String(total)}>{total}</span>
          <span className="mt-1 text-xs text-muted-foreground">{answered} / {MAX_TURNS} 次</span>
        </div>
      </section>
      <section className={cn(SURFACE, SURFACE_PAD)}>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">本次变量</h2>
        <div className="mt-4 flex flex-wrap justify-center gap-3" data-game-variables="">
          {Array.from({ length: 6 }, (_, index) => variables[index]).map((value, index) => (
            <span key={index} data-game-variable={value === undefined ? '' : String(value)}
              className="flex h-16 w-16 items-center justify-center rounded-xl border-2 border-border text-2xl font-bold tabular-nums transition-colors">
              {value === undefined ? '·' : value}
            </span>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" className={PRIMARY_ACTION} onClick={answer} disabled={finished} data-game-answer="">回答</button>
          <button type="button" className={SECONDARY_ACTION} onClick={reset} data-game-reset="">重置</button>
        </div>
        {finished && <p className="mt-4 text-center text-sm text-muted-foreground">四次回答已完成，总得分 {total}。按「重置」开始新一轮。</p>}
      </section>
    </ViewRoot>
  );
}
