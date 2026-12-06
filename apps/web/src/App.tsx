import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LandingPage } from './pages/LandingPage';
import { CustomerMenuPage } from './pages/customer/CustomerMenuPage';
import { StaffLoginPage } from './pages/auth/StaffLoginPage';
import { ManagerDashboardPage } from './pages/manager/ManagerDashboardPage';
import { KitchenDashboardPage } from './pages/kitchen/KitchenDashboardPage';
import { OwnerDashboardPage } from './pages/owner/OwnerDashboardPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      refetchOnWindowFocus: true,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/menu" element={<CustomerMenuPage />} />
          <Route path="/login" element={<StaffLoginPage />} />
          <Route path="/manager" element={<ManagerDashboardPage />} />
          <Route path="/kitchen" element={<KitchenDashboardPage />} />
          <Route path="/owner" element={<OwnerDashboardPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
