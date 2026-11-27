import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { NexusDataProvider } from "./lib/NexusDataContext";
import { FocusProvider } from "./lib/FocusContext";
import { initializeTheme, ThemeProvider } from "./lib/ThemeContext";
import "./styles.css";
import "./polish.css";
import "./interface.css";
import "./theme.css";

// Load only the requested window; the desktop strip does not need the workbench.
const App = lazy(() => import("./App").then(module => ({ default: module.App })));
const OverlayApp = lazy(() => import("./OverlayApp").then(module => ({ default: module.OverlayApp })));
const SyncAgent = lazy(() => import("./SyncAgent").then(module => ({ default: module.SyncAgent })));
const QuickCapture = lazy(() => import("./QuickCapture").then(module => ({ default: module.QuickCapture })));

const root = document.getElementById("root");
if (!root) throw new Error("Renderer root was not found");

const surface=new URLSearchParams(window.location.search).get('surface');
const isOverlay = surface === "overlay";
document.documentElement.dataset.surface = surface === "quick-capture" ? "quick-capture" : isOverlay ? "overlay" : "studio";
initializeTheme();

if (surface === "quick-capture") createRoot(root).render(<Suspense fallback={null}><QuickCapture /></Suspense>);
else if (surface === "sync") createRoot(root).render(<Suspense fallback={null}><SyncAgent /></Suspense>);
else createRoot(root).render(
  <StrictMode>
    <ThemeProvider overlay={isOverlay}>
    <NexusDataProvider>
    <FocusProvider>
      <Suspense fallback={isOverlay ? null : <div role="status" className="workspace-loading">正在打开…</div>}>
        {isOverlay ? <OverlayApp /> : <App />}
      </Suspense>
    </FocusProvider>
    </NexusDataProvider>
    </ThemeProvider>
  </StrictMode>
);
