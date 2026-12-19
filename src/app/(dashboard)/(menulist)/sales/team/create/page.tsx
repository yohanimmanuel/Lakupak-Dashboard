'use client';
import { notifySaveSuccess } from '@/components/shared/SaveSuccessToastHost';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, User, Package, Users, FileText, CheckCircle, AlertCircle } from 'lucide-react';
import BasicProfileInfo from '@/components/sales/BasicProfileInfo';
import AssignedProducts from '@/components/sales/AssignedProducts';
import AssignedClients from '@/components/sales/AssignedClients';
import SalesReportTab from '@/components/sales/SalesReportTab';
import { SalesAgent } from '@/components/sales/TeamList';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import { useShowApplyingOverlay } from '@/components/layout/ApplyingOverlay';
import type { SalesAgentFormFill } from '@/lib/lakuAi/salesFormFill';
import {
  PENDING_SALES_AGENT_FILL_EVENT,
  readPendingSalesAgentFill,
  takePendingSalesAgentFill,
} from '@/lib/lakuAi/pendingSalesFill';

type TabId = 'profile' | 'products' | 'clients' | 'report';

const TAB_IDS: TabId[] = ['profile', 'products', 'clients', 'report'];

const TAB_ICONS: Record<TabId, React.ReactNode> = {
  profile: <User className="w-5 h-5" />,
  products: <Package className="w-5 h-5" />,
  clients: <Users className="w-5 h-5" />,
  report: <FileText className="w-5 h-5" />,
};

interface Tab {
  id: TabId;
  label: string;
  icon: React.ReactNode;
  description: string;
}

const CREATE_SALES_AGENT_MUTATION = `
  mutation CreateSalesAgent($userId: Int!, $input: CreateSalesAgentInput!) {
    createSalesAgent(userId: $userId, input: $input) {
      id
      name
      username
      hasPassword
      email
      phone
      role
      status
      avatar
      territory
      teamId
      teamName
    }
  }
`;

export default function CreateSalesAgentPage() {
  const { tAgentForm, translateWizardTab, translateWizardTabDesc } = useSalesTranslations();
  const router = useRouter();
  const user = useUserStore(state => state.user);
  const [activeTab, setActiveTab] = useState<TabId>('profile');
  const [isCreating, setIsCreating] = useState(false);
  const saveInFlightRef = useRef(false);
  
  // Form state
  const [formData, setFormData] = useState<Partial<SalesAgent>>({
    name: '',
    username: '',
    password: '',
    email: '',
    phone: '',
    role: null,
    status: 'active',
    territory: '',
    avatar: undefined,
    favoriteProducts: [],
    productAssignments: [],
    assignedBuyerIds: [],
    assignedClients: [],
    salesTargets: [],
  });

  // Tab completion status
  const [tabCompletion, setTabCompletion] = useState({
    profile: false,
    products: false,
    clients: false,
    report: false,
  });

  const tabs: Tab[] = TAB_IDS.map((id) => ({
    id,
    label: translateWizardTab(id),
    icon: TAB_ICONS[id],
    description: translateWizardTabDesc(id),
  }));

  const handleFormChange = useCallback((updates: Partial<SalesAgent>) => {
    setFormData(prev => ({ ...prev, ...updates }));
  }, []);

  const [aiApplying, setAiApplying] = useState(false);
  const applySeqRef = useRef(0);
  useShowApplyingOverlay(aiApplying, tAgentForm('applyingFill'));

  const applyAgentFill = useCallback(async (fill: SalesAgentFormFill) => {
    const seq = ++applySeqRef.current;
    setAiApplying(true);
    await new Promise((resolve) => window.setTimeout(resolve, 700));
    if (seq !== applySeqRef.current) return;
    setFormData((prev) => ({
      ...prev,
      name: fill.name || prev.name,
      username: fill.username || prev.username,
      ...(fill.password ? { password: fill.password } : {}),
      email: fill.email || prev.email,
      phone: fill.phone || prev.phone,
      role: fill.role || prev.role,
      status: fill.status || prev.status || 'active',
      territory: fill.territory || prev.territory,
      sex: fill.sex || prev.sex,
      bio: fill.bio || prev.bio,
      ...(fill.products.length
        ? {
            productAssignments: fill.products.map((product) => ({
              productId: product.productId,
              productDbId: product.productDbId,
              name: product.name,
              variantScope: product.variantScope,
              variantOptionIds: product.variantOptionIds,
            })),
          }
        : {}),
      ...(fill.clients.length
        ? {
            assignedBuyerIds: fill.clients.map((client) => client.buyerId),
            assignedClients: fill.clients.map((client) => ({
              buyerId: client.buyerId,
              storeName: client.storeName,
              owner: client.owner,
            })),
          }
        : {}),
      ...(fill.targets.length
        ? {
            salesTargets: fill.targets.map((target) => ({
              period: target.period,
              goal: target.goal,
              achieved: 0,
              unitsSold: 0,
            })),
          }
        : {}),
    }));
    if (fill.openTab) setActiveTab(fill.openTab);
    else if (fill.products.length) setActiveTab('products');
    else if (fill.clients.length) setActiveTab('clients');
    else if (fill.targets.length) setActiveTab('report');
    else setActiveTab('profile');
    setAiApplying(false);
  }, []);

  useEffect(() => {
    const applyPending = () => {
      const pending = readPendingSalesAgentFill();
      if (!pending) return;
      const taken = takePendingSalesAgentFill();
      if (taken) void applyAgentFill(taken);
    };
    applyPending();
    window.addEventListener(PENDING_SALES_AGENT_FILL_EVENT, applyPending);
    return () => window.removeEventListener(PENDING_SALES_AGENT_FILL_EVENT, applyPending);
  }, [applyAgentFill]);

  const handleTabCompletion = useCallback((tabId: TabId, isComplete: boolean) => {
    setTabCompletion(prev => {
      // Only update if the value actually changed to prevent infinite loops
      if (prev[tabId] === isComplete) return prev;
      return { ...prev, [tabId]: isComplete };
    });
  }, []);

  const validateForm = (): boolean => {
    return Boolean(
      formData.name?.trim() &&
      formData.username?.trim() &&
      formData.password?.trim()
    );
  };

  const isReadyToCreate = validateForm();

  const handleSave = async () => {
    if (saveInFlightRef.current) return;
    if (!isReadyToCreate) {
      alert(tAgentForm('validation.completeBeforeCreate'));
      return;
    }

    if (!user?.id) {
      alert(tAgentForm('validation.notAuthenticated'));
      return;
    }

    saveInFlightRef.current = true;
    setIsCreating(true);
    try {
      const salesTargets = (formData.salesTargets || [])
        .filter((target) => target.period?.trim() && (target.goal ?? 0) > 0)
        .map((target) => ({
          period: target.period,
          goal: target.goal,
          achieved: target.achieved || 0,
          unitsSold: target.unitsSold || 0,
        }));

      const assignedBuyerIds = formData.assignedBuyerIds?.length
        ? formData.assignedBuyerIds
        : null;

      const productAssignments = (formData.productAssignments || [])
        .filter((pa) => pa.productDbId != null)
        .map((pa) => ({
          productId: pa.productId,
          productDbId: pa.productDbId as number,
          variantScope: pa.variantScope,
          variantOptionIds:
            pa.variantScope === 'entire' ? [] : pa.variantOptionIds,
        }));

      const result = await fetchGraphQL<{
        createSalesAgent: SalesAgent;
      }>(CREATE_SALES_AGENT_MUTATION, {
        userId: user.id,
        input: {
          name: formData.name!,
          username: formData.username!.trim(),
          password: formData.password!,
          email: formData.email?.trim() || null,
          phone: formData.phone?.trim() || null,
          role: formData.role || null,
          status: formData.status || 'active',
          avatar: formData.avatar || null,
          territory: formData.territory || null,
          bio: formData.bio || null,
          sex: formData.sex || null,
          teamId: formData.teamId || null,
          salesTargets: salesTargets.length > 0 ? salesTargets : null,
          productAssignments:
            productAssignments.length > 0 ? productAssignments : null,
          assignedBuyerIds,
        },
      });

      if (result.createSalesAgent) {
        notifySaveSuccess('Sales agent has been created successfully.');
        router.push('/sales/team');
      }
    } catch (error) {
      console.error('Error creating agent:', error);
      alert(error instanceof Error ? error.message : tAgentForm('alerts.createFailed'));
    } finally {
      saveInFlightRef.current = false;
      setIsCreating(false);
    }
  };

  const handleCancel = () => {
    router.push('/sales/team');
  };

  const renderActiveComponent = () => {
    const commonProps = {
      formData,
      onFormChange: handleFormChange,
      onTabCompletion: handleTabCompletion,
      mode: 'create' as const,
    };

    switch (activeTab) {
      case 'profile':
        return <BasicProfileInfo {...commonProps} />;
      case 'products':
        return <AssignedProducts {...commonProps} />;
      case 'clients':
        return <AssignedClients {...commonProps} />;
      case 'report':
        return <SalesReportTab {...commonProps} />;
      default:
        return <BasicProfileInfo {...commonProps} />;
    }
  };

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col space-y-4 bg-gradient-to-b from-gray-50 to-white p-4">
      {/* Header */}
      <div className="flex min-w-0 flex-col gap-3 @5xl/main:flex-row @5xl/main:items-start @5xl/main:justify-between">
        <div className="flex min-w-0 flex-col gap-3 @3xl/main:flex-row @3xl/main:items-start">
          <button
            type="button"
            onClick={handleCancel}
            className="flex w-full shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-800 @3xl/main:w-auto @3xl/main:justify-start"
          >
            <ArrowLeft className="h-4 w-4" />
            {tAgentForm('backToTeam')}
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold text-black">{tAgentForm('createTitle')}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${tabCompletion.profile ? 'bg-green-500' : 'bg-gray-300'}`} />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.profile')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${tabCompletion.products ? 'bg-green-500' : 'bg-gray-300'}`} />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.products')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${tabCompletion.clients ? 'bg-green-500' : 'bg-gray-300'}`} />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.clients')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${tabCompletion.report ? 'bg-green-500' : 'bg-gray-300'}`} />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.report')}</span>
              </div>
              {!isReadyToCreate && (
                <div className="flex items-center gap-1 text-amber-600">
                  <AlertCircle className="h-3 w-3" />
                  <span className="text-xs">{tAgentForm('completeRequiredFields')}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={isCreating || !isReadyToCreate}
          className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition @4xl/main:w-auto ${
            isReadyToCreate && !isCreating
              ? 'bg-[#0a61d7] text-white hover:bg-[#084ba6]'
              : 'cursor-not-allowed bg-gray-300 text-gray-500'
          }`}
        >
          {isCreating ? (
            <>
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
              {tAgentForm('creating')}
            </>
          ) : (
            <>
              <CheckCircle className="h-4 w-4" />
              {tAgentForm('createAgent')}
            </>
          )}
        </button>
      </div>

      {/* Tab Navigation */}
      <div className="rounded-lg border border-[#e6e6e6] bg-white p-1">
        <div className="flex flex-col gap-1 @5xl/main:flex-row">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-1 items-center justify-center gap-3 rounded-md px-4 py-3 text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#0a61d7] text-white'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-black'
              }`}
            >
              {tab.icon}
              <div className="min-w-0 text-left">
                <div>{tab.label}</div>
                <div className={`text-xs ${
                  activeTab === tab.id ? 'text-white/80' : 'text-gray-400'
                }`}>
                  {tab.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Content Area */}
      <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
        {renderActiveComponent()}
      </div>
    </div>
  );
}

