'use client';
import { notifySaveSuccess } from '@/components/shared/SaveSuccessToastHost';

import React, { useState, useRef, useLayoutEffect, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Edit, Plus, ChevronDown, ChevronRight, Users, User, Trash2, Mail, Phone, ChevronLeft, Filter, X, MapPin, AlertCircle, Loader2 } from 'lucide-react';
import { useUserStore } from '@/store/userStore';
import { formatCurrency, getDefaultCurrency } from '@/utils/currencyUtils';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import { TABLE_PAGE_SIZE, getVisiblePageNumbers } from '@/utils/tablePagination';
import {
  PENDING_SALES_TEAM_FILL_EVENT,
  readPendingSalesTeamFill,
  takePendingSalesTeamFill,
} from '@/lib/lakuAi/pendingSalesFill';
import { useShowApplyingOverlay } from '@/components/layout/ApplyingOverlay';

export interface FavoriteProduct {
  productId: string;
  productDbId?: number; // Database ID for GraphQL mutations
  name: string;
  productType: string;
  brand?: string;
  images?: string[];
  sellingPrice?: string | number;
  variantScope?: 'entire' | 'specific' | string;
  variantOptionIds?: number[];
}

export interface FieldReport {
  id: string;
  date: string;
  location?: string;
  startTime?: string;
  endTime?: string;
  activities?: {
    visits: number;
    customersMet: number;
    productsDemonstrated: number;
    salesMade: number;
  };
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SalesTarget {
  id?: string;
  period: string;
  goal: number;
  achieved: number;
  unitsSold: number;
  createdAt?: string;
  updatedAt?: string;
}

export type SalesAgentProductAssignment = {
  productId: string;
  productDbId?: number;
  variantScope: 'entire' | 'specific';
  variantOptionIds: number[];
  name?: string;
  productType?: string;
  brand?: string | null;
  images?: string[];
  sellingPrice?: number;
};

export type SalesAgentAssignedClient = {
  buyerId: string;
  storeName: string;
  owner: string;
  address?: string;
  avatar?: string | null;
};

export interface SalesAgent {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  status?: 'active' | 'inactive' | null;
  username?: string | null;
  /** Client-only: plaintext password while creating/editing. Never returned from API. */
  password?: string;
  hasPassword?: boolean;
  avatar?: string;
  territory?: string;
  bio?: string;
  sex?: string;
  salesTarget?: number;
  currentSales?: number;
  teamId?: string;
  teamName?: string;
  favoriteProducts?: FavoriteProduct[];
  /** Offer-style product + variant SKU assignments. */
  productAssignments?: SalesAgentProductAssignment[];
  assignedClients?: SalesAgentAssignedClient[];
  assignedClientCount?: number;
  assignedBuyerIds?: string[];
  fieldReports?: FieldReport[];
  salesTargets?: SalesTarget[];
  userId?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface SalesTeam {
  id: string;
  name: string; // Region name (e.g., "Jakarta Team", "Regional Team")
  memberIds: string[]; // IDs of agents in this region
  members: SalesAgent[]; // Populated members for display
}

interface TeamListProps {
  salesAgents?: SalesAgent[];
  salesTeams?: SalesTeam[];
  onCreateAgent?: () => void;
  onViewAgent?: (agent: SalesAgent) => void;
  onEditAgent?: (agent: SalesAgent) => void;
  onDeleteAgent?: (agentId: string) => Promise<void>;
  onEditTeam?: (team: SalesTeam) => void;
  onCreateTeam?: (team: Pick<SalesTeam, 'id' | 'name' | 'memberIds'>) => void;
  onRefresh?: () => void;
}

const tabs = [
  { value: 'individuals' },
  { value: 'teams' },
];

export default function TeamList({
  salesAgents = [],
  salesTeams = [],
  onCreateAgent,
  onViewAgent,
  onEditAgent,
  onDeleteAgent,
  onEditTeam,
  onCreateTeam,
  onRefresh,
}: TeamListProps) {
  const {
    tTeamList,
    tShared,
    translateTeamTab,
    translateRoleFilter,
    translateStatusFilter,
    translateAgentRole,
    translateAgentStatus,
  } = useSalesTranslations();
  const router = useRouter();
  const user = useUserStore(state => state.user);
  const [selectedTab, setSelectedTab] = useState('individuals');
  const [search, setSearch] = useState('');
  const [expandedTeams, setExpandedTeams] = useState<Set<string>>(new Set());
  const [selectedAgents, setSelectedAgents] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const agentsPerPage = TABLE_PAGE_SIZE;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0 });
  const [selectedRole, setSelectedRole] = useState<string>('All Roles');
  const [selectedStatus, setSelectedStatus] = useState<string>('All Status');
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const roleDropdownRef = useRef<HTMLDivElement>(null);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [agentToDelete, setAgentToDelete] = useState<SalesAgent | null>(null);
  const [isBulkDelete, setIsBulkDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  
  // Team modal state
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<SalesTeam | null>(null);
  const [teamName, setTeamName] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set());
  const [isSavingTeam, setIsSavingTeam] = useState(false);

  // Reset pagination when search, tab, or filters change
  useEffect(() => {
    setPage(1);
  }, [search, selectedTab, selectedRole, selectedStatus]);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (roleDropdownRef.current && !roleDropdownRef.current.contains(event.target as Node)) {
        setShowRoleDropdown(false);
      }
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(event.target as Node)) {
        setShowStatusDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Get user currency for display - safe to use on both server and client
  const userCurrency = user?.currency || getDefaultCurrency();

  // Helper to get teams with populated members
  const getTeamsWithMembers = (teams: SalesTeam[]): SalesTeam[] => {
    return teams.map(team => ({
      ...team,
      members: salesAgents.filter(agent => team.memberIds.includes(agent.id))
    }));
  };

  const agents = salesAgents;
  const [aiApplying, setAiApplying] = useState(false);
  const applySeqRef = useRef(0);
  useShowApplyingOverlay(aiApplying, tTeamList('teamModal.applyingFill'));

  useEffect(() => {
    const applyPendingTeam = () => {
      const pending = readPendingSalesTeamFill();
      if (!pending) return;
      if (pending.memberNames.length > 0 && agents.length === 0) return;
      const taken = takePendingSalesTeamFill();
      if (!taken) return;
      const seq = ++applySeqRef.current;
      setAiApplying(true);
      void (async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 700));
        if (seq !== applySeqRef.current) return;
        const wanted = new Set(taken.memberNames.map((name) => name.trim().toLowerCase()).filter(Boolean));
        const memberIds = agents
          .filter((agent) => {
            const agentName = agent.name.trim().toLowerCase();
            return (
              wanted.has(agentName) ||
              [...wanted].some((name) => name.length >= 3 && (agentName.includes(name) || name.includes(agentName)))
            );
          })
          .map((agent) => agent.id);
        setSelectedTab('teams');
        setEditingTeam(null);
        setTeamName(taken.name);
        setSelectedMemberIds(new Set(memberIds));
        setShowTeamModal(true);
        setAiApplying(false);
      })();
    };
    applyPendingTeam();
    window.addEventListener(PENDING_SALES_TEAM_FILL_EVENT, applyPendingTeam);
    return () => window.removeEventListener(PENDING_SALES_TEAM_FILL_EVENT, applyPendingTeam);
  }, [agents]);
  const teams = getTeamsWithMembers(salesTeams);

  // Update indicator position when tab changes
  useLayoutEffect(() => {
    const activeTabIndex = tabs.findIndex(tab => tab.value === selectedTab);
    const activeTab = tabRefs.current[activeTabIndex];
    
    if (activeTab) {
      const left = activeTab.offsetLeft;
      const width = activeTab.offsetWidth;
      setIndicatorStyle({ left, width });
    }
  }, [selectedTab]);

  const toggleTeam = (teamId: string) => {
    setExpandedTeams(prev => {
      const newSet = new Set(prev);
      if (newSet.has(teamId)) {
        newSet.delete(teamId);
      } else {
        newSet.add(teamId);
      }
      return newSet;
    });
  };

  const handleViewAgent = (agent: SalesAgent) => {
    if (onViewAgent) {
      onViewAgent(agent);
    } else {
      router.push(`/sales/team/details?id=${agent.id}`);
    }
  };

  const handleAgentSelect = (agentId: string) => {
    setSelectedAgents(prev => {
      const newSet = new Set(prev);
      if (newSet.has(agentId)) {
        newSet.delete(agentId);
      } else {
        newSet.add(agentId);
      }
      return newSet;
    });
  };

  const handleRowClick = (agent: SalesAgent, event: React.MouseEvent) => {
    // Don't trigger row click if clicking on checkbox or button
    if ((event.target as HTMLElement).closest('button') || (event.target as HTMLElement).closest('th')) {
      return;
    }
    // Toggle selection when clicking the row
    handleAgentSelect(agent.id);
  };

  const handleSelectAll = () => {
    if (selectedAgents.size === filteredAgents.length && filteredAgents.length > 0) {
      setSelectedAgents(new Set());
    } else {
      setSelectedAgents(new Set(filteredAgents.map(agent => agent.id)));
    }
  };

  const handleBulkDelete = () => {
    if (selectedAgents.size === 0) return;
    setIsBulkDelete(true);
    setAgentToDelete(null);
    setShowDeleteModal(true);
  };

  const handleDelete = (agent: SalesAgent) => {
    setAgentToDelete(agent);
    setIsBulkDelete(false);
    setShowDeleteModal(true);
  };

  // Team modal handlers
  const handleOpenCreateTeam = () => {
    setEditingTeam(null);
    setTeamName('');
    setSelectedMemberIds(new Set());
    setShowTeamModal(true);
  };

  const handleOpenEditTeam = (team: SalesTeam) => {
    setEditingTeam(team);
    setTeamName(team.name);
    setSelectedMemberIds(new Set(team.memberIds));
    setShowTeamModal(true);
  };

  const handleCloseTeamModal = () => {
    if (isSavingTeam) return;
    setShowTeamModal(false);
    setEditingTeam(null);
    setTeamName('');
    setSelectedMemberIds(new Set());
  };

  const handleToggleMember = (agentId: string) => {
    setSelectedMemberIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(agentId)) {
        newSet.delete(agentId);
      } else {
        newSet.add(agentId);
      }
      return newSet;
    });
  };

  const handleSelectAllMembers = () => {
    if (selectedMemberIds.size === agents.length && agents.length > 0) {
      setSelectedMemberIds(new Set());
    } else {
      setSelectedMemberIds(new Set(agents.map(agent => agent.id)));
    }
  };

  const handleSaveTeam = async () => {
    if (!teamName.trim()) {
      alert(tTeamList('teamModal.teamNameRequired'));
      return;
    }

    if (selectedMemberIds.size === 0) {
      alert(tTeamList('teamModal.selectAgentRequired'));
      return;
    }

    if (isSavingTeam) return;

    try {
      const user = useUserStore.getState().user;
      if (!user?.id) {
        alert(tTeamList('teamModal.notAuthenticated'));
        return;
      }

      setIsSavingTeam(true);
      const memberIds = Array.from(selectedMemberIds);
      const name = teamName.trim();

      if (editingTeam) {
        const UPDATE_TEAM_MUTATION = `
          mutation UpdateSalesTeam($userId: Int!, $input: UpdateSalesTeamInput!) {
            updateSalesTeam(userId: $userId, input: $input) {
              id
              name
              memberIds
            }
          }
        `;

        await fetchGraphQL(UPDATE_TEAM_MUTATION, {
          userId: user.id,
          input: {
            id: editingTeam.id,
            name,
            memberIds,
          },
        });

        onEditTeam?.({
          id: editingTeam.id,
          name,
          memberIds,
          members: agents.filter(agent => selectedMemberIds.has(agent.id)),
        });
      } else {
        const CREATE_TEAM_MUTATION = `
          mutation CreateSalesTeam($userId: Int!, $input: CreateSalesTeamInput!) {
            createSalesTeam(userId: $userId, input: $input) {
              id
              name
              memberIds
            }
          }
        `;

        const created = await fetchGraphQL<{
          createSalesTeam: { id: string; name: string; memberIds: string[] };
        }>(CREATE_TEAM_MUTATION, {
          userId: user.id,
          input: { name, memberIds },
        });

        onCreateTeam?.({
          id: created.createSalesTeam.id,
          name: created.createSalesTeam.name,
          memberIds: created.createSalesTeam.memberIds,
        });
      }

      notifySaveSuccess('Sales team has been saved successfully.');
      setShowTeamModal(false);
      setEditingTeam(null);
      setTeamName('');
      setSelectedMemberIds(new Set());
    } catch (error) {
      console.error('Error saving team:', error);
      alert(error instanceof Error ? error.message : tTeamList('teamModal.saveFailed'));
    } finally {
      setIsSavingTeam(false);
    }
  };

  // Get unique roles and statuses from agents
  const uniqueRoles = Array.from(
    new Set(agents.map((agent) => agent.role).filter((role): role is NonNullable<typeof role> => Boolean(role))),
  ).sort();
  const roleOptions = ['All Roles', ...uniqueRoles];
  const statusOptions = ['All Status', 'Active', 'Inactive'];

  const filteredAgents = agents.filter(agent => {
    const searchLower = search.toLowerCase();
    const matchesSearch = (
      agent.name.toLowerCase().includes(searchLower) ||
      (agent.email || '').toLowerCase().includes(searchLower) ||
      (agent.phone || '').toLowerCase().includes(searchLower) ||
      (agent.role || '').toLowerCase().includes(searchLower) ||
      (agent.username || '').toLowerCase().includes(searchLower) ||
      (agent.territory && agent.territory.toLowerCase().includes(searchLower))
    );
    
    const matchesRole = selectedRole === 'All Roles' || agent.role === selectedRole;
    const matchesStatus = selectedStatus === 'All Status' || 
      (selectedStatus === 'Active' && agent.status === 'active') ||
      (selectedStatus === 'Inactive' && agent.status === 'inactive');
    
    return matchesSearch && matchesRole && matchesStatus;
  });

  // Pagination for individuals table
  const totalPages = Math.ceil(filteredAgents.length / agentsPerPage);
  const fromRow = (page - 1) * agentsPerPage + 1;
  const toRow = Math.min(page * agentsPerPage, filteredAgents.length);
  const paginatedAgents = filteredAgents.slice((page - 1) * agentsPerPage, page * agentsPerPage);

  const handleDeleteConfirm = useCallback(async () => {
    if (!onDeleteAgent) return;

    setIsDeleting(true);
    setDeleteError('');

    try {
      if (isBulkDelete) {
        await Promise.all(
          Array.from(selectedAgents).map((agentId) => onDeleteAgent(agentId))
        );
        setSelectedAgents(new Set());
      } else {
        if (!agentToDelete) return;
        await onDeleteAgent(agentToDelete.id);
        setAgentToDelete(null);
      }

      const deletedCount = isBulkDelete ? selectedAgents.size : 1;
      if (page > 1 && paginatedAgents.length <= deletedCount) {
        setPage(1);
      }

      setShowDeleteModal(false);
      setIsBulkDelete(false);

      if (onRefresh) {
        onRefresh();
      }
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : tTeamList('deleteFailed');
      setDeleteError(errorMessage);
    } finally {
      setIsDeleting(false);
    }
  }, [
    onDeleteAgent,
    isBulkDelete,
    selectedAgents,
    agentToDelete,
    page,
    paginatedAgents.length,
    onRefresh,
    tTeamList,
  ]);

  const handleDeleteCancel = useCallback(() => {
    setShowDeleteModal(false);
    setAgentToDelete(null);
    setIsBulkDelete(false);
    setDeleteError('');
  }, []);

  const filteredTeams = teams.filter(team => {
    const searchLower = search.toLowerCase();
    return (
      team.name.toLowerCase().includes(searchLower) ||
      team.members.some(member => 
        member.name.toLowerCase().includes(searchLower) ||
        (member.email || '').toLowerCase().includes(searchLower) ||
        (member.username || '').toLowerCase().includes(searchLower)
      )
    );
  });

  const formatCurrencyAmount = (amount: number) => {
    return formatCurrency(amount, userCurrency);
  };

  const statusBadge = (status?: string | null) => {
    if (status === "active" || status === "Active") return "bg-green-100 text-green-500";
    if (status === "inactive" || status === "Inactive") return "bg-gray-100 text-gray-500";
    return "bg-gray-100 text-gray-500";
  };

  return (
    <div className="mx-auto w-full min-w-0 rounded-lg border border-[#e6e6e6] bg-white p-4">
      <div className="mb-4 min-w-0">
        <h2 className="text-xl font-bold text-gray-900">
          {tTeamList('agentsTitle')} <span className="font-medium text-gray-400">{agents.length}</span>
        </h2>
      </div>

      {/* Tabs - compact to label width; scroll horizontally when AI panel narrows the card */}
      <div className="mb-4 w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <div className="relative inline-flex w-max overflow-hidden rounded-lg bg-gray-100">
            <div
              className="absolute top-0 h-full transition-all duration-300"
              style={{
                left: indicatorStyle.left,
                width: indicatorStyle.width,
                background: '#0a61d7',
                borderRadius: '0.75rem',
                zIndex: 1,
              }}
            />
            {tabs.map((tab, idx) => (
              <button
                key={tab.value}
                ref={el => { tabRefs.current[idx] = el; }}
                onClick={() => setSelectedTab(tab.value)}
                className={`relative z-10 shrink-0 whitespace-nowrap px-4 py-2 text-[14px] font-medium transition-colors duration-200 focus:outline-none ${
                  selectedTab === tab.value
                    ? 'text-white'
                    : 'text-gray-700 hover:text-[#0a61d7]'
                }`}
                style={{
                  background: 'transparent',
                  boxShadow: 'none',
                }}
              >
                  {translateTeamTab(tab.value)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Search full width; filters stack below */}
      {selectedTab === 'individuals' && (
        <div className="mb-4 flex w-full min-w-0 flex-col gap-3">
          <div className="relative w-full">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder={tTeamList('searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-[#e6e6e6] bg-white py-2 pl-10 pr-4 text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#0a61d7]"
            />
          </div>

          <div className="flex w-full min-w-0 flex-col gap-2 @4xl/main:flex-row @4xl/main:flex-wrap @4xl/main:items-center">
          <div className="relative w-full @4xl/main:w-auto" ref={roleDropdownRef}>
            <button
              className="flex w-full items-center justify-between gap-1 rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowRoleDropdown(v => !v);
                setShowStatusDropdown(false);
              }}
            >
              <span className="inline-flex items-center gap-1">
                <Filter className="h-4 w-4" />
                {selectedRole === 'All Roles' ? translateRoleFilter(selectedRole) : translateAgentRole(selectedRole || '')}
              </span>
              <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
            </button>
            {showRoleDropdown && (
              <div className="absolute left-0 right-0 z-20 mt-2 rounded-lg border border-[#e6e6e6] bg-white shadow @4xl/main:left-auto @4xl/main:right-0 @4xl/main:w-40">
                {roleOptions.map((role) => (
                  <button
                    key={role}
                    onClick={() => {
                      setSelectedRole(role);
                      setShowRoleDropdown(false);
                    }}
                    className={`w-full px-4 py-2 text-left text-sm first:rounded-t-lg last:rounded-b-lg ${
                      selectedRole === role
                        ? 'font-semibold text-[#0a61d7] hover:bg-gray-100'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {role === 'All Roles' ? translateRoleFilter(role) : translateAgentRole(role || '')}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative w-full @4xl/main:w-auto" ref={statusDropdownRef}>
            <button
              className="flex w-full items-center justify-between gap-1 rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowStatusDropdown(v => !v);
                setShowRoleDropdown(false);
              }}
            >
              <span className="inline-flex items-center gap-1">
                <Filter className="h-4 w-4" />
                {translateStatusFilter(selectedStatus)}
              </span>
              <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
            </button>
            {showStatusDropdown && (
              <div className="absolute left-0 right-0 z-20 mt-2 rounded-lg border border-[#e6e6e6] bg-white shadow @4xl/main:left-auto @4xl/main:right-0 @4xl/main:w-40">
                {statusOptions.map((status) => (
                  <button
                    key={status}
                    onClick={() => {
                      setSelectedStatus(status);
                      setShowStatusDropdown(false);
                    }}
                    className={`w-full px-4 py-2 text-left text-sm first:rounded-t-lg last:rounded-b-lg ${
                      selectedStatus === status
                        ? 'font-semibold text-[#0a61d7] hover:bg-gray-100'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {translateStatusFilter(status)}
                  </button>
                ))}
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedTab === 'individuals' && selectedAgents.size > 0 && (
        <div className="bg-white border border-[#e6e6e6] border-l-4 border-l-green-500 rounded-lg p-3 md:p-4 mb-2 shadow-sm">
          {/* Mobile Layout */}
          <div className="md:hidden space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-green-700">
                {tTeamList('teamModal.agentsSelectedCount', { count: selectedAgents.size })}
              </span>
            </div>
            <div className="text-gray-600 text-xs font-semibold leading-relaxed">
              {selectedAgents.size === 1 
                ? tTeamList('bulkHintSingle')
                : tTeamList('bulkHintMultiple')
              }
            </div>
            <button
              onClick={handleBulkDelete}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-red-600 text-white font-semibold text-sm rounded-lg hover:bg-red-700 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500"
              aria-label={selectedAgents.size === 1 ? tTeamList('removeAgent') : tTeamList('removeSelected')}
            >
              <Trash2 className="w-4 h-4" />
              {selectedAgents.size === 1 ? tTeamList('removeAgent') : tTeamList('removeSelected')}
            </button>
          </div>
          
          {/* Desktop Layout */}
          <div className="hidden md:flex items-center justify-between">
            <span className="text-sm font-semibold text-green-700">
              {tTeamList('teamModal.agentsSelectedCount', { count: selectedAgents.size })}
            </span>
            <div className="flex items-center gap-4">
              <span className="text-gray-600 text-xs md:text-sm font-semibold">
                {selectedAgents.size === 1 
                  ? tTeamList('bulkHintSingle')
                  : tTeamList('bulkHintMultiple')
                }
              </span>
              <button
                onClick={handleBulkDelete}
                className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white font-semibold text-sm rounded-lg hover:bg-red-700 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500"
                aria-label={selectedAgents.size === 1 ? tTeamList('removeAgent') : tTeamList('removeSelected')}
              >
                <Trash2 className="w-4 h-4" />
                {selectedAgents.size === 1 ? tTeamList('removeAgent') : tTeamList('removeSelected')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Content */}
      {selectedTab === 'individuals' && (
        <div className="space-y-3">
            <div className="overflow-x-auto rounded-lg">
              <table className="min-w-full text-sm text-left whitespace-nowrap text-xs">
                <thead className="bg-gray-100 text-gray-500 whitespace-nowrap">
                  <tr>
                    <th className="py-3 px-4 font-medium uppercase">
                      <button
                        onClick={handleSelectAll}
                        className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center focus:outline-none ${
                          selectedAgents.size === filteredAgents.length && filteredAgents.length > 0
                            ? 'bg-green-500 border-green-500'
                            : 'bg-white border-gray-300 hover:border-green-400'
                        }`}
                        aria-label={selectedAgents.size === filteredAgents.length ? tTeamList('deselectAllAgents') : tTeamList('selectAllAgents')}
                      >
                        {selectedAgents.size === filteredAgents.length && filteredAgents.length > 0 && (
                          <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        )}
                      </button>
                    </th>
                    <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.name')}</th>
                    <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.phone')}</th>
                    <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.email')}</th>
                    <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.role')}</th>
                    <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.totalBuyers')}</th>
                    <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.status')}</th>
                    <th className="py-3 px-4 font-medium uppercase text-center">{tTeamList('columns.actions')}</th>
                  </tr>
                </thead>
                <tbody className="bg-white">
                  {filteredAgents.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-gray-500">
                        <div className="flex flex-col items-center gap-2">
                          <User className="w-12 h-12 text-gray-400" />
                          <p className="text-sm">{tTeamList('noAgentsFound')}</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                  paginatedAgents.map((agent) => (
                    <tr 
                      key={agent.id} 
                      className={`border-b transition cursor-pointer ${
                        selectedAgents.has(agent.id) 
                          ? 'bg-blue-50' 
                          : 'hover:bg-gray-50'
                      }`}
                      onClick={(e) => handleRowClick(agent, e)}
                    >
                      <td className="py-3 px-4 text-xs">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAgentSelect(agent.id);
                          }}
                          className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center focus:outline-none ${
                            selectedAgents.has(agent.id)
                              ? 'bg-green-500 border-green-500'
                              : 'bg-white border-gray-300 hover:border-green-400'
                          }`}
                          aria-label={selectedAgents.has(agent.id) ? tTeamList('deselectAgent', { name: agent.name }) : tTeamList('selectAgent', { name: agent.name })}
                        >
                          {selectedAgents.has(agent.id) && (
                            <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center overflow-hidden">
                            {agent.avatar ? (
                              <img src={agent.avatar} alt={agent.name} className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-xs font-medium text-black">
                                {agent.name.split(' ').map(n => n[0]).join('')}
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-medium text-black">{agent.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-black">{agent.phone}</td>
                      <td className="py-3 px-4 text-xs text-black">{agent.email}</td>
                      <td className="py-3 px-4 text-xs text-black">{translateAgentRole(agent.role || '')}</td>
                      <td className="py-3 px-4 text-xs text-black">{agent.assignedClientCount ?? agent.assignedClients?.length ?? 0}</td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-1 rounded-full text-xs font-bold ${statusBadge(agent.status)}`}>
                          {translateAgentStatus(agent.status || 'active')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => handleViewAgent(agent)}
                            className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-gray-100 transition-colors focus:outline-none"
                            aria-label={tTeamList('editAgent', { name: agent.name })}
                          >
                            <Edit className="w-4 h-4 text-gray-500" />
                          </button>
                          {onDeleteAgent && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(agent);
                              }}
                              className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-red-100 transition-colors focus:outline-none"
                              aria-label={tTeamList('deleteAgent', { name: agent.name })}
                            >
                              <Trash2 className="w-4 h-4 text-red-600" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                  )}
                </tbody>
              </table>
            </div>

          {/* Pagination for Individuals Table */}
          {filteredAgents.length > 0 && (
            <div className="flex flex-col md:flex-row md:items-center md:justify-between mt-6 gap-2">
              {/* Left: Showing X to Y of Z */}
              <div className="text-sm text-gray-500">
                {tTeamList('pagination.showing', { from: fromRow, to: toRow, total: filteredAgents.length })}
              </div>
              {/* Right: Pagination Controls */}
              <div className="flex items-center gap-3">
                <button
                  className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1 || totalPages === 0}
                  aria-label={tTeamList('previousPage')}
                >
                  <ChevronLeft className="w-4 h-4 text-gray-500" />
                </button>
                {totalPages > 0 &&
                  getVisiblePageNumbers(page, totalPages).map((pageNum) => (
                    <button
                      key={pageNum}
                      className={`px-3 py-2 rounded-lg font-semibold text-sm transition ${
                        pageNum === page
                          ? 'bg-[#0a61d7] text-white'
                          : 'bg-white text-[#0a61d7] hover:bg-[#f7faff]'
                      }`}
                      onClick={() => setPage(pageNum)}
                    >
                      {pageNum}
                    </button>
                  ))}
                <button
                  className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages || totalPages === 0}
                  aria-label={tTeamList('nextPage')}
                >
                  <ChevronRight className="w-4 h-4 text-gray-500" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedTab === 'teams' && (
        <div className="space-y-3">
          {filteredTeams.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              <Users className="w-12 h-12 mx-auto mb-4 text-gray-400" />
              <p className="text-sm mb-4">{tTeamList('noTeamsFound')}</p>
              <button
                onClick={handleOpenCreateTeam}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#0a61d7] text-white rounded-lg hover:bg-[#0851b8] transition-colors font-medium text-sm"
              >
                <Plus className="w-4 h-4" />
                {tTeamList('createNewTeam')}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredTeams.map((team) => {
                const isExpanded = expandedTeams.has(team.id);
                return (
                  <div key={team.id} className="border border-[#e6e6e6] rounded-lg overflow-hidden">
                    {/* Team Header */}
                    <div className="flex items-center justify-between p-4 transition-colors">
                      <div className="flex items-center gap-4 flex-1">
                        <button
                          onClick={() => toggleTeam(team.id)}
                          className="p-1 rounded transition-colors hover:bg-gray-50"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-5 h-5 text-gray-600" />
                          ) : (
                            <ChevronRight className="w-5 h-5 text-gray-600" />
                          )}
                        </button>
                        <div className="flex items-center gap-3">
                          <div className="flex -space-x-2">
                            {team.members.slice(0, 5).map((member, idx) => (
                              <div
                                key={member.id}
                                className="w-8 h-8 bg-gray-200 rounded-full border-2 border-white flex items-center justify-center overflow-hidden"
                                style={{ zIndex: team.members.length - idx }}
                              >
                                {member.avatar ? (
                                  <img src={member.avatar} alt={member.name} className="w-full h-full object-cover" />
                                ) : (
                                  <span className="text-xs font-medium text-gray-600">
                                    {member.name.split(' ').map(n => n[0]).join('')}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                          <div>
                            <div className="font-medium text-gray-900">{team.name}</div>
                            <div className="text-xs text-gray-500">{tTeamList('membersCount', { count: team.members.length })}</div>
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => handleOpenEditTeam(team)}
                        className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Team Members */}
                    {isExpanded && (
                      <div className="bg-white border-t border-[#e6e6e6]">
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-sm text-left whitespace-nowrap text-xs">
                            <thead className="bg-gray-100 text-gray-500 whitespace-nowrap">
                              <tr>
                                <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.name')}</th>
                                <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.phone')}</th>
                                <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.email')}</th>
                                <th className="py-3 px-4 font-medium uppercase">{tTeamList('columns.role')}</th>
                                <th className="py-3 px-4 font-medium uppercase text-center">{tTeamList('columns.actions')}</th>
                              </tr>
                            </thead>
                            <tbody className="bg-white">
                              {team.members.map((member) => (
                                <tr 
                                  key={member.id} 
                                  className="border-b transition hover:bg-gray-50"
                                >
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-3">
                                      <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center overflow-hidden">
                                        {member.avatar ? (
                                          <img src={member.avatar} alt={member.name} className="w-full h-full object-cover" />
                                        ) : (
                                          <span className="text-xs font-medium text-gray-600">
                                            {member.name.split(' ').map(n => n[0]).join('')}
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-xs font-medium text-black">{member.name}</span>
                                    </div>
                                  </td>
                                  <td className="py-3 px-4 text-xs text-black">{member.phone}</td>
                                  <td className="py-3 px-4 text-xs text-black">{member.email}</td>
                                  <td className="py-3 px-4 text-xs text-black">{translateAgentRole(member.role || '')}</td>
                                  <td className="py-3 px-4 text-center">
                                    <div className="flex items-center justify-center gap-2">
                                      <button
                                        onClick={() => handleViewAgent(member)}
                                        className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-gray-100 transition-colors focus:outline-none"
                                        aria-label={tTeamList('editAgent', { name: member.name })}
                                      >
                                        <Edit className="w-4 h-4 text-gray-500" />
                                      </button>
                                      {onDeleteAgent && (
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleDelete(member);
                                          }}
                                          className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-red-100 transition-colors focus:outline-none"
                                          aria-label={tTeamList('deleteAgent', { name: member.name })}
                                        >
                                          <Trash2 className="w-4 h-4 text-red-600" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {onCreateAgent && (
                          <div className="p-4 border-t border-[#e6e6e6]">
                            <button
                              onClick={onCreateAgent}
                              className="flex items-center gap-2 text-sm text-[#0a61d7] hover:text-[#0851b8] font-medium"
                            >
                              <Plus className="w-4 h-4" />
                              {tTeamList('addMembers')}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              
              {/* Create New Team Button */}
              <div className="p-4 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">
                <button
                  onClick={handleOpenCreateTeam}
                  className="flex items-center gap-2 text-sm text-[#0a61d7] hover:text-[#0851b8] font-medium"
                >
                  <Plus className="w-4 h-4" />
                  {tTeamList('createNewTeam')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create/Edit Team Modal */}
      {showTeamModal && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handleCloseTeamModal();
            }
          }}
          role="dialog"
          aria-modal="true"
        >
          <div 
            className="bg-white rounded-lg border border-[#e6e6e6] p-4 w-full max-w-5xl relative max-h-[90vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={handleCloseTeamModal}
              className="absolute top-5 right-4 p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              aria-label={tTeamList('teamModal.closeModal')}
            >
              <X className="w-5 h-5" />
            </button>

            {/* Header */}
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-[#0a61d7] rounded-lg flex items-center justify-center">
                <MapPin className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-black">
                  {editingTeam ? tTeamList('teamModal.editTitle') : tTeamList('teamModal.createTitle')}
                </h2>
                <p className="text-gray-500 text-sm">
                </p>
              </div>
            </div>
            <div className="border-b border-gray-200 -mx-6 mb-4"></div>

            {/* Form */}
            <div className="flex flex-col gap-2 overflow-y-auto max-h-[60vh]">
              {/* Team/Region Name */}
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {tTeamList('teamModal.teamNameLabel')} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder={tTeamList('teamModal.teamNamePlaceholder')}
                  className="text-black text-xs w-full border border-gray-200 rounded-lg px-3 py-2"
                />
              </div>

              {/* Select Agents */}
              <div className="mt-4">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-medium text-gray-700">
                    {tTeamList('teamModal.salesAgentsLabel')} <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleSelectAllMembers}
                    className="text-xs text-[#0a61d7] hover:text-[#0851b8] font-medium"
                  >
                    {selectedMemberIds.size === agents.length && agents.length > 0
                      ? tTeamList('teamModal.deselectAll')
                      : tTeamList('teamModal.selectAll')}
                  </button>
                </div>
                
                <div className="border border-[#e6e6e6] rounded-lg max-h-64 overflow-y-auto">
                  {agents.length === 0 ? (
                    <div className="p-4 text-center text-gray-500 text-xs">
                      {tTeamList('teamModal.noAgentsAvailable')}
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-200">
                      {agents.map((agent) => (
                        <label
                          key={agent.id}
                          className="flex items-center gap-3 p-3 hover:bg-gray-50 cursor-pointer transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleMember(agent.id)}
                            className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center focus:outline-none ${
                              selectedMemberIds.has(agent.id)
                                ? 'bg-green-500 border-green-500'
                                : 'bg-white border-gray-300 hover:border-green-400'
                            }`}
                            aria-label={selectedMemberIds.has(agent.id) ? tTeamList('deselectAgent', { name: agent.name }) : tTeamList('selectAgent', { name: agent.name })}
                          >
                            {selectedMemberIds.has(agent.id) && (
                              <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                              </svg>
                            )}
                          </button>
                          <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center flex-shrink-0 overflow-hidden">
                            {agent.avatar ? (
                              <img src={agent.avatar} alt={agent.name} className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-xs font-medium text-gray-600">
                                {agent.name.split(' ').map(n => n[0]).join('')}
                              </span>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-medium text-gray-900">{agent.name}</div>
                            <div className="text-xs text-gray-500">{agent.email}</div>
                          </div>
                          <div className="text-xs text-gray-500">{translateAgentRole(agent.role || '')}</div>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                {selectedMemberIds.size > 0 && (
                  <p className="mt-2 text-xs text-gray-500">
                    {tTeamList('teamModal.agentsSelectedCount', { count: selectedMemberIds.size })}
                  </p>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex items-center justify-end gap-3 mt-4 pt-4 border-t border-gray-200 -mx-4 px-4">
              <button
                type="button"
                onClick={handleCloseTeamModal}
                disabled={isSavingTeam}
                className="px-4 py-2 text-xs font-medium text-gray-700 bg-white border border-[#e6e6e6] rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                {tTeamList('teamModal.cancel')}
              </button>
              <button
                type="button"
                onClick={handleSaveTeam}
                disabled={isSavingTeam}
                className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0a61d7] rounded-lg hover:bg-[#0851b8] transition-colors disabled:opacity-50"
              >
                {isSavingTeam ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {editingTeam ? tTeamList('teamModal.updating') : tTeamList('teamModal.creating')}
                  </>
                ) : (
                  editingTeam ? tTeamList('teamModal.updateTeam') : tTeamList('teamModal.createTeam')
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4 w-full max-w-sm">
            <h2 className="text-lg font-bold mb-2 text-red-500">
              {isBulkDelete ? tTeamList('deleteAgentsTitle') : tTeamList('deleteAgentTitle')}
            </h2>

            {deleteError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-500" />
                <span className="text-red-700 text-sm">{deleteError}</span>
              </div>
            )}

            <p className="mb-4 text-gray-500">
              {isBulkDelete 
                ? tTeamList('deleteBulkConfirm', { count: selectedAgents.size })
                : tTeamList('deleteSingleConfirm', { name: agentToDelete?.name || tTeamList('thisAgent') })
              }
            </p>
            <div className="flex justify-end gap-2">
              <button
                className="px-4 py-2 rounded-lg bg-gray-200 text-gray-700 hover:bg-gray-300 transition-colors focus:outline-none focus:ring-2 focus:ring-gray-500"
                onClick={handleDeleteCancel}
                disabled={isDeleting}
              >
                {tShared('cancel')}
              </button>
              <button
                className="px-4 py-2 rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 flex items-center gap-2 disabled:opacity-50"
                onClick={handleDeleteConfirm}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {tShared('deleting')}
                  </>
                ) : (
                  tShared('delete')
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
