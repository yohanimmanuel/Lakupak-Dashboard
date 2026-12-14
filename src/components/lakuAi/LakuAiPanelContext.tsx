'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';
import AutomationCopilot from '@/components/automations/AutomationCopilot';
import type { WorkflowCanvasEdit, WorkflowPlanStep } from '@/lib/lakuAi/workflowPlan';
import type { ProspectFormFill } from '@/lib/salesJobs/prospectFormFill';
import type { ProductFormFill } from '@/lib/lakuAi/productFormFill';
import type { OfferFormFill } from '@/lib/lakuAi/offerFormFill';

export type WorkflowAiBridge = {
  automationId: string | null;
  canvasSteps: WorkflowPlanStep[] | null;
  initialConversationId?: string | null;
  onApplyWorkflowPlanAction: (edit: WorkflowCanvasEdit) => void;
  onApplyWorkflowRecipeAction?: (recipeId: string) => void;
};

export type ProspectAiBridge = {
  applyFill: (fill: ProspectFormFill) => void;
};

export type ProductAiBridge = {
  applyFill: (fill: ProductFormFill) => void;
};

export type OfferAiBridge = {
  applyFill: (fill: OfferFormFill) => void;
};

type LakuAiPanelContextValue = {
  open: boolean;
  dockEmptyMessage: string | null;
  workflowBridge: WorkflowAiBridge | null;
  prospectBridge: ProspectAiBridge | null;
  productBridge: ProductAiBridge | null;
  offerBridge: OfferAiBridge | null;
  setOpen: (open: boolean) => void;
  openPanel: (options?: { dockEmptyMessage?: string | null }) => void;
  closePanel: () => void;
  togglePanel: () => void;
  registerWorkflowAi: (bridge: WorkflowAiBridge) => void;
  unregisterWorkflowAi: () => void;
  registerProspectAi: (bridge: ProspectAiBridge) => void;
  unregisterProspectAi: () => void;
  registerProductAi: (bridge: ProductAiBridge) => void;
  unregisterProductAi: () => void;
  registerOfferAi: (bridge: OfferAiBridge) => void;
  unregisterOfferAi: () => void;
};

const LakuAiPanelContext = createContext<LakuAiPanelContextValue | null>(null);

export function useLakuAiPanel() {
  const ctx = useContext(LakuAiPanelContext);
  if (!ctx) {
    throw new Error('useLakuAiPanel must be used within LakuAiPanelProvider');
  }
  return ctx;
}

export function useLakuAiPanelOptional() {
  return useContext(LakuAiPanelContext);
}

export function LakuAiPanelProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [dockEmptyMessage, setDockEmptyMessage] = useState<string | null>(null);
  const [workflowBridge, setWorkflowBridge] = useState<WorkflowAiBridge | null>(null);
  const [prospectBridge, setProspectBridge] = useState<ProspectAiBridge | null>(null);
  const [productBridge, setProductBridge] = useState<ProductAiBridge | null>(null);
  const [offerBridge, setOfferBridge] = useState<OfferAiBridge | null>(null);

  const openPanel = useCallback((options?: { dockEmptyMessage?: string | null }) => {
    setDockEmptyMessage(options?.dockEmptyMessage ?? null);
    setOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    setOpen(false);
  }, []);

  const togglePanel = useCallback(() => {
    setOpen((current) => {
      if (current) return false;
      setDockEmptyMessage(null);
      return true;
    });
  }, []);

  const registerWorkflowAi = useCallback((bridge: WorkflowAiBridge) => {
    setWorkflowBridge(bridge);
  }, []);

  const unregisterWorkflowAi = useCallback(() => {
    setWorkflowBridge(null);
  }, []);

  const registerProspectAi = useCallback((bridge: ProspectAiBridge) => {
    setProspectBridge(bridge);
  }, []);

  const unregisterProspectAi = useCallback(() => {
    setProspectBridge(null);
  }, []);

  const registerProductAi = useCallback((bridge: ProductAiBridge) => {
    setProductBridge(bridge);
  }, []);

  const unregisterProductAi = useCallback(() => {
    setProductBridge(null);
  }, []);

  const registerOfferAi = useCallback((bridge: OfferAiBridge) => {
    setOfferBridge(bridge);
  }, []);

  const unregisterOfferAi = useCallback(() => {
    setOfferBridge(null);
  }, []);

  const value = useMemo(
    () => ({
      open,
      dockEmptyMessage,
      workflowBridge,
      prospectBridge,
      productBridge,
      offerBridge,
      setOpen,
      openPanel,
      closePanel,
      togglePanel,
      registerWorkflowAi,
      unregisterWorkflowAi,
      registerProspectAi,
      unregisterProspectAi,
      registerProductAi,
      unregisterProductAi,
      registerOfferAi,
      unregisterOfferAi,
    }),
    [
      open,
      dockEmptyMessage,
      workflowBridge,
      prospectBridge,
      productBridge,
      offerBridge,
      openPanel,
      closePanel,
      togglePanel,
      registerWorkflowAi,
      unregisterWorkflowAi,
      registerProspectAi,
      unregisterProspectAi,
      registerProductAi,
      unregisterProductAi,
      registerOfferAi,
      unregisterOfferAi,
    ],
  );

  return <LakuAiPanelContext.Provider value={value}>{children}</LakuAiPanelContext.Provider>;
}

/** Floating AI assistant above the entire dashboard, including the Navbar. */
export function LakuAiStickyPanel() {
  const {
    open, dockEmptyMessage, closePanel, workflowBridge,
    prospectBridge, productBridge, offerBridge,
  } = useLakuAiPanel();
  const [mounted, setMounted] = useState(false);
  const [panelWidth, setPanelWidth] = useState(460);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const clampWidth = useCallback((value: number) => {
    if (typeof window === 'undefined') return Math.min(900, Math.max(320, value));
    const max = Math.min(900, window.innerWidth - 32);
    return Math.min(max, Math.max(Math.min(320, max), value));
  }, []);
  useEffect(() => {
    const saved = Number(window.localStorage.getItem('laku-ai-floating-width'));
    if (Number.isFinite(saved) && saved > 0) setPanelWidth(clampWidth(saved));
    const resize = () => setPanelWidth(current => clampWidth(current));
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [clampWidth]);
  const startResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    dragRef.current = { startX: event.clientX, startWidth: panelWidth };
    const move = (e: PointerEvent) => {
      if (!dragRef.current) return;
      setPanelWidth(clampWidth(dragRef.current.startWidth + dragRef.current.startX - e.clientX));
    };
    const end = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (drag) {
        const next = clampWidth(drag.startWidth + drag.startX - e.clientX);
        setPanelWidth(next);
        window.localStorage.setItem('laku-ai-floating-width', String(next));
      }
      dragRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  };
  const onCanvas = Boolean(workflowBridge);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePanel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closePanel]);

  // Keep the copilot mounted while closed so conversations and streaming state survive.
  if (!mounted) return null;

  return createPortal(
    <div className={`fixed inset-0 z-[200] pointer-events-none ${open ? '' : 'invisible'}`}>
      <button
        type="button"
        aria-label="Close AI assistant"
        tabIndex={open ? 0 : -1}
        onClick={closePanel}
        className={`absolute inset-0 bg-black/40 transition-opacity duration-300 ease-in-out pointer-events-auto ${open ? 'opacity-100' : 'opacity-0'}`}
      />
      <aside
        role="dialog"
        aria-modal={open ? true : undefined}
        aria-label="Laku AI Assistant"
        aria-hidden={!open}
        inert={!open}
        style={{ width: `min(${panelWidth}px, calc(100vw - 2rem))` }}
        className={`pointer-events-auto absolute bottom-4 right-4 top-4 flex flex-col overflow-hidden rounded-2xl border border-[#e6e6e6] bg-white shadow-2xl transition-[transform,opacity] duration-300 ease-in-out sm:bottom-6 sm:right-6 sm:top-6 ${open ? 'translate-x-0 opacity-100' : 'translate-x-[calc(100%+3rem)] opacity-0'}`}
      >
        {open && <button type="button" onPointerDown={startResize} aria-label="Resize AI assistant" title="Drag to resize"
          className="absolute inset-y-0 left-0 z-30 w-3 cursor-col-resize border-l-2 border-transparent hover:border-[#0a61d7] focus:border-[#0a61d7]" />}
        <div className="flex h-full min-h-0 w-full flex-col">
          <AutomationCopilot
            surface="dock"
            active={open}
            dockEmptyMessage={dockEmptyMessage}
            onCloseAction={closePanel}
            onCanvas={onCanvas}
            automationId={workflowBridge?.automationId ?? null}
            canvasSteps={workflowBridge?.canvasSteps ?? null}
            initialConversationId={workflowBridge?.initialConversationId ?? null}
            onApplyWorkflowPlanAction={workflowBridge?.onApplyWorkflowPlanAction}
            onApplyWorkflowRecipeAction={workflowBridge?.onApplyWorkflowRecipeAction}
            onApplyProspectFillAction={prospectBridge?.applyFill}
            onApplyProductFillAction={productBridge?.applyFill}
            onApplyOfferFillAction={offerBridge?.applyFill}
          />
        </div>
      </aside>
    </div>,
    document.body,
  );
}
