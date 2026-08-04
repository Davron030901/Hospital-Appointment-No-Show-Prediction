import { useEffect, useRef } from "react";
import { X } from "lucide-react";

import { RiskScore } from "./RiskBadge";
import { StatusControl } from "./AppointmentList";
import { CONTACT_STATUSES, factorWeight, phraseFactor, tierOf } from "../lib/risk";
import { formatLongDay, formatTime } from "../lib/format";
import { DISCLAIMER } from "../api/client";

/**
 * One appointment in full.
 *
 * A right drawer on desktop keeps the schedule visible behind it, so staff
 * do not lose their place in the list. On a phone it becomes a bottom sheet.
 */
export function AppointmentDetail({ appointment, onClose, onStatusChange }) {
  const panelRef = useRef(null);

  useEffect(() => {
    if (!appointment) return;
    const onKeyDown = (event) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKeyDown);
    panelRef.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [appointment, onClose]);

  if (!appointment) return null;

  const t = tierOf(appointment.riskTier);

  return (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="Close details"
        onClick={onClose}
        className="absolute inset-0 bg-ink/35"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-title"
        tabIndex={-1}
        className="animate-slide-up sm:animate-slide-in absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-2xl bg-surface sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-[27rem] sm:rounded-none sm:border-l sm:border-rule"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-rule bg-surface px-5 pt-5 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">{appointment.id}</p>
              <h2 id="detail-title" className="mt-1 text-lg">
                {appointment.patientInitials} · {appointment.specialty}
              </h2>
              <p className="mt-0.5 text-sm text-ink-soft">
                {formatLongDay(appointment.appointmentAt)} at{" "}
                <span className="tabular">{formatTime(appointment.appointmentAt)}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-2 hover:bg-surface-sunk"
              aria-label="Close details"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="space-y-6 px-5 py-5">
          {/* Risk */}
          <section className={`rounded-card border ${t.border}/25 ${t.bg} p-4`}>
            <RiskScore score={appointment.riskScore} tier={appointment.riskTier} />
            <p className="mt-1 text-sm text-ink-soft">{t.blurb}</p>
            <p className="mt-3 border-t border-ink/8 pt-3 text-sm font-medium">
              Suggested: {t.action}
            </p>
          </section>

          {/* Why */}
          <section>
            <h3 className="text-sm font-semibold">What drives this score</h3>
            <p className="mt-0.5 text-xs text-ink-soft">
              The strongest patterns behind this estimate, largest first.
            </p>
            <ul className="mt-3 space-y-2.5">
              {appointment.topFactors.map((factor) => {
                const raises = factor.direction === "increases";
                return (
                  <li key={factor.feature}>
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm">{phraseFactor(factor)}</p>
                      <span
                        className={`shrink-0 text-[11px] font-medium ${
                          raises ? "text-risk-high" : "text-risk-low"
                        }`}
                      >
                        {raises ? "raises" : "lowers"}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 w-full rounded-full bg-surface-sunk">
                      <div
                        className={`h-full rounded-full ${
                          raises ? "bg-risk-high" : "bg-risk-low"
                        }`}
                        style={{
                          width: `${factorWeight(factor, appointment.topFactors) * 100}%`,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Log */}
          <section>
            <h3 className="text-sm font-semibold">Log what you did</h3>
            <p className="mt-0.5 text-xs text-ink-soft">
              Recorded here only. Nothing is sent and the appointment is unchanged.
            </p>
            <div className="mt-3">
              <StatusControl
                appointment={appointment}
                onStatusChange={onStatusChange}
                size="lg"
              />
            </div>
            <p className="mt-2 text-xs text-ink-faint">
              Current: {CONTACT_STATUSES[appointment.contactStatus].label}
            </p>
          </section>

          {/* Context */}
          <section>
            <h3 className="text-sm font-semibold">Appointment details</h3>
            <dl className="mt-3 divide-y divide-rule-soft border-t border-rule-soft text-sm">
              <Detail label="Clinic" value={appointment.clinic} />
              <Detail label="Doctor" value={appointment.doctor} />
              <Detail label="Neighbourhood" value={appointment.neighbourhood} />
              <Detail
                label="Booked"
                value={`${formatLongDay(appointment.scheduledAt)} · ${
                  appointment.leadDays === 0
                    ? "same day"
                    : `${appointment.leadDays} days ahead`
                }`}
              />
              <Detail label="Age" value={`${appointment.age}`} mono />
              <Detail
                label="Attendance history"
                value={
                  appointment.priorAppointments === 0
                    ? "First appointment on file"
                    : `${appointment.priorNoShows} missed of ${appointment.priorAppointments}`
                }
              />
              <Detail
                label="Reminder"
                value={appointment.smsReceived ? "Already sent" : "Not sent yet"}
              />
            </dl>
          </section>

          <p className="border-t border-rule-soft pt-4 text-xs text-ink-faint">
            {DISCLAIMER}
          </p>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value, mono = false }) {
  return (
    <div className="flex justify-between gap-4 py-2.5">
      <dt className="text-ink-soft">{label}</dt>
      <dd className={`text-right ${mono ? "tabular" : ""}`}>{value}</dd>
    </div>
  );
}
