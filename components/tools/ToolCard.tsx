import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { categoryLabel } from "@/lib/labels";
import type { ToolCategory } from "@/shared/constants";

/** Card shell shared by the public grid, the member list and My listings. */
export function ToolCard({
  name,
  category,
  badges,
  children,
  footer,
}: {
  name: string;
  category: ToolCategory;
  badges?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card className="h-full gap-3 shadow-none">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base">
            <h2>{name}</h2>
          </CardTitle>
          {badges ? <div className="flex shrink-0 flex-wrap justify-end gap-1">{badges}</div> : null}
        </div>
        <CardDescription>{categoryLabel(category)}</CardDescription>
      </CardHeader>
      {children ? <CardContent className="flex-1 text-sm">{children}</CardContent> : null}
      {footer ? <CardFooter className="flex flex-wrap gap-2">{footer}</CardFooter> : null}
    </Card>
  );
}

export function ToolGrid({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {children}
    </ul>
  );
}
