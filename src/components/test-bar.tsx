/* One segment per test of a receipt: waiting, conforming or not. A count beside it says the same in numbers. */
import { judge } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { cn } from "@/lib/utils";

/** `wide`: the bar takes the room it is given, for cards on a phone. */
export function TestBar({ receipt: r, wide, className }: { receipt: Receipt; wide?: boolean; className?: string }) {
  return (
    <span aria-hidden className={cn(wide ? "flex min-w-0 flex-1 gap-1" : "inline-flex gap-0.5", className)}>
      {r.tests.map((x) => { const v = judge(x, r.results[x.id]?.lab); return <i key={x.id} className={cn("bg-muted transition-colors", wide ? "h-1.5 flex-1 rounded-full" : "h-2 w-3 rounded-xs", v === true && "bg-ok-mark", v === false && "bg-bad-mark")} />; })}
    </span>
  );
}
