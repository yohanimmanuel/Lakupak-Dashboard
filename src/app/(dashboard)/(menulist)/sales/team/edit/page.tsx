'use client';
import { notifySaveSuccess } from '@/components/shared/SaveSuccessToastHost';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, User, Package, Users, FileText, CheckCircle, AlertCircle } from 'lucide-react';
import BasicProfileInfo from '@/components/sales/BasicProfileInfo';
import AssignedProducts from '@/components/sales/AssignedProducts';
import AssignedClients from '@/components/sales/AssignedClients';
import SalesReportTab from '@/components/sales/SalesReportTab';
import { SalesAgent } from '@/components/sales/TeamList';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import { SkeletonWizardPage } from '@/components/skeleton/SkeletonWizardPage';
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

export default function EditSalesAgentPage() {
  const { tAgentForm, translateWizardTab, translateWizardTabDesc } = useSalesTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const agentId = searchParams?.get('id') ?? null;
  
  const [activeTab, setActiveTab] = useState<TabId>('profile');
  const [isSaving, setIsSaving] = useState(false);
  const saveInFlightRef = useRef(false);
  const [loading, setLoading] = useState(true);
  
  const user = useUserStore(state => state.user);

  // Form state
  const [formData, setFormData] = useState<Partial<SalesAgent>>({
    name: '',
    username: '',
    password: '',
    hasPassword: false,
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

  const tabs: Tab[] = TAB_IDS.map((id) => ({
    id,
    label: translateWizardTab(id),
    icon: TAB_ICONS[id],
    description: translateWizardTabDesc(id),
  }));

  const GET_SALES_AGENT_QUERY = `
    query GetSalesAgent($userId: Int!, $id: String!) {
      salesAgent(userId: $userId, id: $id) {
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
        bio
        sex
        teamId
        teamName
        favoriteProducts {
          productId
          productDbId
          name
          productType
          brand
          images
          sellingPrice
          variantScope
          variantOptionIds
        }
        salesTargets {
          id
          period
          goal
          achieved
          unitsSold
        }
        assignedClients {
          buyerId
          storeName
          owner
        }
      }
    }
  `;

  // Fetch agent data
  useEffect(() => {
    if (!agentId || !user?.id) {
      if (!agentId) router.push('/sales/team');
      return;
    }

    const fetchAgent = async () => {
      setLoading(true);
      try {
        const data = await fetchGraphQL<{
          salesAgent: SalesAgent | null;
        }>(GET_SALES_AGENT_QUERY, {
          userId: user.id,
          id: agentId,
        });

        if (!data.salesAgent) {
          alert(tAgentForm('alerts.notFound'));
          router.push('/sales/team');
          return;
        }

        const favorites = data.salesAgent.favoriteProducts || [];
        setFormData({
          id: data.salesAgent.id,
          name: data.salesAgent.name,
          username: data.salesAgent.username || '',
          hasPassword: Boolean(data.salesAgent.hasPassword),
          password: '',
          email: data.salesAgent.email,
          phone: data.salesAgent.phone,
          role: data.salesAgent.role,
          status: data.salesAgent.status,
          territory: data.salesAgent.territory,
          avatar: data.salesAgent.avatar,
          bio: data.salesAgent.bio,
          sex: data.salesAgent.sex,
          teamId: data.salesAgent.teamId,
          teamName: data.salesAgent.teamName,
          favoriteProducts: favorites,
          productAssignments: favorites.map((fp) => ({
            productId: fp.productId,
            productDbId: fp.productDbId,
            variantScope:
              ((fp as { variantScope?: string }).variantScope as 'entire' | 'specific') ||
              'entire',
            variantOptionIds: (fp as { variantOptionIds?: number[] }).variantOptionIds || [],
            name: fp.name,
            productType: fp.productType,
            brand: fp.brand,
            images: fp.images,
            sellingPrice:
              typeof fp.sellingPrice === 'string'
                ? Number(fp.sellingPrice)
                : fp.sellingPrice,
          })),
          salesTargets: data.salesAgent.salesTargets || [],
          assignedClients: data.salesAgent.assignedClients || [],
          assignedBuyerIds: (data.salesAgent.assignedClients || []).map((c) => c.buyerId),
        });
      } catch (error) {
        console.error('Error fetching agent:', error);
        alert(error instanceof Error ? error.message : tAgentForm('alerts.loadFailed'));
        router.push('/sales/team');
      } finally {
        setLoading(false);
      }
    };

    fetchAgent();
    // router is stable, only need agentId and user?.id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, user?.id]);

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
    setAiApplying(false);
  }, []);

  useEffect(() => {
    if (loading) return;
    const applyPending = () => {
      const pending = readPendingSalesAgentFill();
      if (!pending) return;
      const taken = takePendingSalesAgentFill();
      if (taken) void applyAgentFill(taken);
    };
    applyPending();
    window.addEventListener(PENDING_SALES_AGENT_FILL_EVENT, applyPending);
    return () => window.removeEventListener(PENDING_SALES_AGENT_FILL_EVENT, applyPending);
  }, [applyAgentFill, loading]);

  const handleTabCompletion = useCallback((_tabId: TabId, _isComplete: boolean) => {}, []);

  const validateForm = (): boolean => {
    return Boolean(formData.name?.trim() && formData.username?.trim());
  };

  const isReadyToSave = validateForm();

  const UPDATE_SALES_AGENT_MUTATION = `
    mutation UpdateSalesAgent($userId: Int!, $input: UpdateSalesAgentInput!) {
      updateSalesAgent(userId: $userId, input: $input) {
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

  const handleSave = async () => {
    if (saveInFlightRef.current) return;
    if (!isReadyToSave) {
      alert(tAgentForm('validation.completeBeforeSave'));
      return;
    }

    if (!user?.id || !agentId) {
      alert(tAgentForm('validation.notAuthenticatedOrMissingId'));
      return;
    }

    saveInFlightRef.current = true;
    setIsSaving(true);
    try {
      const salesTargets = (formData.salesTargets || [])
        .filter((target) => target.period?.trim() && (target.goal ?? 0) > 0)
        .map((target) => {
          const targetData: {
            id?: string;
            period: string;
            goal: number;
            achieved: number;
            unitsSold: number;
          } = {
            period: target.period,
            goal: target.goal,
            achieved: target.achieved || 0,
            unitsSold: target.unitsSold || 0,
          };
          if (target.id) {
            targetData.id = target.id;
          }
          return targetData;
        });

      const assignedBuyerIds = formData.assignedBuyerIds ?? [];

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
        updateSalesAgent: SalesAgent;
      }>(UPDATE_SALES_AGENT_MUTATION, {
        userId: user.id,
        input: {
          id: agentId,
          name: formData.name,
          username: formData.username?.trim() || null,
          ...(formData.password ? { password: formData.password } : {}),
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
            productAssignments.length > 0 ? productAssignments : [],
          assignedBuyerIds,
        },
      });

      if (result.updateSalesAgent) {
        notifySaveSuccess('Sales agent has been updated successfully.');
        router.push(`/sales/team/details?id=${agentId}`);
      }
    } catch (error) {
      console.error('Error updating agent:', error);
      alert(error instanceof Error ? error.message : tAgentForm('alerts.updateFailed'));
    } finally {
      saveInFlightRef.current = false;
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    if (agentId) {
      router.push(`/sales/team/details?id=${agentId}`);
    } else {
      router.push('/sales/team');
    }
  };

  const renderActiveComponent = () => {
    const commonProps = {
      formData,
      onFormChange: handleFormChange,
      onTabCompletion: handleTabCompletion,
      mode: 'edit' as const,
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

  if (loading) {
    return <SkeletonWizardPage tabs={3} actions={1} />;
  }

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
            {tAgentForm('backToDetails')}
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold text-black">{tAgentForm('editTitle')}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-green-500" />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.profile')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-green-500" />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.products')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-green-500" />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.clients')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-green-500" />
                <span className="text-xs text-gray-600">{tAgentForm('statusIndicators.report')}</span>
              </div>
              {!isReadyToSave && (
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
          disabled={isSaving || !isReadyToSave}
          className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition @4xl/main:w-auto ${
            isReadyToSave && !isSaving
              ? 'bg-[#0a61d7] text-white hover:bg-[#084ba6]'
              : 'cursor-not-allowed bg-gray-300 text-gray-500'
          }`}
        >
          {isSaving ? (
            <>
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
              {tAgentForm('saving')}
            </>
          ) : (
            <>
              <CheckCircle className="h-4 w-4" />
              {tAgentForm('saveChanges')}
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

