"use client";

import { useEffect, useState } from "react";
import { Button, fieldClass, Modal } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { AttendanceRosterEmployee } from "@/lib/types";

const rosterPath = "/attendance/roster";

export default function AttendanceRosterModal({
  onClose,
  onChanged,
}: {
  onClose: () => void;
  onChanged: (employee: AttendanceRosterEmployee) => void;
}) {
  const [employees, setEmployees] = useState<AttendanceRosterEmployee[] | null>(null);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    api.get<AttendanceRosterEmployee[]>(rosterPath)
      .then((data) => {
        if (current) setEmployees(data);
      })
      .catch((err) => {
        if (current) setError(err instanceof ApiError ? err.message : "Could not load employees.");
      });
    return () => { current = false; };
  }, []);

  async function changeVisibility(employee: AttendanceRosterEmployee) {
    setSaving(employee.id);
    setError("");
    try {
      const updated = await api.patch<AttendanceRosterEmployee>(rosterPath, {
        employeeId: employee.id,
        hiddenFromAttendance: !employee.hiddenFromAttendance,
      });
      setEmployees((list) => list?.map((item) => item.id === updated.id ? updated : item) ?? null);
      onChanged(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update attendance visibility.");
    } finally {
      setSaving(null);
    }
  }

  const query = search.trim().toLowerCase();
  const matches = employees?.filter((employee) => [employee.name, employee.employeeCode, employee.department]
    .some((value) => value.toLowerCase().includes(query)));

  return (
    <Modal title="Manage Attendance List" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        {!employees && !error && <p role="status" className="text-sm">Loading employees…</p>}
        {employees && (
          <>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search attendance roster"
              placeholder="Search name, code or department"
              className={fieldClass}
            />
            {matches?.length === 0 && <p className="text-sm text-on-surface-variant">No employees found.</p>}
            <ul className="divide-y divide-surface-variant">
              {matches?.map((employee) => {
                const action = employee.hiddenFromAttendance ? "Show" : "Hide";
                return (
                  <li key={employee.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0 break-words">
                      <p className="text-sm font-semibold">{employee.name}</p>
                      <p className="text-xs text-on-surface-variant">
                        {[employee.employeeCode, employee.department, employee.hiddenFromAttendance ? "Hidden" : "Visible"]
                          .filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      disabled={saving !== null}
                      onClick={() => changeVisibility(employee)}
                      aria-label={`${action} ${employee.name} in attendance`}
                    >
                      {saving === employee.id ? "Saving…" : action}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
