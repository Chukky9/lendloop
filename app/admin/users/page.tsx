"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { TrustedLenderToggle } from "@/components/admin/TrustedLenderToggle";
import { ROLE_LABELS } from "@/lib/labels";
import { formatRelative } from "@/lib/format";

export default function AdminUsersPage() {
  const users = useQuery(api.admin.listUsers);
  return (
    <>
      <PageHeader title="Users" description="Mark reliable lenders as Trusted Lenders." />
      {users === undefined ? (
        <ListSkeleton rows={3} label="Loading users" />
      ) : users.length === 0 ? (
        <EmptyState title="No users yet" />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableCaption className="sr-only">Users</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="text-right">Trusted lender</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user._id}>
                  <TableCell className="font-medium">{user.name}</TableCell>
                  <TableCell>{ROLE_LABELS[user.role]}</TableCell>
                  <TableCell>{formatRelative(user.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <TrustedLenderToggle userId={user._id} userName={user.name} trusted={user.isTrustedLender} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
