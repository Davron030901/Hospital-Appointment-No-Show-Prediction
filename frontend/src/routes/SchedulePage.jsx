import { useEffect, useMemo, useState } from "react";

import { fetchSchedule } from "../api/client";
import { AppointmentDetail } from "../components/AppointmentDetail";
import { AppointmentList } from "../components/AppointmentList";
import { DayStats, TrendChart } from "../components/DayStats";
import { FilterBar } from "../components/FilterBar";
import { TriageRibbon } from "../components/TriageRibbon";
import {
  EmptySchedule,
  ErrorState,
  NoResults,
  ScheduleSkeleton,
} from "../components/States";
import { dayKey } from "../lib/format";

const DEFAULT_FILTERS = { query: "", day: "all", clinic: "all", tier: "all", sort: "risk" };

export function SchedulePage() {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [capacity, setCapacity] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [statuses, setStatuses] = useState({});

  const load = () => {
    setState({ status: "loading", data: null, error: null });
    fetchSchedule()
      .then((data) => {
        setState({ status: "ready", data, error: null });
        // Open on the model's own operating point: roughly the share of the
        // schedule it would flag High.
        setCapacity(
          data.appointments.filter((a) => a.riskTier === "High").length || 10,
        );
      })
      .catch((error) => setState({ status: "error", data: null, error }));
  };

  useEffect(load, []);

  const appointments = useMemo(() => {
    if (!state.data) return [];
    return state.data.appointments.map((a) => ({
      ...a,
      contactStatus: statuses[a.id] ?? a.contactStatus,
    }));
  }, [state.data, statuses]);

  const days = useMemo(
    () => [...new Set(appointments.map((a) => dayKey(a.appointmentAt)))].sort(),
    [appointments],
  );
  const clinics = useMemo(
    () => [...new Set(appointments.map((a) => a.clinic))].sort(),
    [appointments],
  );

  const filtered = useMemo(() => {
    const query = filters.query.trim().toLowerCase();
    const rows = appointments.filter((a) => {
      if (filters.tier !== "all" && a.riskTier !== filters.tier) return false;
      if (filters.clinic !== "all" && a.clinic !== filters.clinic) return false;
      if (filters.day !== "all" && dayKey(a.appointmentAt) !== filters.day) return false;
      if (!query) return true;
      return [a.id, a.patientRef, a.patientInitials, a.clinic, a.specialty, a.doctor]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });

    return rows.sort((a, b) =>
      filters.sort === "risk"
        ? b.probability - a.probability
        : new Date(a.appointmentAt) - new Date(b.appointmentAt),
    );
  }, [appointments, filters]);

  /** The top N by risk, which is what the ribbon handle is choosing. */
  const callListIds = useMemo(() => {
    const ranked = [...filtered].sort((a, b) => b.probability - a.probability);
    return new Set(ranked.slice(0, capacity).map((a) => a.id));
  }, [filtered, capacity]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const appointment of filtered) {
      const key = dayKey(appointment.appointmentAt);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(appointment);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const selected = filtered.find((a) => a.id === selectedId) ?? null;
  const onStatusChange = (id, status) =>
    setStatuses((prev) => ({ ...prev, [id]: status }));

  if (state.status === "loading") {
    return (
      <>
        <PageHeader />
        <ScheduleSkeleton />
      </>
    );
  }

  if (state.status === "error") {
    return (
      <>
        <PageHeader />
        <ErrorState error={state.error} onRetry={load} />
      </>
    );
  }

  if (appointments.length === 0) {
    return (
      <>
        <PageHeader />
        <EmptySchedule />
      </>
    );
  }

  return (
    <>
      <PageHeader count={appointments.length} />

      <div className="animate-fade-up space-y-4">
        <TriageRibbon
          appointments={filtered}
          capacity={Math.min(capacity, filtered.length)}
          onCapacityChange={setCapacity}
        />

        <DayStats appointments={filtered} />

        <FilterBar
          filters={filters}
          onChange={setFilters}
          days={days}
          clinics={clinics}
          resultCount={filtered.length}
          onClear={() => setFilters(DEFAULT_FILTERS)}
        />

        {filtered.length === 0 ? (
          <NoResults onClear={() => setFilters(DEFAULT_FILTERS)} />
        ) : (
          <AppointmentList
            groups={groups}
            thresholds={state.data.thresholds}
            callListIds={callListIds}
            onSelect={(appointment) => setSelectedId(appointment.id)}
            onStatusChange={onStatusChange}
          />
        )}

        <TrendChart appointments={appointments} />
      </div>

      <AppointmentDetail
        appointment={selected}
        onClose={() => setSelectedId(null)}
        onStatusChange={onStatusChange}
      />
    </>
  );
}

function PageHeader({ count }) {
  return (
    <header className="mb-5">
      <p className="eyebrow">Schedule</p>
      <h1 className="mt-1 text-2xl sm:text-[26px]">Who to call first</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink-soft">
        {count
          ? `${count} upcoming appointments, ranked by how likely each one is to be missed.`
          : "Upcoming appointments, ranked by how likely each one is to be missed."}
      </p>
    </header>
  );
}
