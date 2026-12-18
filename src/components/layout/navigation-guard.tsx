"use client";

import Link, { type LinkProps } from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { shouldInterceptNavigationClick } from "@/lib/navigation-guard";

export type ActiveNavigationGuard = {
  isDirty: () => boolean;
  requestNavigation: (href: string, triggerElement: HTMLElement | null) => void;
  clearPrivateState: () => void;
};

type NavigationGuardContextValue = {
  hasUnsavedChanges: boolean;
  setHasUnsavedChanges: (dirty: boolean) => void;
  registerGuard: (guard: ActiveNavigationGuard) => () => void;
  requestNavigation: (href: string, triggerElement?: HTMLElement | null) => boolean;
  clearPrivateStateOnSignOut: () => void;
};

const defaultContextValue: NavigationGuardContextValue = {
  hasUnsavedChanges: false,
  setHasUnsavedChanges: () => {},
  registerGuard: () => () => {},
  requestNavigation: () => false,
  clearPrivateStateOnSignOut: () => {},
};

const NavigationGuardContext = createContext<NavigationGuardContextValue>(defaultContextValue);

export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const guardRef = useRef<ActiveNavigationGuard | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const registerGuard = useCallback((guard: ActiveNavigationGuard) => {
    guardRef.current = guard;
    setHasUnsavedChanges(guard.isDirty());
    return () => {
      if (guardRef.current === guard) {
        guardRef.current = null;
        setHasUnsavedChanges(false);
      }
    };
  }, []);

  const requestNavigation = useCallback((href: string, triggerElement?: HTMLElement | null) => {
    const active = guardRef.current;
    if (!active || !active.isDirty()) {
      return false;
    }
    active.requestNavigation(href, triggerElement ?? null);
    return true;
  }, []);

  const clearPrivateStateOnSignOut = useCallback(() => {
    guardRef.current?.clearPrivateState();
    guardRef.current = null;
    setHasUnsavedChanges(false);
  }, []);

  const value = useMemo(
    () => ({
      hasUnsavedChanges,
      setHasUnsavedChanges,
      registerGuard,
      requestNavigation,
      clearPrivateStateOnSignOut,
    }),
    [hasUnsavedChanges, registerGuard, requestNavigation, clearPrivateStateOnSignOut],
  );

  return <NavigationGuardContext.Provider value={value}>{children}</NavigationGuardContext.Provider>;
}

export function useNavigationGuard(): NavigationGuardContextValue {
  return useContext(NavigationGuardContext);
}

type GuardedLinkProps = LinkProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> & {
    bypassUnsavedGuard?: boolean;
  };

export function GuardedLink({
  href,
  onClick,
  bypassUnsavedGuard = false,
  target,
  download,
  ...rest
}: GuardedLinkProps) {
  const pathname = usePathname() ?? "";
  const { hasUnsavedChanges, requestNavigation } = useNavigationGuard();
  const hrefString = typeof href === "string" ? href : href.pathname ?? "";

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (
      shouldInterceptNavigationClick({
        hasUnsavedChanges,
        bypassGuard: bypassUnsavedGuard,
        currentPathname: pathname,
        href: hrefString,
        target,
        download,
        defaultPrevented: event.defaultPrevented,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        button: event.button,
      })
    ) {
      const blocked = requestNavigation(hrefString, event.currentTarget);
      if (blocked) {
        event.preventDefault();
      }
    }
  }

  return <Link href={href} target={target} download={download} onClick={handleClick} {...rest} />;
}
