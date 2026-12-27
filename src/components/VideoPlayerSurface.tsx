import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HTMLAttributes, ReactNode } from 'react';
import { computeVideoViewportInsets } from '../utils/videoFullscreenViewport';
import {
  nativeSetImmersiveVideoMode,
  nativeExitVideoFullscreen,
  nativeSetVideoOrientation,
} from '../utils/capacitorBridge';

/**
 * Notify the app shell only after Android has completed its fullscreen exit and
 * the WebView has had two frames to recalculate the restored portrait viewport.
 * App.tsx listens for this event to force the seven-tab navigation back on.
 */
function dispatchVideoFullscreenExitedAfterRestore(): void {
  if (typeof window === 'undefined') return;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      window.visualViewport?.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('vl-video-fullscreen-exited'));
    });
  });
}

type VideoPlayerSurfaceProps = HTMLAttributes<HTMLElement> & {
  fullscreen: boolean;
  children: ReactNode;
};

/**
 * Keep the player in a stable React portal attached to document.body.
 * The old implementation imperatively moved a React-managed section out of
 * #root during fullscreen. React's delegated click/pointer handlers are rooted
 * at the original container, so controls inside that moved subtree could stop
 * receiving events or behave inconsistently after a tap. A portal preserves
 * React's event propagation while keeping the iframe mounted across fullscreen
 * transitions.
 */
export const VideoPlayerSurface = forwardRef<HTMLElement, VideoPlayerSurfaceProps>(
  ({ fullscreen, children, style, ...sectionProps }, forwardedRef) => {
    const [portalHost] = useState<HTMLDivElement | null>(() =>
      typeof document !== 'undefined' ? document.createElement('div') : null,
    );
    const placeholderRef = useRef<HTMLDivElement | null>(null);
    const sectionRef = useRef<HTMLElement | null>(null);
    const previousFullscreenRef = useRef(false);

    const setRef = (node: HTMLElement | null) => {
      sectionRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };

    useLayoutEffect(() => {
      if (!portalHost || typeof document === 'undefined') return;
      portalHost.dataset.vlVideoPlayer = 'true';
      portalHost.style.position = 'fixed';
      portalHost.style.zIndex = fullscreen ? '2147483000' : '1';
      portalHost.style.pointerEvents = 'auto';
      portalHost.style.margin = '0';
      portalHost.style.padding = '0';
      portalHost.style.border = '0';
      portalHost.style.background = 'transparent';
      document.body.appendChild(portalHost);
      return () => {
        if (portalHost.parentNode) portalHost.parentNode.removeChild(portalHost);
      };
    }, [portalHost]);

    // In normal mode the portal surface is visually anchored to a layout
    // placeholder at its original position. The player DOM itself never leaves
    // the React portal, so the YouTube iframe and React controls remain stable.
    useLayoutEffect(() => {
      if (!portalHost || fullscreen) return;
      const placeholder = placeholderRef.current;
      const section = sectionRef.current;
      if (!placeholder || !section) return;
      let frame = 0;
      let observer: ResizeObserver | null = null;
      const sync = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const rect = placeholder.getBoundingClientRect();
          portalHost.style.left = `${rect.left}px`;
          portalHost.style.top = `${rect.top}px`;
          portalHost.style.width = `${rect.width}px`;
          portalHost.style.height = 'auto';
          portalHost.style.right = 'auto';
          portalHost.style.bottom = 'auto';
          portalHost.style.visibility = rect.width > 0 && rect.height > 0 ? 'visible' : 'hidden';
          const sectionHeight = section.getBoundingClientRect().height;
          if (sectionHeight > 0) placeholder.style.height = `${sectionHeight}px`;
        });
      };
      sync();
      window.addEventListener('scroll', sync, true);
      window.addEventListener('resize', sync);
      window.visualViewport?.addEventListener('resize', sync);
      window.visualViewport?.addEventListener('scroll', sync);
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(sync);
        observer.observe(placeholder);
        observer.observe(section);
      }
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('scroll', sync, true);
        window.removeEventListener('resize', sync);
        window.visualViewport?.removeEventListener('resize', sync);
        window.visualViewport?.removeEventListener('scroll', sync);
        observer?.disconnect();
      };
    }, [portalHost, fullscreen]);

    useEffect(() => {
      const node = sectionRef.current;
      if (!node || !portalHost || typeof document === 'undefined') return;

      let viewportFrame: number | null = null;
      let viewportObserver: ResizeObserver | null = null;
      let viewportSyncActive = true;
      const visualViewport = window.visualViewport;
      const orientation = window.screen?.orientation;

      const syncFullscreenViewport = () => {
        const root = document.documentElement;
        const layoutWidth = window.innerWidth || root.clientWidth;
        const layoutHeight = window.innerHeight || root.clientHeight;
        const insets = computeVideoViewportInsets(
          layoutWidth,
          layoutHeight,
          visualViewport
            ? { width: visualViewport.width, height: visualViewport.height, offsetLeft: visualViewport.offsetLeft, offsetTop: visualViewport.offsetTop }
            : null,
        );
        portalHost.style.left = `${insets.left}px`;
        portalHost.style.top = `${insets.top}px`;
        portalHost.style.right = `${insets.right}px`;
        portalHost.style.bottom = `${insets.bottom}px`;
        portalHost.style.width = 'auto';
        portalHost.style.height = 'auto';
        node.style.setProperty('--vl-video-viewport-left', `${insets.left}px`);
        node.style.setProperty('--vl-video-viewport-top', `${insets.top}px`);
        node.style.setProperty('--vl-video-viewport-right', `${insets.right}px`);
        node.style.setProperty('--vl-video-viewport-bottom', `${insets.bottom}px`);
        void node.getBoundingClientRect();
      };
      const scheduleViewportSync = () => {
        if (!viewportSyncActive || viewportFrame !== null) return;
        viewportFrame = window.requestAnimationFrame(() => {
          viewportFrame = null;
          syncFullscreenViewport();
        });
      };
      const removeViewportSync = () => {
        viewportSyncActive = false;
        if (viewportFrame !== null) {
          window.cancelAnimationFrame(viewportFrame);
          viewportFrame = null;
        }
        window.removeEventListener('resize', scheduleViewportSync);
        window.removeEventListener('orientationchange', scheduleViewportSync);
        visualViewport?.removeEventListener('resize', scheduleViewportSync);
        visualViewport?.removeEventListener('scroll', scheduleViewportSync);
        orientation?.removeEventListener('change', scheduleViewportSync);
        viewportObserver?.disconnect();
        viewportObserver = null;
        node.style.removeProperty('--vl-video-viewport-left');
        node.style.removeProperty('--vl-video-viewport-top');
        node.style.removeProperty('--vl-video-viewport-right');
        node.style.removeProperty('--vl-video-viewport-bottom');
      };

      document.documentElement.classList.toggle('vl-video-fullscreen-active', fullscreen);
      document.body.classList.toggle('vl-video-fullscreen-active', fullscreen);
      portalHost.style.zIndex = fullscreen ? '2147483000' : '1';
      portalHost.style.visibility = 'visible';

      if (fullscreen) {
        window.addEventListener('resize', scheduleViewportSync);
        window.addEventListener('orientationchange', scheduleViewportSync);
        visualViewport?.addEventListener('resize', scheduleViewportSync);
        visualViewport?.addEventListener('scroll', scheduleViewportSync);
        orientation?.addEventListener('change', scheduleViewportSync);
        if (typeof ResizeObserver !== 'undefined') {
          viewportObserver = new ResizeObserver(scheduleViewportSync);
          viewportObserver.observe(document.documentElement);
        }
        syncFullscreenViewport();
        scheduleViewportSync();
        void nativeSetImmersiveVideoMode(true).then(scheduleViewportSync);
        void nativeSetVideoOrientation('landscape').then(scheduleViewportSync);
      } else {
        if (previousFullscreenRef.current) {
          // Wait for Android orientation + fresh WindowInsets before React
          // recalculates the portrait viewport and bottom navigation geometry.
          void nativeExitVideoFullscreen().finally(() => {
            dispatchVideoFullscreenExitedAfterRestore();
          });
        }
        portalHost.style.right = 'auto';
        portalHost.style.bottom = 'auto';
      }
      previousFullscreenRef.current = fullscreen;

      return () => {
        // This cleanup also runs when fullscreen changes from true to false.
        // Do not restore native state here: the next effect pass owns the
        // single ordered exit transition. Restoring in both places races
        // WindowInsets/orientation updates on Android and can leave the WebView
        // with stale viewport dimensions after rotating back to portrait.
        removeViewportSync();
        document.documentElement.classList.remove('vl-video-fullscreen-active');
        document.body.classList.remove('vl-video-fullscreen-active');
      };
    }, [fullscreen, portalHost]);

    // Restore native window state if the component is actually unmounted while
    // fullscreen. This is deliberately separate from the dependency cleanup
    // above, which runs on every fullscreen transition.
    useEffect(() => {
      return () => {
        if (!previousFullscreenRef.current) return;
        previousFullscreenRef.current = false;
        void nativeExitVideoFullscreen().finally(dispatchVideoFullscreenExitedAfterRestore);
      };
    }, [portalHost]);

    if (!portalHost) return <section ref={setRef} {...sectionProps} style={style}>{children}</section>;

    return (
      <>
        <div ref={placeholderRef} aria-hidden="true" className="w-full min-w-0" style={{ height: '1px', visibility: 'hidden', pointerEvents: 'none' }} />
        {createPortal(<section ref={setRef} {...sectionProps} style={style}>{children}</section>, portalHost)}
      </>
    );
  }
);

VideoPlayerSurface.displayName = 'VideoPlayerSurface';
