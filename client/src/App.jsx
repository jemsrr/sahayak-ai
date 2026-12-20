import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router';
import AppLayout from './components/AppLayout.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { PageLoader } from './components/ui.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import AISettingsPage from './pages/AISettingsPage.jsx';
import { LoginPage, RegisterPage } from './pages/AuthPages.jsx';
import BotDetailPage from './pages/BotDetailPage.jsx';
import BotsPage from './pages/BotsPage.jsx';
import InboxPage from './pages/InboxPage.jsx';
import OverviewPage from './pages/OverviewPage.jsx';

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (user) return <Navigate to="/" replace />;
  return children;
}

function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <p className="text-sm font-semibold text-indigo-600">404</p>
      <h1 className="mt-2 text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-4 text-sm font-medium text-indigo-600 hover:underline">
        Back to the dashboard
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
            <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
            <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
              <Route index element={<OverviewPage />} />
              <Route path="bots" element={<BotsPage />} />
              <Route path="bots/:botId" element={<BotDetailPage />} />
              <Route path="inbox" element={<InboxPage />} />
              <Route path="inbox/:conversationId" element={<InboxPage />} />
              <Route path="settings/ai" element={<AISettingsPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
