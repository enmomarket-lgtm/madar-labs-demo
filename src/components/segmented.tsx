/* A few choices side by side. Native radios, so arrow keys and screen readers work without extra code. */
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  id?: string;
}

interface Props<T extends string> {
  value: T | "";
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  /** What the choice is about, for screen readers. */
  label: string;
  name?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}

export function Segmented<T extends string>({ value, onChange, options, label, name, size = "md", disabled, className }: Props<T>) {
  const auto = useId(), group = name ?? auto;
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex w-fit max-w-full flex-wrap rounded-full bg-muted p-1", className)}>
      {options.map((o) => (
        <label key={o.value} className="relative">
          <input type="radio" className="peer sr-only" name={group} id={o.id} value={o.value} checked={value === o.value} disabled={disabled} onChange={() => onChange(o.value)} />
          <span className={cn("flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 font-medium whitespace-nowrap text-ink-2 transition-colors peer-checked:bg-card peer-checked:text-foreground peer-checked:shadow-panel peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-disabled:cursor-default", size === "sm" ? "min-h-7 text-[0.8125rem] pointer-coarse:min-h-9 max-md:min-h-10" : "min-h-8.5 pointer-coarse:min-h-10 max-md:min-h-11")}>{o.label}</span>
        </label>
      ))}
    </div>
  );
}
