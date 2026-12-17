"use client";

import { Button } from "@/components/ui/button";
import { TOOL_CATEGORIES, type ToolCategory } from "@/shared/constants";

/** Category chips from TOOL_CATEGORIES. "All" clears the filter. */
export function CategoryFilter({
  value,
  onChange,
}: {
  value: ToolCategory | undefined;
  onChange: (value: ToolCategory | undefined) => void;
}) {
  return (
    <div role="group" aria-label="Filter by category" className="mb-6 flex flex-wrap gap-2">
      <Button size="sm" variant={value === undefined ? "default" : "outline"} aria-pressed={value === undefined} onClick={() => onChange(undefined)}>
        All
      </Button>
      {TOOL_CATEGORIES.map((category) => (
        <Button
          key={category.value}
          size="sm"
          variant={value === category.value ? "default" : "outline"}
          aria-pressed={value === category.value}
          onClick={() => onChange(category.value)}
        >
          {category.label}
        </Button>
      ))}
    </div>
  );
}
