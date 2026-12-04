'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import { ChevronRight, Maximize2, Minimize2, Package, Send, /* Sparkles, */ Truck, TrendingUp, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useUserStore } from '@/store/userStore';
import { AiChatMarkdown } from '@/components/AiChatMarkdown';
import { assistantActivityLabel, type AssistantActivity } from '@/lib/lakuAi/aiActivityStatus';
import { readAssistantStream } from '@/lib/lakuAi/assistantStream';
import { writePendingProductFill } from '@/lib/lakuAi/pendingProductFill';
import { writePendingProspectFill } from '@/lib/lakuAi/pendingProspectFill';
import { writePendingOfferFill } from '@/lib/lakuAi/pendingOfferFill';
import { writePendingSalesAgentFill, writePendingSalesTeamFill } from '@/lib/lakuAi/pendingSalesFill';
import { writePendingSupplierFill } from '@/lib/lakuAi/pendingSupplierFill';
import { writePendingCampaignFill } from '@/lib/lakuAi/pendingCampaignFill';
import { writePendingOrderFill } from '@/lib/lakuAi/pendingOrderFill';
import type { ProductFormFill } from '@/lib/lakuAi/productFormFill';
import type { ProspectFormFill } from '@/lib/salesJobs/prospectFormFill';
import type { OfferFormFill } from '@/lib/lakuAi/offerFormFill';
import type { SalesAgentFormFill, SalesTeamFormFill } from '@/lib/lakuAi/salesFormFill';
import type { SupplierFormFill } from '@/lib/lakuAi/supplierFormFill';
import type { CampaignFormFill } from '@/lib/lakuAi/campaignFormFill';
import type { OrderFormFill } from '@/lib/lakuAi/orderFormFill';
import { packCanvasReply, readCanvasReply } from '@/lib/lakuAi/copilotReviewPlan';
import { copilotRecipeById } from '@/lib/automations/copilotRecipes';
import {
  beginAiChatSend,
  getActiveAiChatSend,
  isAiChatSending,
  isAiChatSessionGenerationCurrent,
  loadAiChatSession,
  patchAiChatSessionIfCurrent,
  saveAiChatSession,
  saveAiChatSessionIfCurrent,
  setActiveAiChatSend,
  type AiChatMessage,
} from '@/lib/lakuAi/aiChatSession';

type ChatMessage = AiChatMessage;

function newId() {
  return `m_${Math.random().toString(36).slice(2, 10)}`;
}

function sessionUserKey(userId: string | number | undefined | null) {
  if (userId == null || userId === '') return 'anon';
  return String(userId);
}

function isHomeSession(session: { onlyWelcome: boolean; messages: ChatMessage[] } | null) {
  if (!session) return true;
  if (session.onlyWelcome) return true;
  return session.messages.length === 0 || session.messages.every((m) => m.id === 'welcome');
}

const PANEL_MOTION_MS = 220;

function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function NavbarFillActions({
  message,
  label,
  onOpenProduct,
  onOpenProspect,
  onOpenOffer,
  onOpenSalesAgent,
  onOpenSalesTeam,
  onOpenSupplier,
  onOpenCampaign,
  onOpenOrder,
}: {
  message: ChatMessage;
  label: string;
  onOpenProduct: (fill: ProductFormFill) => void;
  onOpenProspect: (fill: ProspectFormFill) => void;
  onOpenOffer: (fill: OfferFormFill) => void;
  onOpenSalesAgent: (fill: SalesAgentFormFill) => void;
  onOpenSalesTeam: (fill: SalesTeamFormFill) => void;
  onOpenSupplier: (fill: SupplierFormFill) => void;
  onOpenCampaign: (fill: CampaignFormFill) => void;
  onOpenOrder: (fill: OrderFormFill) => void;
}) {
  const packed = readCanvasReply(message.content || '');
  const pickFills = <T,>(stored: unknown, embedded: T[]): unknown =>
    Array.isArray(stored) && stored.length ? stored : embedded;
  const products = asList<ProductFormFill>(pickFills(message.productFills, packed.productFills));
  const prospects = asList<ProspectFormFill>(pickFills(message.prospectFills, packed.prospectFills));
  const offers = asList<OfferFormFill>(pickFills(message.offerFills, packed.offerFills));
  const agents = asList<SalesAgentFormFill>(pickFills(message.salesAgentFills, packed.salesAgentFills));
  const teams = asList<SalesTeamFormFill>(pickFills(message.salesTeamFills, packed.salesTeamFills));
  const suppliers = asList<SupplierFormFill>(pickFills(message.supplierFills, packed.supplierFills));
  const campaigns = asList<CampaignFormFill>(pickFills(message.campaignFills, packed.campaignFills));
  const orders = asList<OrderFormFill>(pickFills(message.orderFills, packed.orderFills));
  const rows = [
    ...products.map((fill) => ({ key: `product-${fill.name}`, title: fill.name, run: () => onOpenProduct(fill) })),
    ...prospects.map((fill) => ({
      key: `buyer-${fill.storeName || fill.name}`,
      title: fill.storeName || fill.name,
      run: () => onOpenProspect(fill),
    })),
    ...offers.map((fill) => ({
      key: `offer-${fill.offerName}`,
      title: fill.offerName || fill.buyerStoreName || label,
      run: () => onOpenOffer(fill),
    })),
    ...agents.map((fill) => ({ key: `agent-${fill.name}`, title: fill.name, run: () => onOpenSalesAgent(fill) })),
    ...teams.map((fill) => ({ key: `team-${fill.name}`, title: fill.name, run: () => onOpenSalesTeam(fill) })),
    ...suppliers.map((fill) => ({ key: `supplier-${fill.name}`, title: fill.name, run: () => onOpenSupplier(fill) })),
    ...campaigns.map((fill) => ({
      key: `campaign-${fill.title}`,
      title: fill.title,
      run: () => onOpenCampaign(fill),
    })),
    ...orders.map((fill) => ({
      key: `order-${fill.buyerStoreName || fill.productNames.join('-') || 'order'}`,
      title: fill.buyerStoreName || fill.productNames[0] || label,
      run: () => onOpenOrder(fill),
    })),
  ].filter((row) => row.title);
  if (!rows.length) return null;
  return (
    <div className="mt-2 space-y-2">
      {rows.map((row) => (
        <div key={row.key} className="rounded-lg border border-[#e6e6e6] bg-white px-2.5 py-2">
          <p className="text-xs font-semibold text-black">{row.title}</p>
          <button
            type="button"
            className="mt-2 rounded-lg border border-[#0a61d7] bg-[#f7faff] px-3 py-1.5 text-xs font-semibold text-[#0a61d7] hover:bg-[#eef5ff]"
            onClick={row.run}
          >
            {label}
          </button>
        </div>
      ))}
    </div>
  );
}

export function NavbarAiAgentPanel({
  panelId,
  open = true,
  onCloseAction,
  onExitedAction,
}: {
  panelId: string;
  open?: boolean;
  onCloseAction: () => void;
  onExitedAction?: () => void;
}) {
  const tNavbar = useTranslations('dashboard.navbar');
  const tCopilot = useTranslations('dashboard.automation.copilot');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const user = useUserStore((s) => s.user);
  const userKey = sessionUserKey(user?.id);
  const displayName = user?.firstName?.trim() || '';

  const restored = loadAiChatSession(userKey) ?? loadAiChatSession('anon');
  const restoredHome = isHomeSession(restored);

  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    restoredHome ? [] : (restored?.messages ?? []),
  );
  const [input, setInput] = useState(() => restored?.input ?? '');
  const [sending, setSending] = useState(() => isAiChatSending(userKey));
  const [activity, setActivity] = useState<AssistantActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const onlyWelcomeRef = useRef(restoredHome);
  const welcomeShownRef = useRef(true);
  const mountedRef = useRef(true);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const showHome = !sending && isHomeSession({ onlyWelcome: onlyWelcomeRef.current, messages });
  const activityLabel = activity ? assistantActivityLabel(activity, locale) : '';

  const quickOptions = useMemo(
    () => ({
      financial: {
        title: tNavbar('aiAgentOptionFinancialTitle'),
        subtitle: tNavbar('aiAgentOptionFinancialSubtitle'),
        explore: tNavbar('aiAgentExploreFinancial'),
        prompt: tNavbar('aiAgentOptionFinancialPrompt'),
      },
      products: {
        explore: tNavbar('aiAgentExploreProducts'),
        prompt: tNavbar('aiAgentOptionProductsPrompt'),
      },
      logistics: {
        explore: tNavbar('aiAgentExploreLogistics'),
        prompt: tNavbar('aiAgentOptionLogisticsPrompt'),
      },
      copilot: {
        explore: tNavbar('aiAgentExploreCopilot'),
        prompt: tNavbar('aiAgentOptionCopilotPrompt'),
      },
    }),
    [tNavbar],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (open) {
      let inner = 0;
      const outer = window.requestAnimationFrame(() => {
        inner = window.requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        window.cancelAnimationFrame(outer);
        window.cancelAnimationFrame(inner);
      };
    }
    setVisible(false);
    const t = window.setTimeout(() => onExitedAction?.(), PANEL_MOTION_MS);
    return () => window.clearTimeout(t);
  }, [open, onExitedAction]);

  const inputMaxLines = expanded ? 5 : 3;

  const resizeInput = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const maxHeight = 20 * inputMaxLines + 12;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [inputMaxLines]);

  useEffect(() => {
    const existing =
      loadAiChatSession(userKey) ??
      (userKey !== 'anon' ? loadAiChatSession('anon') : null);

    if (existing && !isHomeSession(existing)) {
      setMessages(existing.messages);
      setInput(existing.input);
      setSending(isAiChatSending(userKey));
      onlyWelcomeRef.current = false;
      welcomeShownRef.current = true;
      saveAiChatSession({
        userKey,
        messages: existing.messages,
        input: existing.input,
        welcomeDone: true,
        onlyWelcome: false,
        sending: existing.sending || isAiChatSending(userKey),
      });
      return;
    }

    onlyWelcomeRef.current = true;
    welcomeShownRef.current = true;
    setMessages([]);
    setInput(existing?.input ?? '');
    setSending(isAiChatSending(userKey));
    saveAiChatSession({
      userKey,
      messages: [],
      input: existing?.input ?? '',
      welcomeDone: true,
      onlyWelcome: true,
      sending: isAiChatSending(userKey),
    });
  }, [userKey]);

  const resolveSession = useCallback(
    () => loadAiChatSession(userKey) ?? (userKey !== 'anon' ? loadAiChatSession('anon') : null),
    [userKey],
  );

  useEffect(() => {
    const pending = getActiveAiChatSend(userKey);
    if (!pending) {
      const existing = resolveSession();
      if (existing) {
        setMessages(isHomeSession(existing) ? [] : existing.messages);
        setInput(existing.input);
        setSending(Boolean(existing.sending));
        onlyWelcomeRef.current = isHomeSession(existing);
      }
      return;
    }
    setSending(true);
    let cancelled = false;
    void pending.finally(() => {
      if (cancelled) return;
      const existing = resolveSession();
      if (!existing) {
        setSending(false);
        return;
      }
      setMessages(isHomeSession(existing) ? [] : existing.messages);
      setInput(existing.input);
      setSending(Boolean(existing.sending));
      onlyWelcomeRef.current = isHomeSession(existing);
      welcomeShownRef.current = existing.welcomeDone;
    });
    return () => {
      cancelled = true;
    };
  }, [resolveSession, userKey]);

  useEffect(() => {
    saveAiChatSession({
      userKey,
      messages,
      input,
      welcomeDone: welcomeShownRef.current,
      onlyWelcome: onlyWelcomeRef.current,
      sending,
    });
  }, [messages, input, userKey, sending]);

  useEffect(() => {
    inputRef.current?.focus();
    resizeInput();
  }, [resizeInput, expanded]);

  useEffect(() => {
    resizeInput();
  }, [input, resizeInput]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, sending, expanded, showHome]);

  useEffect(() => {
    const focusableSelector =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const getFocusable = (root: HTMLElement) =>
      Array.from(root.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (el) => el.getClientRects().length > 0 && !el.hasAttribute('disabled'),
      );

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (expanded) {
          setExpanded(false);
        } else {
          onCloseAction();
        }
        return;
      }

      if (!expanded || e.key !== 'Tab') return;
      const root = panelRef.current;
      if (!root) return;
      const focusable = getFocusable(root);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = active ? root.contains(active) : false;

      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [expanded, onCloseAction, panelRef]);

  const sendMessage = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || sending || getActiveAiChatSend(userKey)) return;

      onlyWelcomeRef.current = false;
      const userMsg: ChatMessage = { id: newId(), role: 'user', content: text };
      const currentMessages = messagesRef.current.filter((m) => m.id !== 'welcome');
      const historyForApi = currentMessages.map((m) => ({ role: m.role, content: m.content }));
      const messagesWithUser = [...currentMessages, userMsg];
      const { generation, signal } = beginAiChatSend(userKey);

      setMessages(messagesWithUser);
      setInput('');
      setSending(true);
      setActivity('model');
      setError(null);
      saveAiChatSessionIfCurrent(generation, {
        userKey,
        messages: messagesWithUser,
        input: '',
        welcomeDone: true,
        onlyWelcome: false,
        sending: true,
      });

      const task = (async () => {
        try {
          const res = await fetch('/api/laku-ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: text,
              locale,
              history: historyForApi,
            }),
            signal,
          });
          if (!isAiChatSessionGenerationCurrent(generation)) return;

          if (!res.ok) {
            const payload = (await res.json().catch(() => null)) as { error?: string } | null;
            throw new Error(payload?.error || tNavbar('aiAgentError'));
          }
          const payload = (await readAssistantStream(res, (status) => {
            if (mountedRef.current && isAiChatSessionGenerationCurrent(generation)) setActivity(status);
          })) as {
                reply?: string;
                error?: string;
                recipeId?: string | null;
                productFills?: ProductFormFill[] | null;
                productFill?: ProductFormFill | null;
                prospectFills?: ProspectFormFill[] | null;
                prospectFill?: ProspectFormFill | null;
                offerFills?: OfferFormFill[] | null;
                offerFill?: OfferFormFill | null;
                salesAgentFills?: SalesAgentFormFill[] | null;
                salesAgentFill?: SalesAgentFormFill | null;
                salesTeamFills?: SalesTeamFormFill[] | null;
                salesTeamFill?: SalesTeamFormFill | null;
                supplierFills?: SupplierFormFill[] | null;
                supplierFill?: SupplierFormFill | null;
                campaignFills?: CampaignFormFill[] | null;
                campaignFill?: CampaignFormFill | null;
                orderFills?: OrderFormFill[] | null;
                orderFill?: OrderFormFill | null;
              };
          if (!isAiChatSessionGenerationCurrent(generation)) return;

          const reply = String(payload.reply ?? '').trim();
          if (!reply) throw new Error(tNavbar('aiAgentError'));

          const recipe = payload?.recipeId ? copilotRecipeById(payload.recipeId) : null;
          const listOf = <T,>(many: T[] | null | undefined, one: T | null | undefined): T[] | undefined => {
            if (many?.length) return many;
            if (one) return [one];
            return undefined;
          };
          const productFills = listOf(payload?.productFills, payload?.productFill);
          const prospectFills = listOf(payload?.prospectFills, payload?.prospectFill);
          const offerFills = listOf(payload?.offerFills, payload?.offerFill);
          const salesAgentFills = listOf(payload?.salesAgentFills, payload?.salesAgentFill);
          const salesTeamFills = listOf(payload?.salesTeamFills, payload?.salesTeamFill);
          const supplierFills = listOf(payload?.supplierFills, payload?.supplierFill);
          const campaignFills = listOf(payload?.campaignFills, payload?.campaignFill);
          const orderFills = listOf(payload?.orderFills, payload?.orderFill);
          const packedContent = packCanvasReply(
            reply,
            null,
            prospectFills,
            productFills,
            offerFills,
            salesAgentFills,
            salesTeamFills,
            supplierFills,
            campaignFills,
            orderFills,
          );
          const assistantMsg: ChatMessage = {
            id: newId(),
            role: 'assistant',
            content: packedContent,
            recipeId: recipe?.kind === 'workflow' ? recipe.id : null,
            productFills,
            prospectFills,
            offerFills,
            salesAgentFills,
            salesTeamFills,
            supplierFills,
            campaignFills,
            orderFills,
          };
          const latest = loadAiChatSession(userKey);
          const baseMessages = latest?.messages ?? messagesWithUser;
          const withoutDupeAssistant = baseMessages.filter((m) => m.id !== assistantMsg.id);
          const withUser = withoutDupeAssistant.some((m) => m.id === userMsg.id)
            ? withoutDupeAssistant
            : [...withoutDupeAssistant, userMsg];
          const nextMessages = [...withUser, assistantMsg];

          const saved = saveAiChatSessionIfCurrent(generation, {
            userKey,
            messages: nextMessages,
            input: latest?.input ?? '',
            welcomeDone: true,
            onlyWelcome: false,
            sending: false,
          });
          if (!saved) return;

          if (mountedRef.current) {
            // Clear thinking first so it cannot paint under the new assistant bubble.
            setSending(false);
            setActivity(null);
            setError(null);
            setMessages(nextMessages);
          }
        } catch (e) {
          if (!isAiChatSessionGenerationCurrent(generation)) return;
          if (e instanceof DOMException && e.name === 'AbortError') return;
          if (e instanceof Error && e.name === 'AbortError') return;

          const latest = loadAiChatSession(userKey);
          const nextMessages = (latest?.messages ?? messagesWithUser).filter(
            (m) => m.id !== userMsg.id,
          );
          const saved = saveAiChatSessionIfCurrent(generation, {
            userKey,
            messages: nextMessages,
            input: text,
            welcomeDone: true,
            onlyWelcome: nextMessages.length === 0,
            sending: false,
          });
          if (!saved) return;

          if (mountedRef.current) {
            onlyWelcomeRef.current = nextMessages.length === 0;
            setMessages(nextMessages);
            setInput(text);
            setError(e instanceof Error ? e.message : tNavbar('aiAgentError'));
            setSending(false);
          }
        } finally {
          patchAiChatSessionIfCurrent(generation, userKey, { sending: false });
          if (mountedRef.current && !isAiChatSessionGenerationCurrent(generation)) {
            setSending(false);
          }
        }
      })();

      setActiveAiChatSend(userKey, task);
      await task;
    },
    [sending, locale, tNavbar, userKey],
  );

  const send = useCallback(() => {
    void sendMessage(input);
  }, [input, sendMessage]);

  const bubbleText = expanded ? 'text-sm' : 'text-xs';
  const listPad = expanded ? 'px-5 py-5' : 'px-4 py-4';
  const inputMaxClass = expanded ? 'max-h-[112px]' : 'max-h-[72px]';
  // Only show the thinking label while waiting on a user turn — never under an assistant reply.
  const showThinking = Boolean(sending && activityLabel && messages.at(-1)?.role === 'user');
  const panelMotionClass = `transform-gpu transition-[opacity,transform] duration-200 ease-out ${
    visible
      ? 'opacity-100 translate-y-0'
      : open
        ? 'opacity-0 translate-y-2'
        : 'opacity-0 translate-y-0'
  }`;
  const homeSubtitle = displayName
    ? tNavbar('aiAgentHomeSubtitleNamed', { name: displayName })
    : tNavbar('aiAgentHomeSubtitle');

  const headerActions = (
    <div className="flex items-center gap-0.5 shrink-0">
      {expanded ? (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="text-gray-400 hover:text-gray-600 p-1.5 rounded-full hover:bg-gray-100"
          title={tNavbar('aiAgentShrink')}
          aria-label={tNavbar('aiAgentShrink')}
        >
          <Minimize2 size={16} />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="text-gray-400 hover:text-gray-600 p-1.5 rounded-full hover:bg-gray-100"
          title={tNavbar('aiAgentExpand')}
          aria-label={tNavbar('aiAgentExpand')}
        >
          <Maximize2 size={16} />
        </button>
      )}
      <button
        type="button"
        onClick={onCloseAction}
        className="text-gray-400 hover:text-gray-600 p-1.5 rounded-full hover:bg-gray-100"
        title={tNavbar('close')}
        aria-label={tNavbar('close')}
      >
        <X size={16} />
      </button>
    </div>
  );

  const chatBody = (
    <>
      <div className="flex items-center justify-between gap-3 px-4 py-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#eef4fc] flex items-center justify-center shrink-0 overflow-hidden ring-1 ring-[#0a61d7]/10">
            <Image
              src="/LakuAI.png"
              alt=""
              width={32}
              height={32}
              className="h-7 w-7 object-contain"
              priority
            />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-gray-900 truncate">{tNavbar('aiAgentTitle')}</h2>
            <p className="text-[11px] text-gray-400 truncate">{tNavbar('aiAgentSubtitle')}</p>
          </div>
        </div>
        {headerActions}
      </div>
      <div
        className="h-px shrink-0 bg-gradient-to-r from-transparent via-[#0a61d7]/45 to-transparent"
        aria-hidden
      />

      {showHome ? (
        <div className={`flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center ${listPad}`}>
          <div className={`w-full ${expanded ? 'max-w-lg' : 'max-w-sm'}`}>
            <h3 className={`text-center font-semibold tracking-tight text-gray-900 ${expanded ? 'text-lg' : 'text-base'}`}>
              {tNavbar('aiAgentWelcome')}
            </h3>
            <p className="mt-1.5 text-center text-xs text-gray-500 leading-relaxed">
              {homeSubtitle}
            </p>

            <button
              type="button"
              onClick={() => void sendMessage(quickOptions.financial.prompt)}
              disabled={sending}
              className="mt-6 w-full flex items-center gap-2.5 rounded-full bg-[#eef4fc] px-3 py-2 text-left shadow-[0_1px_0_rgba(10,97,215,0.04)] hover:bg-[#e3eefb] hover:shadow-[0_6px_16px_rgba(10,97,215,0.10)] transition-all disabled:opacity-60"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0a61d7] text-white shrink-0">
                <TrendingUp size={13} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-gray-900">
                  {quickOptions.financial.title}
                </span>
                <span className="block text-[11px] text-gray-500">
                  {quickOptions.financial.subtitle}
                </span>
              </span>
              <ChevronRight size={14} className="text-gray-400 shrink-0" />
            </button>

            <div className="mt-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-gray-200 to-transparent" />
              <span className="text-[11px] text-gray-400">{tNavbar('aiAgentExplore')}</span>
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-gray-200 to-transparent" />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              {(
                [
                  { key: 'financial', icon: TrendingUp, label: quickOptions.financial.explore, prompt: quickOptions.financial.prompt },
                  { key: 'products', icon: Package, label: quickOptions.products.explore, prompt: quickOptions.products.prompt },
                  { key: 'logistics', icon: Truck, label: quickOptions.logistics.explore, prompt: quickOptions.logistics.prompt },
                  // MVP pause: automation copilot shortcut
                  // { key: 'copilot', icon: Sparkles, label: quickOptions.copilot.explore, prompt: quickOptions.copilot.prompt },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void sendMessage(opt.prompt)}
                  disabled={sending}
                  className="flex flex-col items-center gap-1.5 rounded-2xl bg-gray-50 px-1.5 py-3 hover:bg-[#eef4fc] hover:-translate-y-0.5 transition-all disabled:opacity-60 disabled:hover:translate-y-0"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0a61d7] shadow-sm">
                    <opt.icon size={14} />
                  </span>
                  <span className="text-[11px] font-medium text-gray-600 text-center leading-snug">
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div ref={listRef} className={`flex-1 min-h-0 overflow-y-auto ${listPad}`}>
          <div className="space-y-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[min(100%,42rem)] rounded-2xl px-3 py-2 ${bubbleText} leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#0a61d7] text-white rounded-br-md whitespace-pre-wrap'
                      : 'bg-gray-100 text-gray-800 rounded-bl-md'
                  }`}
                >
                  {m.role === 'assistant' ? (
                    <>
                      <AiChatMarkdown content={readCanvasReply(m.content).text} size={expanded ? 'md' : 'sm'} />
                      {/* MVP pause: hide automation canvas entry
                      {m.recipeId ? (
                        <Link
                          href={`/automation/new?recipe=${encodeURIComponent(m.recipeId)}`}
                          onClick={onCloseAction}
                          className="mt-2 inline-flex text-xs font-semibold text-[#0a61d7] hover:underline"
                        >
                          {tNavbar('aiAgentReviewCanvas')}
                        </Link>
                      ) : null}
                      */}
                      <NavbarFillActions
                        message={m}
                        label={tCopilot('applyProspectFields')}
                        onOpenProduct={(fill) => {
                          writePendingProductFill(fill);
                          onCloseAction();
                          router.push(
                            fill.existingProductCode
                              ? `/products/list/edit/${encodeURIComponent(fill.existingProductCode)}`
                              : '/products/list/add',
                          );
                        }}
                        onOpenProspect={(fill) => {
                          writePendingProspectFill(fill);
                          onCloseAction();
                          router.push(
                            fill.buyerId
                              ? `/clients/buyers/edit/${encodeURIComponent(fill.buyerId)}`
                              : '/clients/buyers/add',
                          );
                        }}
                        onOpenOffer={(fill) => {
                          writePendingOfferFill(fill);
                          onCloseAction();
                          router.push(
                            fill.existingOfferId
                              ? `/offers/rates/details?id=${encodeURIComponent(fill.existingOfferId)}`
                              : '/offers/rates/new',
                          );
                        }}
                        onOpenSalesAgent={(fill) => {
                          writePendingSalesAgentFill(fill);
                          onCloseAction();
                          if (pathname !== '/sales/team/create' && !pathname?.startsWith('/sales/team/edit')) {
                            router.push('/sales/team/create');
                          }
                        }}
                        onOpenSalesTeam={(fill) => {
                          writePendingSalesTeamFill(fill);
                          onCloseAction();
                          router.push('/sales/team');
                        }}
                        onOpenSupplier={(fill) => {
                          writePendingSupplierFill(fill);
                          onCloseAction();
                          router.push(
                            fill.supplierId
                              ? `/clients/suppliers/edit/${encodeURIComponent(fill.supplierId)}`
                              : '/clients/suppliers/add',
                          );
                        }}
                        onOpenCampaign={(fill) => {
                          writePendingCampaignFill(fill);
                          onCloseAction();
                          router.push(
                            fill.existingCampaignId
                              ? `/offers/campaign/${fill.existingCampaignId}/edit`
                              : '/offers/campaign/new',
                          );
                        }}
                        onOpenOrder={(fill) => {
                          writePendingOrderFill(fill);
                          onCloseAction();
                          router.push(
                            fill.existingOrderId
                              ? `/orders/edit/${encodeURIComponent(fill.existingOrderId)}`
                              : '/orders/new',
                          );
                        }}
                      />
                    </>
                  ) : (
                    m.content
                  )}
                </div>
              </div>
            ))}
            {showThinking ? (
              <div className="flex justify-start">
                <div
                  className={`rounded-2xl rounded-bl-md bg-gray-100 px-3 py-2 ${bubbleText}`}
                  aria-live="polite"
                >
                  <span className="laku-ai-thinking-glow font-medium">{activityLabel}…</span>
                </div>
              </div>
            ) : null}
            {error && !sending && (
              <div className="flex justify-start">
                <div
                  className={`max-w-[min(100%,42rem)] rounded-2xl rounded-bl-md border border-red-200 bg-red-50 px-3 py-2 ${bubbleText} text-red-700 leading-relaxed`}
                  role="alert"
                >
                  {error}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className={`shrink-0 ${expanded ? 'px-4 pb-4 pt-1' : 'px-3 pb-3 pt-1'}`}>
        <form
          className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3.5 py-1.5 shadow-[0_1px_0_rgba(15,23,42,0.03)] focus-within:border-[#0a61d7]/40 focus-within:ring-2 focus-within:ring-[#0a61d7]/15"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            disabled={sending}
            placeholder={tNavbar('aiAgentInputPlaceholder')}
            className={`flex-1 min-w-0 ${inputMaxClass} resize-none bg-transparent py-0.5 text-xs leading-5 text-gray-700 placeholder:text-gray-400 outline-none disabled:opacity-60 overflow-y-auto`}
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="p-1.5 rounded-full text-[#0a61d7] hover:bg-[#eef4fc] disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed shrink-0"
            aria-label={tNavbar('aiAgentSend')}
          >
            <Send size={14} />
          </button>
        </form>
      </div>
    </>
  );

  return (
    <>
      {!expanded && (
        <div
          ref={panelRef}
          id={panelId}
          data-portal-type="ai-agent"
          className={`fixed top-16 right-4 z-50 w-[min(100vw-2rem,380px)] h-[min(82vh,680px)] flex flex-col bg-white border border-gray-100 rounded-2xl shadow-[0_24px_60px_rgba(15,23,42,0.14)] overflow-hidden ${panelMotionClass}`}
          role="dialog"
          aria-label={tNavbar('aiAgentTitle')}
        >
          {chatBody}
        </div>
      )}

      {expanded &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6"
            data-portal-type="ai-agent"
          >
            <div
              className={`absolute inset-0 bg-black/30 transition-opacity duration-200 ${visible ? 'opacity-100' : 'opacity-0'}`}
              onClick={() => setExpanded(false)}
              aria-hidden
            />
            <div
              ref={panelRef}
              id={panelId}
              className={`relative w-full max-w-3xl h-[min(85vh,720px)] flex flex-col bg-white border border-gray-100 rounded-2xl shadow-[0_24px_60px_rgba(15,23,42,0.16)] overflow-hidden ${panelMotionClass}`}
              role="dialog"
              aria-modal="true"
              aria-label={tNavbar('aiAgentTitle')}
            >
              {chatBody}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
