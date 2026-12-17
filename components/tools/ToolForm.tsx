"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  LIMITS,
  TOOL_CATEGORIES,
  TOOL_CATEGORY_VALUES,
  TOOL_CONDITIONS,
  TOOL_CONDITION_VALUES,
  type ToolCategory,
  type ToolCondition,
} from "@/shared/constants";

export interface ToolFormValues {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

const EMPTY: ToolFormValues = {
  name: "",
  category: TOOL_CATEGORY_VALUES[0],
  condition: TOOL_CONDITION_VALUES[0],
  description: "",
};

function nameError(name: string): string | null {
  const length = name.trim().length;
  if (length < LIMITS.toolName.min || length > LIMITS.toolName.max) {
    return `Name must be ${LIMITS.toolName.min}–${LIMITS.toolName.max} characters.`;
  }
  return null;
}

/**
 * Create/edit form. Client checks mirror the server's for fast feedback only;
 * the Convex mutation validates again and is the source of truth.
 */
export function ToolForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
}: {
  initial?: ToolFormValues;
  submitLabel: string;
  pending: boolean;
  onSubmit: (values: ToolFormValues) => void;
}) {
  const [values, setValues] = useState<ToolFormValues>(initial ?? EMPTY);
  const [touched, setTouched] = useState(false);
  const error = touched ? nameError(values.name) : null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (nameError(values.name) !== null) return;
    onSubmit(values);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex max-w-lg flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="tool-name">Name</Label>
        <Input
          id="tool-name"
          value={values.name}
          maxLength={LIMITS.toolName.max}
          required
          aria-invalid={error !== null}
          aria-describedby={error ? "tool-name-error" : undefined}
          onChange={(e) => setValues({ ...values, name: e.target.value })}
          onBlur={() => setTouched(true)}
        />
        {error ? (
          <p id="tool-name-error" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="tool-category">Category</Label>
          <Select value={values.category} onValueChange={(v) => setValues({ ...values, category: v as ToolCategory })}>
            <SelectTrigger id="tool-category" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TOOL_CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="tool-condition">Condition</Label>
          <Select value={values.condition} onValueChange={(v) => setValues({ ...values, condition: v as ToolCondition })}>
            <SelectTrigger id="tool-condition" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TOOL_CONDITIONS.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="tool-description">Short description</Label>
        <Textarea
          id="tool-description"
          value={values.description}
          maxLength={LIMITS.toolDescription.max}
          rows={4}
          aria-describedby="tool-description-hint"
          onChange={(e) => setValues({ ...values, description: e.target.value })}
        />
        <p id="tool-description-hint" className="text-xs text-muted-foreground">
          {values.description.length}/{LIMITS.toolDescription.max} characters
        </p>
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        <Button variant="outline" asChild>
          <Link href="/dashboard/listings">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
