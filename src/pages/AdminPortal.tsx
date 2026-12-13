import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CalendarClock,
  CheckSquare,
  ChevronRight,
  ClipboardList,
  CreditCard,
  ExternalLink,
  FileCheck2,
  FileText,
  FolderTree,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { DeccanLogo } from '../components/DeccanLogo.tsx';
import { AuthGate } from '../components/crm/AuthGate.tsx';
import { CustomersModule } from '../components/crm/CustomersModule.tsx';
import { DashboardModule } from '../components/crm/DashboardModule.tsx';
import { InventoryModule } from '../components/crm/InventoryModule.tsx';
import { InvoicesPaymentsModule } from '../components/crm/InvoicesPaymentsModule.tsx';
import { LeadsModule } from '../components/crm/LeadsModule.tsx';
import { OperationsModule } from '../components/crm/OperationsModule.tsx';
import { ProductsModule } from '../components/crm/ProductsModule.tsx';
import { QuotationsOrdersModule } from '../components/crm/QuotationsOrdersModule.tsx';
import { ReportsModule } from '../components/crm/ReportsModule.tsx';
import { SuppliersPurchasesModule } from '../components/crm/SuppliersPurchasesModule.tsx';
import { SystemModule } from '../components/crm/SystemModule.tsx';
import { adminFetch, apiFetch, getAuthToken, setAuthToken } from '../lib/api.ts';
import type { PdfBusinessProfile } from '../lib/pdf.ts';
import type { AuthUser } from '../types/index.ts';

interface AdminPortalProps {
  isDirectBypass?: boolean;
  initialGatePass?: string | null;
  onNavigate: (path: string) => void;
}

interface NavItem {
  key: string;
  label: string;
  group: string;
  permission?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', group: 'OVERVIEW', permission: 'dashboard.view', icon: LayoutDashboard },
  { key: 'leads', label: 'Leads', group: 'CRM', permission: 'leads.manage', icon: ClipboardList },
  { key: 'customers', label: 'Customers', group: 'CRM', permission: 'customers.manage', icon: Users },
  { key: 'followups', label: 'Follow-ups', group: 'CRM', permission: 'followups.manage', icon: CalendarClock },
  { key: 'communications', label: 'Communications', group: 'CRM', permission: 'followups.manage', icon: MessageSquare },
  { key: 'products', label: 'Products', group: 'CATALOGUE', permission: 'products.manage', icon: Package },
  { key: 'categories', label: 'Categories', group: 'CATALOGUE', permission: 'products.manage', icon: FolderTree },
  { key: 'inventory', label: 'Stock Overview', group: 'INVENTORY', permission: 'inventory.manage', icon: Boxes },
  { key: 'movements', label: 'Stock Movements', group: 'INVENTORY', permission: 'inventory.manage', icon: ArrowDownUp },
  { key: 'suppliers', label: 'Suppliers', group: 'INVENTORY', permission: 'suppliers.manage', icon: Building2 },
  { key: 'purchases', label: 'Purchases', group: 'INVENTORY', permission: 'suppliers.manage', icon: ShoppingCart },
  { key: 'quotations', label: 'Quotations', group: 'SALES', permission: 'quotations.manage', icon: FileText },
  { key: 'orders', label: 'Orders', group: 'SALES', permission: 'orders.manage', icon: ShoppingBag },
  { key: 'invoices', label: 'Invoices', group: 'SALES', permission: 'invoices.manage', icon: Receipt },
  { key: 'payments', label: 'Payments', group: 'SALES', permission: 'payments.manage', icon: CreditCard },
  { key: 'tasks', label: 'Tasks', group: 'OPERATIONS', permission: 'followups.manage', icon: CheckSquare },
  { key: 'notifications', label: 'Notifications', group: 'OPERATIONS', icon: Bell },
  { key: 'reports', label: 'Reports', group: 'ANALYTICS', permission: 'reports.view', icon: BarChart3 },
  { key: 'staff', label: 'Staff & Permissions', group: 'SYSTEM', permission: 'staff.manage', icon: UserCog },
  { key: 'audit', label: 'Audit Logs', group: 'SYSTEM', permission: 'audit.view', icon: FileCheck2 },
  { key: 'website', label: 'Website Management', group: 'SYSTEM', permission: 'settings.manage', icon: Globe },
  { key: 'settings', label: 'Settings', group: 'SYSTEM', permission: 'settings.manage', icon: Settings },
];

export const AdminPortal: React.FC<AdminPortalProps> = ({
  isDirectBypass = false,
  initialGatePass = null,
  onNavigate,
}) => {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(Boolean(getAuthToken()));

  const [activeModule, setActiveModule] = useState<string>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [moduleJumpQuery, setModuleJumpQuery] = useState('');

  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [preselectedCustomerId, setPreselectedCustomerId] = useState<number | null>(null);
  const [businessProfile, setBusinessProfile] = useState<PdfBusinessProfile>({
    company_name: 'DECCAN ENTERPRISES',
    business_type: 'Surgical Products Wholesaler',
    tagline: 'Delivering Quality Healthcare Products with Trust.',
    phone: '+91 91753 59798',
    email: 'deccanenterprises.in@gmail.com',
    address:
      'Gut No. 137, Kasturi Park, Shop No. 3, Plot No. 42, Vijayant Nagar, Satara Deolai Parisar, Chhatrapati Sambhajinagar, Maharashtra – 431010, India.',
  });

  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Verify in-memory session on entry
  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }
    adminFetch<{ user: AuthUser }>('/api/auth/me')
      .then((res) => setAuthUser(res.user))
      .catch(() => {
        setAuthToken(null);
        setAuthUser(null);
      })
      .finally(() => setCheckingSession(false));
  }, []);

  const hasPermission = useCallback(
    (perm?: string) => {
      if (!authUser) return false;
      if (!perm) return true;
      return authUser.role_key === 'owner' || authUser.permissions.includes(perm);
    },
    [authUser],
  );

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => hasPermission(item.permission)),
    [hasPermission],
  );

  const filteredNavItems = useMemo(() => {
    const q = moduleJumpQuery.trim().toLowerCase();
    if (!q) return visibleNavItems;
    return visibleNavItems.filter(
      (i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q),
    );
  }, [visibleNavItems, moduleJumpQuery]);

  const groupedNav = useMemo(() => {
    const groups: Array<{ name: string; items: NavItem[] }> = [];
    for (const item of filteredNavItems) {
      let grp = groups.find((g) => g.name === item.group);
      if (!grp) {
        grp = { name: item.group, items: [] };
        groups.push(grp);
      }
      grp.items.push(item);
    }
    return groups;
  }, [filteredNavItems]);

  const refreshUnreadNotifications = useCallback(async () => {
    if (!authUser) return;
    try {
      const res = await adminFetch<{ unreadCount: number }>('/api/admin/notifications');
      setUnreadNotifications(res.unreadCount ?? 0);
    } catch {
      // Ignore silent polling failure
    }
  }, [authUser]);

  const loadBusinessProfile = useCallback(async () => {
    if (!authUser) return;
    try {
      const pub = await apiFetch<{ business: PdfBusinessProfile }>('/api/public/bootstrap');
      let merged: PdfBusinessProfile = { ...pub.business };
      if (authUser.role_key === 'owner' || authUser.permissions.includes('settings.manage')) {
        const priv = await adminFetch<{ business: PdfBusinessProfile }>('/api/admin/settings');
        merged = { ...merged, ...priv.business };
      }
      setBusinessProfile(merged);
    } catch {
      // Keep fallback profile
    }
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;
    refreshUnreadNotifications();
    loadBusinessProfile();
  }, [authUser, refreshUnreadNotifications, loadBusinessProfile]);

  const handleNavigateModule = useCallback(
    (moduleKey: string) => {
      const target = visibleNavItems.find((i) => i.key === moduleKey);
      if (target) {
        setActiveModule(moduleKey);
        setMobileDrawerOpen(false);
      } else {
        notify('Your assigned role does not include access to that module.', true);
      }
    },
    [visibleNavItems, notify],
  );

  const handleLogout = async () => {
    try {
      if (getAuthToken()) {
        await adminFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // Proceed to clear local memory token
    } finally {
      setAuthToken(null);
      setAuthUser(null);
      onNavigate('/');
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FBFD] text-sm text-[#64748B]">
        Verifying CRM session...
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthGate
        isDirectBypass={isDirectBypass}
        initialGatePass={initialGatePass}
        onAuthenticated={(user) => {
          setAuthUser(user);
          setActiveModule('dashboard');
        }}
        onBackToSite={() => onNavigate('/')}
      />
    );
  }

  const activeNav = visibleNavItems.find((i) => i.key === activeModule) ?? visibleNavItems[0];
  const currentKey = activeNav?.key ?? 'notifications';

  const renderSidebarContent = (collapsed: boolean, onCloseDrawer?: () => void) => (
    <div className="flex h-full flex-col bg-[#102A43] text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5 sm:py-4">
        {!collapsed ? <DeccanLogo variant="white" compact /> : <DeccanLogo variant="icon" compact />}
        {onCloseDrawer && (
          <button
            type="button"
            onClick={onCloseDrawer}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="border-b border-white/10 px-3 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={moduleJumpQuery}
              onChange={(e) => setModuleJumpQuery(e.target.value)}
              placeholder="Jump to module..."
              className="w-full rounded-lg border border-white/10 bg-white/5 py-2 pl-8 pr-2.5 text-xs text-white placeholder:text-slate-400 focus:border-[#00B4DB] focus:outline-none lg:py-1.5"
            />
          </div>
        </div>
      )}

      <nav className="scrollbar-transparent min-h-0 flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {groupedNav.map((grp) => (
          <div key={grp.name}>
            {!collapsed && (
              <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                {grp.name}
              </p>
            )}
            <div className="space-y-0.5">
              {grp.items.map((item) => {
                const Icon = item.icon;
                const isActive = currentKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    title={collapsed ? item.label : undefined}
                    onClick={() => handleNavigateModule(item.key)}
                    className={`flex min-h-[44px] lg:min-h-0 w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm lg:text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-[#005EB8] text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && item.key === 'notifications' && unreadNotifications > 0 && (
                      <span className="rounded-md bg-[#EF4444] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                        {unreadNotifications}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-1.5">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="flex min-h-[44px] lg:min-h-0 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm lg:text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <ExternalLink className="h-4 w-4 shrink-0" />
          {!collapsed && <span>View Public Website</span>}
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-[44px] lg:min-h-0 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm lg:text-xs font-medium text-red-300 hover:bg-red-500/20 hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  const renderActiveModule = () => {
    switch (currentKey) {
      case 'dashboard':
        return <DashboardModule onNavigateModule={handleNavigateModule} />;
      case 'leads':
        return (
          <LeadsModule
            onNotify={notify}
            onCreateQuotationForCustomer={(customerId) => {
              setPreselectedCustomerId(customerId);
              handleNavigateModule('quotations');
            }}
          />
        );
      case 'customers':
        return (
          <CustomersModule
            onNotify={notify}
            onCreateQuotationForCustomer={(customerId) => {
              setPreselectedCustomerId(customerId);
              handleNavigateModule('quotations');
            }}
          />
        );
      case 'followups':
        return (
          <OperationsModule
            initialTab="followups"
            onNotify={notify}
            onNotificationsChanged={refreshUnreadNotifications}
          />
        );
      case 'communications':
        return (
          <OperationsModule
            initialTab="communications"
            onNotify={notify}
            onNotificationsChanged={refreshUnreadNotifications}
          />
        );
      case 'tasks':
        return (
          <OperationsModule
            initialTab="tasks"
            onNotify={notify}
            onNotificationsChanged={refreshUnreadNotifications}
          />
        );
      case 'notifications':
        return (
          <OperationsModule
            initialTab="notifications"
            onNotify={notify}
            onNotificationsChanged={refreshUnreadNotifications}
          />
        );
      case 'products':
        return <ProductsModule initialTab="products" onNotify={notify} />;
      case 'categories':
        return <ProductsModule initialTab="categories" onNotify={notify} />;
      case 'inventory':
        return <InventoryModule initialTab="stock" onNotify={notify} />;
      case 'movements':
        return <InventoryModule initialTab="movements" onNotify={notify} />;
      case 'suppliers':
        return <SuppliersPurchasesModule initialTab="suppliers" onNotify={notify} />;
      case 'purchases':
        return <SuppliersPurchasesModule initialTab="purchases" onNotify={notify} />;
      case 'quotations':
        return (
          <QuotationsOrdersModule
            initialTab="quotations"
            preselectedCustomerId={preselectedCustomerId}
            onClearPreselectedCustomer={() => setPreselectedCustomerId(null)}
            businessProfile={businessProfile}
            onNotify={notify}
            onOpenInvoices={() => handleNavigateModule('invoices')}
          />
        );
      case 'orders':
        return (
          <QuotationsOrdersModule
            initialTab="orders"
            preselectedCustomerId={preselectedCustomerId}
            onClearPreselectedCustomer={() => setPreselectedCustomerId(null)}
            businessProfile={businessProfile}
            onNotify={notify}
            onOpenInvoices={() => handleNavigateModule('invoices')}
          />
        );
      case 'invoices':
        return (
          <InvoicesPaymentsModule
            initialTab="invoices"
            businessProfile={businessProfile}
            onNotify={notify}
          />
        );
      case 'payments':
        return (
          <InvoicesPaymentsModule
            initialTab="payments"
            businessProfile={businessProfile}
            onNotify={notify}
          />
        );
      case 'reports':
        return <ReportsModule businessProfile={businessProfile} onNotify={notify} />;
      case 'staff':
        return (
          <SystemModule
            initialTab="staff"
            currentUser={authUser}
            onNotify={notify}
            onBusinessSettingsSaved={loadBusinessProfile}
          />
        );
      case 'audit':
        return (
          <SystemModule
            initialTab="audit"
            currentUser={authUser}
            onNotify={notify}
            onBusinessSettingsSaved={loadBusinessProfile}
          />
        );
      case 'website':
        return (
          <SystemModule
            initialTab="website"
            currentUser={authUser}
            onNotify={notify}
            onBusinessSettingsSaved={loadBusinessProfile}
          />
        );
      case 'settings':
        return (
          <SystemModule
            initialTab="settings"
            currentUser={authUser}
            onNotify={notify}
            onBusinessSettingsSaved={loadBusinessProfile}
          />
        );
      default:
        return (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-10 text-center">
            <ShieldAlert className="mx-auto h-10 w-10 text-[#F59E0B]" />
            <h2 className="mt-3 font-heading text-lg font-semibold text-[#102A43]">Module Restricted</h2>
            <p className="mt-1 text-sm text-[#64748B]">
              You do not have permission to open this workspace section.
            </p>
          </div>
        );
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F8FBFD] text-[#102A43]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(sidebarCollapsed)}</div>
      </aside>

      {/* Mobile & Tablet Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#102A43]/60 backdrop-blur-[1px]" onClick={() => setMobileDrawerOpen(false)} />
          <div className="relative z-10 h-[100dvh] w-72 max-w-[85vw] shadow-2xl">
            {renderSidebarContent(false, () => setMobileDrawerOpen(false))}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white/95 px-3 py-2.5 backdrop-blur-sm sm:gap-4 sm:px-6 sm:py-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#102A43] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="hidden lg:inline-flex rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] hover:text-[#102A43]"
              aria-label="Toggle sidebar"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <div className="flex items-center gap-1.5 text-xs text-[#64748B] min-w-0 truncate">
              <span className="hidden sm:inline font-semibold text-[#102A43]">DECCAN CRM</span>
              <ChevronRight className="hidden sm:inline h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">{activeNav?.group || 'WORKSPACE'}</span>
              <ChevronRight className="hidden md:inline h-3.5 w-3.5 shrink-0" />
              <span className="font-heading text-sm sm:text-xs font-semibold text-[#005EB8] truncate">
                {activeNav?.label || 'Module'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigateModule('notifications')}
              className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] hover:border-[#005EB8] hover:text-[#005EB8] sm:h-9 sm:w-9"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#EF4444] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] hover:border-red-300 hover:text-[#EF4444] sm:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>

            <div className="hidden sm:flex items-center gap-2.5 border-l border-[#E2E8F0] pl-3">
              <div className="text-right">
                <p className="text-xs font-semibold text-[#102A43] leading-tight">{authUser.full_name}</p>
                <p className="text-[11px] uppercase tracking-wide text-[#005EB8]">
                  {authUser.role_key.replace('_', ' ')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] hover:border-red-300 hover:text-[#EF4444]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Feedback Toast */}
        {toast && (
          <div className="px-3 pt-3 sm:px-6 sm:pt-4">
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
                toast.isError
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <span className="min-w-0 break-words">{toast.msg}</span>
              <button type="button" onClick={() => setToast(null)} className="shrink-0 text-xs font-bold opacity-70 hover:opacity-100">
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Active Module Workspace */}
        <main className="flex-1 p-3.5 sm:p-5 lg:p-6">{renderActiveModule()}</main>
      </div>
    </div>
  );
};
