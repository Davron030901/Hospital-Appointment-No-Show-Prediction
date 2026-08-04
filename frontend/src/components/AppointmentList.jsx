import { Check, ChevronRight, MessageSquare, Phone } from "lucide-react";

import { RiskBadge, RiskMeter } from "./RiskBadge";
import { CONTACT_STATUSES, tierOf } from "../lib/risk";
import { formatLongDay, formatTime, relativeDay } from "../lib/format";

/**
 * The schedule itself.
 *
 * A table below `lg` collapses into cards: at 380px a seven-column row is
 * unreadable, and staff on a phone are checking one appointment at a time
 * rather than scanning a grid.
 */
export function AppointmentList({ groups, thresholds, callListIds, onSelect, onStatusChange }) {
  return (
    <div className="space-y-6">
      {groups.map(([day, appointments]) => (
        <section key={day} aria-labelledby={`day-${day}`}>
          <div className="mb-2 flex items-baseline gap-2">
            <h2 id={`day-${day}`} className="text-sm font-semibold">
              {formatLongDay(day)}
            </h2>
            <span className="text-xs text-ink-faint">
              {relativeDay(day)} · {appointments.length} appointments
            </span>
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-card border border-rule bg-surface lg:block">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Appointments on {formatLongDay(day)}, with no-show risk
              </caption>
              <thead>
                <tr className="border-b border-rule text-left">
                  <Th className="w-20">Time</Th>
                  <Th className="w-28">Patient</Th>
                  <Th>Clinic and specialty</Th>
                  <Th className="w-32">Booked</Th>
                  <Th className="w-44">Risk</Th>
                  <Th className="w-36">Status</Th>
                  <Th className="w-10"><span className="sr-only">Open</span></Th>
                </tr>
              </thead>
              <tbody>
                {appointments.map((appointment) => (
                  <Row
                    key={appointment.id}
                    appointment={appointment}
                    thresholds={thresholds}
                    inCallList={callListIds.has(appointment.id)}
                    onSelect={onSelect}
                    onStatusChange={onStatusChange}
                  />
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="space-y-2 lg:hidden">
            {appointments.map((appointment) => (
              <li key={appointment.id}>
                <Card
                  appointment={appointment}
                  inCallList={callListIds.has(appointment.id)}
                  onSelect={onSelect}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Th({ children, className = "" }) {
  return (
    <th scope="col" className={`eyebrow px-4 py-2.5 font-normal ${className}`}>
      {children}
    </th>
  );
}

function Row({ appointment, thresholds, inCallList, onSelect, onStatusChange }) {
  return (
    <tr
      className={`border-b border-rule-soft last:border-0 hover:bg-surface-sunk/45 ${
        inCallList ? "bg-risk-high-soft/25" : ""
      }`}
    >
      <td className="tabular px-4 py-3 whitespace-nowrap">
        {formatTime(appointment.appointmentAt)}
      </td>
      <td className="px-4 py-3">
        <span className="font-medium">{appointment.patientInitials}</span>
        <span className="tabular block text-[11px] text-ink-faint">
          {appointment.patientRef}
        </span>
      </td>
      <td className="px-4 py-3">
        <span className="block">{appointment.specialty}</span>
        <span className="block text-xs text-ink-faint">
          {appointment.clinic} · {appointment.doctor}
        </span>
      </td>
      <td className="tabular px-4 py-3 text-xs text-ink-soft">
        {appointment.leadDays === 0 ? "same day" : `${appointment.leadDays} days ahead`}
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className={`tabular w-9 text-right font-medium ${tierOf(appointment.riskTier).text}`}>
            {appointment.riskScore}%
          </span>
          <RiskMeter
            score={appointment.riskScore}
            tier={appointment.riskTier}
            thresholds={thresholds}
          />
          <RiskBadge tier={appointment.riskTier} size="sm" />
        </div>
      </td>
      <td className="px-4 py-3">
        <StatusControl appointment={appointment} onStatusChange={onStatusChange} />
      </td>
      <td className="px-2 py-3">
        <button
          type="button"
          onClick={() => onSelect(appointment)}
          className="rounded-md p-2 hover:bg-surface-sunk"
          aria-label={`Open details for appointment ${appointment.id}`}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </td>
    </tr>
  );
}

function Card({ appointment, inCallList, onSelect }) {
  const t = tierOf(appointment.riskTier);
  return (
    <button
      type="button"
      onClick={() => onSelect(appointment)}
      className={`w-full rounded-card border bg-surface p-3.5 text-left ${
        inCallList ? "border-risk-high/35" : "border-rule"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2">
            <span className="tabular font-medium">
              {formatTime(appointment.appointmentAt)}
            </span>
            <span className="truncate text-sm">{appointment.patientInitials}</span>
          </p>
          <p className="mt-0.5 truncate text-xs text-ink-soft">
            {appointment.specialty} · {appointment.clinic}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <span className={`tabular block text-xl font-medium ${t.text}`}>
            {appointment.riskScore}%
          </span>
          <RiskBadge tier={appointment.riskTier} size="sm" />
        </div>
      </div>

      <p className="mt-2.5 border-t border-rule-soft pt-2.5 text-xs text-ink-soft">
        {t.action}
        {appointment.contactStatus !== "none" ? (
          <span className="ml-2 font-medium text-ink">
            · {CONTACT_STATUSES[appointment.contactStatus].short}
          </span>
        ) : null}
      </p>
    </button>
  );
}

/**
 * The manual log. Staff record what they did; nothing here contacts anyone
 * or changes the appointment.
 */
export function StatusControl({ appointment, onStatusChange, size = "sm" }) {
  const options = [
    { key: "reminded", icon: MessageSquare, label: "Reminder sent" },
    { key: "called", icon: Phone, label: "Called" },
    { key: "confirmed", icon: Check, label: "Confirmed" },
  ];

  return (
    <div className="flex gap-1" role="group" aria-label="Log what you did">
      {options.map(({ key, icon: Icon, label }) => {
        const active = appointment.contactStatus === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            title={label}
            onClick={(event) => {
              event.stopPropagation();
              onStatusChange(appointment.id, active ? "none" : key);
            }}
            className={`flex items-center justify-center rounded-md border ${
              size === "lg" ? "min-h-10 flex-1 gap-2 px-3 text-sm" : "size-8"
            } ${
              active
                ? "border-theatre bg-theatre text-paper"
                : "border-rule text-ink-soft hover:bg-surface-sunk"
            }`}
          >
            <Icon size={14} aria-hidden="true" />
            {size === "lg" ? label : <span className="sr-only">{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
