"use client";

import { useState } from "react";
import { Button, fieldClass, Modal } from "@/components/ui";
import type { Doer } from "@/lib/types";

export default function AttendanceRosterModal({
  employees,
  hiddenEmployeeIds,
  error,
  onClose,
  onChange,
}: {
  employees: Doer[];
  hiddenEmployeeIds: ReadonlySet<string>;
  error: string;
  onClose: () => void;
  onChange: (employeeId: string, hidden: boolean) => void;
}) {
  const [search, setSearch] = useState("");

  const query = search.trim().toLowerCase();
  const matches = employees.filter((employee) => [employee.name, employee.employeeCode, employee.department]
    .some((value) => value.toLowerCase().includes(query)));

  return (
    <Modal title="Manage Attendance List" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-on-surface-variant">Visibility settings apply to this browser.</p>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search attendance roster"
          placeholder="Search name, code or department"
          className={fieldClass}
        />
        {matches.length === 0 && <p className="text-sm text-on-surface-variant">No employees found.</p>}
        <ul className="divide-y divide-surface-variant">
          {matches.map((employee) => {
            const hidden = hiddenEmployeeIds.has(employee.id);
            const action = hidden ? "Show" : "Hide";
            return (
              <li key={employee.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 break-words">
                  <p className="text-sm font-semibold">{employee.name}</p>
                  <p className="text-xs text-on-surface-variant">
                    {[employee.employeeCode, employee.department, hidden ? "Hidden" : "Visible"]
                      .filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => onChange(employee.id, !hidden)}
                  aria-label={`${action} ${employee.name} in attendance`}
                >
                  {action}
                </Button>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
