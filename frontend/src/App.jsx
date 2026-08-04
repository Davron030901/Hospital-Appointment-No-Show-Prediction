import { Route, Routes } from "react-router-dom";

import { AppShell } from "./components/AppShell";
import { CheckPage } from "./routes/CheckPage";
import { ModelPage } from "./routes/ModelPage";
import { SchedulePage } from "./routes/SchedulePage";

export default function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<SchedulePage />} />
        <Route path="/check" element={<CheckPage />} />
        <Route path="/model" element={<ModelPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AppShell>
  );
}

function NotFound() {
  return (
    <div className="rounded-card border border-rule bg-surface px-6 py-16 text-center">
      <h1 className="text-lg">That page doesn&rsquo;t exist</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Use the navigation to get back to the schedule.
      </p>
    </div>
  );
}
