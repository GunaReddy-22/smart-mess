import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StudentPortalPage } from './pages/student/StudentPortalPage';
import { VendorScannerPage } from './pages/vendor/VendorScannerPage';
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminStudentsPage } from './pages/admin/AdminStudentsPage';
import { AdminRosterUploadPage } from './pages/admin/AdminRosterUploadPage';
import { AdminMealTimingsPage } from './pages/admin/AdminMealTimingsPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminAuditLogPage } from './pages/admin/AdminAuditLogPage';
import { AdminVendorsPage } from './pages/admin/AdminVendorsPage';
import { AdminRebatesPage } from './pages/admin/AdminRebatesPage';
import { AdminOperationsPage } from './pages/admin/AdminOperationsPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/student" replace />} />
        <Route path="/student" element={<StudentPortalPage />} />
        <Route path="/vendor" element={<VendorScannerPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin/overview" element={<AdminOverviewPage />} />
        <Route path="/admin/students" element={<AdminStudentsPage />} />
        <Route path="/admin/vendors" element={<AdminVendorsPage />} />
        <Route path="/admin/rebates" element={<AdminRebatesPage />} />
        <Route path="/admin/operations" element={<AdminOperationsPage />} />
        <Route path="/admin/roster" element={<AdminRosterUploadPage />} />
        <Route path="/admin/timings" element={<AdminMealTimingsPage />} />
        <Route path="/admin/reports" element={<AdminReportsPage />} />
        <Route path="/admin/audit" element={<AdminAuditLogPage />} />
        <Route path="/admin" element={<Navigate to="/admin/overview" replace />} />
        <Route path="*" element={<Navigate to="/student" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
